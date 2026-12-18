import assert from "node:assert/strict";
import { test } from "node:test";
import { simpleParser } from "mailparser";
import { matchedRuleIds, matchHeaders, parseRules } from "../src/domain/rules";

const headers = {
  senderAddresses: ["updates@example.org"],
  sender: "Updates",
  subject: "Course Registration Update",
  receivedAt: "2026-12-17T09:00:00.000Z",
};

test("requires every configured condition and matches the full sender address", () => {
  const rules = parseRules([
    { id: "subject", subjectContains: "registration" },
    { id: "sender-and-body", sender: "UPDATES@example.org", bodyContains: ["Python", "Winter"] },
    { id: "other-sender", sender: "dates@example.org", subjectContains: "registration" },
    { id: "other-subject", sender: "updates@example.org", subjectContains: "exams" },
  ]);
  const candidates = matchHeaders(rules, headers);
  assert.deepEqual(matchedRuleIds(candidates), ["subject"]);
  assert.deepEqual(matchedRuleIds(candidates, "Winter courses"), ["subject"]);
  assert.deepEqual(matchedRuleIds(candidates, "WINTER Python course"), ["subject", "sender-and-body"]);
});

test("matches readable text decoded from an HTML-only email", async () => {
  const raw = [
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "",
    "<p>Course registration: <b>Python</b>.</p>",
  ].join("\r\n");
  const message = await simpleParser(raw, { skipTextToHtml: true, skipImageLinks: true });
  const rules = parseRules([{ id: "body", bodyContains: ["python"] }]);
  assert.deepEqual(matchedRuleIds(rules, message.text), ["body"]);
});

test("rejects invalid rule files", () => {
  for (const invalid of [
    {}, [], [null], [{ id: "no-conditions" }],
    [{ id: "empty", bodyContains: [] }],
    [{ id: "unsupported", subject: "hello" }],
    [{ id: "partial-address", sender: "example.org" }],
    [{ id: "same", subjectContains: "one" }, { id: "same", subjectContains: "two" }],
  ]) {
    assert.throws(() => parseRules(invalid));
  }
});
