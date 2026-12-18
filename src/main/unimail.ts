import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { courseWatches, type MessageHeaders } from "../domain/watches";
import type { Credentials } from "./config";

export interface InboxSession {
  open(): Promise<{ uidValidity: string; nextUid: number }>;
  onChange(listener: () => void): void;
  onDisconnect(listener: () => void): void;
  scanAfter(lastUid: number): Promise<{ throughUid: number; candidates: number[] }>;
  headers(uid: number): Promise<MessageHeaders | undefined>;
  body(uid: number): Promise<string | undefined>;
  close(): void;
}

const courseFilters = courseWatches.flatMap(({ sender, searchSubjects }) =>
  searchSubjects.map((subject) => ({ from: sender, subject })));

export function connectUniMail(credentials: Credentials): InboxSession {
  const client = new ImapFlow({
    host: "unimail.tu-dortmund.de",
    port: 993,
    secure: true,
    auth: credentials,
    logger: false,
    maxIdleTime: 25 * 60_000,
    connectionTimeout: 15_000,
  });

  return {
    async open() {
      await client.connect();
      const inbox = await client.mailboxOpen("INBOX", { readOnly: true });
      if (!Number.isInteger(inbox.uidNext) || inbox.uidNext < 1 || inbox.uidValidity < 1n) {
        throw new Error("Missing inbox UID information.");
      }
      return { nextUid: inbox.uidNext, uidValidity: inbox.uidValidity.toString() };
    },
    onChange(listener) {
      client.on("exists", listener);
      client.on("expunge", listener);
    },
    onDisconnect(listener) {
      client.on("close", listener);
      client.on("error", () => {
        listener();
        client.close();
      });
    },
    async scanAfter(lastUid) {
      // Bound the search before it starts so arrivals during the search remain eligible.
      const status = await client.status("INBOX", { uidNext: true });
      if (!status || status.uidNext === undefined || !Number.isInteger(status.uidNext) || status.uidNext < 1) {
        throw new Error("Missing inbox UID information.");
      }
      const throughUid = status.uidNext - 1;
      if (throughUid <= lastUid) return { throughUid: lastUid, candidates: [] };
      const result = await client.search({
        uid: `${lastUid + 1}:${throughUid}`,
        or: courseFilters,
      }, { uid: true });
      if (!result) throw new Error("Could not search the inbox.");
      const candidates = result.filter((uid) => uid > lastUid && uid <= throughUid).sort((a, b) => a - b);
      return { throughUid, candidates };
    },
    async headers(uid) {
      const message = await client.fetchOne(String(uid), { envelope: true, internalDate: true }, { uid: true });
      if (!message) return undefined;
      if (!message.envelope || !(message.internalDate instanceof Date) ||
        !Number.isFinite(message.internalDate.getTime())) {
        throw new Error("The inbox did not return the requested headers.");
      }
      const from = message.envelope.from ?? [];
      return {
        senderAddresses: from.flatMap(({ address }) => address ? [address] : []),
        sender: from.map(({ name, address }) => name && address ? `${name} <${address}>` : name || address)
          .filter(Boolean).join(", "),
        subject: message.envelope.subject ?? "",
        receivedAt: message.internalDate.toISOString(),
      };
    },
    async body(uid) {
      const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!message) return undefined;
      if (!message.source) throw new Error("The inbox did not return the requested message.");
      return (await simpleParser(message.source, {
        skipTextToHtml: true,
        skipImageLinks: true,
      })).text ?? "";
    },
    close() {
      client.close();
    },
  };
}
