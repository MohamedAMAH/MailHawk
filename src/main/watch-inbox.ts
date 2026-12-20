import { setTimeout as delay } from "node:timers/promises";
import { matchingWatches } from "../domain/watches";
import type { ListenerPhase, MatchNotification } from "../shared/state";
import { CheckpointError, type Checkpoint, type CheckpointStore } from "./checkpoint";
import type { InboxSession } from "./unimail";

interface WatchOptions {
  account: string;
  checkpoints: CheckpointStore;
  connect: () => InboxSession;
  onStatus: (status: string, phase: ListenerPhase) => void;
  onMatch: (match: MatchNotification) => void;
  /** Called after each completed inbox check (on connect and on every server push). */
  onChecked?: (at: Date) => void;
  waitToRetry?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

const initialRetryDelay = 2_000;
const maxRetryDelay = 60_000;

function isAuthenticationFailure(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    "authenticationFailed" in error && error.authenticationFailed === true;
}

export function watchInbox({
  account,
  checkpoints,
  connect,
  onStatus,
  onMatch,
  onChecked,
  waitToRetry = (milliseconds, signal) => delay(milliseconds, undefined, { signal }),
}: WatchOptions) {
  const controller = new AbortController();
  const { signal } = controller;
  let session: InboxSession | undefined;
  const done = run();

  return {
    done,
    stop() {
      controller.abort();
      session?.close();
      return done;
    },
  };

  async function run(): Promise<void> {
    let checkpoint: Checkpoint | undefined;
    try {
      checkpoint = await checkpoints.load();
    } catch (error) {
      reportCheckpointError(error);
      return;
    }

    let retryDelay = initialRetryDelay;
    let mailboxReset = false;

    while (!signal.aborted) {
      const inbox = connect();
      session = inbox;
      let dirty = true;
      let disconnected = false;
      let wake: (() => void) | undefined;
      inbox.onChange(() => {
        dirty = true;
        wake?.();
      });
      inbox.onDisconnect(() => {
        disconnected = true;
        wake?.();
      });
      const abortWait = () => wake?.();
      signal.addEventListener("abort", abortWait, { once: true });

      try {
        onStatus("Connecting to UniMail…", "connecting");
        const { uidValidity, nextUid } = await inbox.open();
        if (signal.aborted) return;
        let current: Checkpoint;
        if (!checkpoint || checkpoint.account !== account || checkpoint.uidValidity !== uidValidity) {
          mailboxReset = checkpoint?.account === account && checkpoint.uidValidity !== uidValidity;
          current = { account, uidValidity, lastUid: nextUid - 1 };
          await checkpoints.save(current);
          checkpoint = current;
        } else {
          current = checkpoint;
        }

        while (!signal.aborted && !disconnected) {
          if (!dirty) {
            await new Promise<void>((resolve) => { wake = resolve; });
            wake = undefined;
            continue;
          }

          dirty = false;
          const { throughUid, candidates } = await inbox.scanAfter(current.lastUid);
          for (const uid of candidates) {
            if (signal.aborted || disconnected) break;
            if (uid <= current.lastUid) continue;
            const match = await checkMessage(inbox, current.uidValidity, uid);
            if (signal.aborted || disconnected) break;
            const updated = { ...current, lastUid: uid };
            await checkpoints.save(updated);
            current = updated;
            checkpoint = updated;
            if (match && !signal.aborted) onMatch(match);
          }
          if (!disconnected && !signal.aborted) {
            if (throughUid > current.lastUid) {
              const updated = { ...current, lastUid: throughUid };
              await checkpoints.save(updated);
              current = updated;
              checkpoint = updated;
            }
            retryDelay = initialRetryDelay;
            onStatus(mailboxReset
              ? "Watching INBOX. UniMail reset the inbox IDs, so watching from the new baseline."
              : "Watching for programming course registration emails.", "watching");
            onChecked?.(new Date());
          }
        }
      } catch (error) {
        if (signal.aborted) return;
        if (isAuthenticationFailure(error)) {
          onStatus("UniMail rejected sign-in. Check MAIL_USER and MAIL_PASSWORD in .env and restart MailHawk.", "stopped");
          return;
        }
        if (error instanceof CheckpointError) {
          reportCheckpointError(error);
          return;
        }
      } finally {
        signal.removeEventListener("abort", abortWait);
        inbox.close();
        session = undefined;
      }

      if (signal.aborted) return;
      onStatus(`UniMail connection interrupted. Retrying in ${retryDelay / 1_000} seconds.`, "retrying");
      try {
        await waitToRetry(retryDelay, signal);
      } catch (error) {
        if (signal.aborted) return;
        throw error;
      }
      retryDelay = Math.min(retryDelay * 2, maxRetryDelay);
    }
  }

  function reportCheckpointError(error: unknown) {
    if (!signal.aborted) {
      onStatus(error instanceof CheckpointError ? error.message : "Could not read the inbox checkpoint.", "stopped");
    }
  }

  async function checkMessage(inbox: InboxSession, uidValidity: string, uid: number) {
    const headers = await inbox.headers(uid);
    if (!headers) return undefined; // It was removed between SEARCH and FETCH.
    const watches = matchingWatches(headers);
    if (!watches.length) return undefined;
    if (watches.every((watch) => watch.matchesBody)) {
      const body = await inbox.body(uid);
      if (body === undefined || !watches.some((watch) => watch.matchesBody?.(body))) {
        return undefined;
      }
    }

    return {
      key: `${uidValidity}:${uid}`,
      sender: headers.sender,
      subject: headers.subject,
      receivedAt: headers.receivedAt,
    };
  }
}
