import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkpointFile, CheckpointError } from "../src/main/checkpoint";
import { loadConfig } from "../src/main/config";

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

test("configuration reads both files and reports syntax errors without echoing their contents", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mailhawk-test-"));
  try {
    await assert.rejects(loadConfig(directory), /Could not read \.env/);
    await writeFile(join(directory, ".env"), 'MAIL_USER=test-account\nMAIL_PASSWORD="test#password"\n');
    await writeFile(join(directory, "rules.json"), '[{"id":"course","subjectContains":"Course Update"}]');
    const config = await loadConfig(directory);
    assert.deepEqual(config.credentials, { user: "test-account", pass: "test#password" });
    assert.equal(config.rules[0].subjectContains, "course update");
    await writeFile(join(directory, "rules.json"), "{bad json");
    await assert.rejects(loadConfig(directory), /Fix the JSON syntax in .*rules\.json/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
