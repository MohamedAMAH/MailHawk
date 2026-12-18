import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkpointFile, CheckpointError } from "../src/main/checkpoint";
import { loadCredentials } from "../src/main/config";

test("the checkpoint store replaces a saved checkpoint and rejects corrupt data", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mailhawk-test-"));
  try {
    const path = join(directory, "inbox-checkpoint.json");
    const store = checkpointFile(path);
    const first = { account: "test-account", uidValidity: "123", lastUid: 5 };
    const latest = { ...first, lastUid: 6 };
    assert.equal(await store.load(), undefined);
    await store.save(first);
    await store.save(latest);
    assert.deepEqual(await store.load(), latest);
    await writeFile(path, "{", "utf8");
    await assert.rejects(store.load(), CheckpointError);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("configuration only requires the UniMail credentials file", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mailhawk-test-"));
  try {
    await assert.rejects(loadCredentials(directory), /Could not read \.env/);
    await writeFile(join(directory, ".env"), 'MAIL_USER=test-account\nMAIL_PASSWORD="test#password"\n');
    assert.deepEqual(await loadCredentials(directory), { user: "test-account", pass: "test#password" });
    await writeFile(join(directory, ".env"), "MAIL_USER=test-account\n");
    await assert.rejects(loadCredentials(directory), /Set MAIL_USER and MAIL_PASSWORD/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
