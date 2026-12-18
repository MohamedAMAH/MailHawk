import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { parseRules } from "../src/domain/rules";
import type { Checkpoint, CheckpointStore } from "../src/main/checkpoint";
import type { WatchConfig } from "../src/main/config";
import type { InboxSession } from "../src/main/unimail";
import { watchInbox } from "../src/main/watch-inbox";
import type { MatchNotification } from "../src/shared/state";

const config: WatchConfig = {
  credentials: { user: "test-account", pass: "test-password" },
  rules: parseRules([
    { id: "header", subjectContains: "course update" },
    { id: "body", sender: "courses@example.org", subjectContains: "course update", bodyContains: ["Python"] },
  ]),
};

class FakeInbox implements InboxSession {
  nextUid = 5;
  uidValidity = "100";
  subjects = new Map<number, string>([[4, "Course update"]]);
  searchedAfter: number[] = [];
  fetchedBodies: number[] = [];
  failFetch = new Set<number>();
  openError?: Error;
  beforeHeaders?: () => void;
  closeCount = 0;
  private notify: () => void = () => undefined;
  private disconnect: () => void = () => undefined;

  async open() {
    if (this.openError) throw this.openError;
    return { nextUid: this.nextUid, uidValidity: this.uidValidity };
  }
  onChange(listener: () => void) {
    this.notify = listener;
  }
  onDisconnect(listener: () => void) {
    this.disconnect = listener;
  }
  async searchAfter(lastUid: number) {
    this.searchedAfter.push(lastUid);
    return [...this.subjects.keys()].filter((uid) => uid > lastUid).sort((a, b) => a - b);
  }
  async headers(uid: number) {
    this.beforeHeaders?.();
    if (this.failFetch.has(uid)) throw new Error("Fetch interrupted.");
    const subject = this.subjects.get(uid);
    if (subject === undefined) return undefined;
    return {
      sender: "Courses",
      senderAddresses: ["courses@example.org"],
      subject,
      receivedAt: "2026-12-17T09:00:00.000Z",
    };
  }
  async body(uid: number) {
    this.fetchedBodies.push(uid);
    return "Winter Python course";
  }
  arrive(uid: number, subject: string) {
    this.subjects.set(uid, subject);
    this.notify();
  }
  close() {
    this.closeCount++;
    this.disconnect();
  }
}

function harness(initial?: Checkpoint) {
  let checkpoint = initial;
  const saved: Checkpoint[] = [];
  const statuses: string[] = [];
  const matches: MatchNotification[] = [];
  const retryDelays: number[] = [];
  const checkpoints: CheckpointStore = {
    load: async () => checkpoint,
    save: async (value) => {
      checkpoint = { ...value };
      saved.push(checkpoint);
    },
  };
  const start = (...sessions: FakeInbox[]) => watchInbox({
    config,
    checkpoints,
    connect: () => {
      const session = sessions.shift();
      assert.ok(session, "unexpected reconnect");
      return session;
    },
    onStatus: (status) => statuses.push(status),
    onMatch: (match) => matches.push(match),
    waitToRetry: async (milliseconds) => { retryDelays.push(milliseconds); },
  });
  return { start, saved, statuses, matches, retryDelays };
}

async function until(condition: () => boolean) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (condition()) return;
    await setImmediate();
  }
  assert.fail("The listener did not reach the expected state.");
}

test("starts at UIDNEXT and serializes overlapping arrival events", async () => {
  const inbox = new FakeInbox();
  const fixture = harness();
  const watcher = fixture.start(inbox);
  try {
    await until(() => fixture.statuses.some((status) => status.startsWith("Watching")));
    assert.deepEqual(fixture.matches, []);
    assert.deepEqual(inbox.searchedAfter, [4]);
    inbox.beforeHeaders = () => {
      inbox.beforeHeaders = undefined;
      inbox.arrive(6, "Unrelated");
      inbox.arrive(7, "Course update again");
    };
    inbox.arrive(5, "Course update");
    await until(() => fixture.matches.length === 2);
    assert.deepEqual(fixture.matches.map(({ key }) => key), ["100:5", "100:7"]);
    assert.deepEqual(inbox.fetchedBodies, [5, 7]);
    assert.deepEqual(fixture.saved.map(({ lastUid }) => lastUid), [4, 5, 6, 7]);
  } finally {
    await watcher.stop();
  }
});

test("a failed fetch stays eligible on reconnect and a later launch only checks newer UIDs", async () => {
  const fixture = harness({ account: config.credentials.user, uidValidity: "100", lastUid: 4 });
  const interrupted = new FakeInbox();
  interrupted.subjects.set(5, "Course update");
  interrupted.failFetch.add(5);
  const reconnected = new FakeInbox();
  reconnected.subjects.set(5, "Course update");
  const firstRun = fixture.start(interrupted, reconnected);
  try {
    await until(() => fixture.matches.length === 1);
    assert.deepEqual(fixture.retryDelays, [2_000]);
    assert.deepEqual(reconnected.searchedAfter, [4]);
    assert.deepEqual(fixture.saved.map(({ lastUid }) => lastUid), [5]);
  } finally {
    await firstRun.stop();
  }

  const afterRestart = new FakeInbox();
  afterRestart.subjects.set(5, "Course update");
  afterRestart.subjects.set(6, "New course update");
  const secondRun = fixture.start(afterRestart);
  try {
    await until(() => fixture.matches.length === 2);
    assert.deepEqual(afterRestart.searchedAfter, [5]);
    assert.deepEqual(fixture.matches.map(({ key }) => key), ["100:5", "100:6"]);
  } finally {
    await secondRun.stop();
  }
});

test("credential rejection stops without reconnecting", async () => {
  const inbox = new FakeInbox();
  inbox.openError = Object.assign(new Error("Rejected"), { authenticationFailed: true });
  const fixture = harness();
  const watcher = fixture.start(inbox);
  await watcher.done;
  assert.equal(inbox.closeCount, 1);
  assert.deepEqual(fixture.retryDelays, []);
  assert.match(fixture.statuses.at(-1) ?? "", /rejected sign-in/);
});

test("an inbox ID reset establishes a new baseline and reports the reset", async () => {
  const inbox = new FakeInbox();
  inbox.uidValidity = "200";
  const fixture = harness({ account: config.credentials.user, uidValidity: "100", lastUid: 900 });
  const watcher = fixture.start(inbox);
  try {
    await until(() => fixture.statuses.some((status) => status.includes("reset the inbox IDs")));
    assert.deepEqual(fixture.saved, [{ account: config.credentials.user, uidValidity: "200", lastUid: 4 }]);
    inbox.arrive(5, "Course update");
    await until(() => fixture.matches.length === 1);
    assert.equal(fixture.matches[0].key, "200:5");
  } finally {
    await watcher.stop();
  }
});
