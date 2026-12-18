import assert from "node:assert/strict";
import { test } from "node:test";
import { simpleParser } from "mailparser";
import { matchingWatches } from "../src/domain/watches";
import { registrationAnnouncement } from "../src/domain/watches/registration-announcement";
import { surveyRegistration } from "../src/domain/watches/survey-registration";

function headers(subject: string, address: string) {
  return { subject, senderAddresses: [address], sender: address, receivedAt: "2027-04-01T10:00:00Z" };
}

test("matches the registration announcement in either language across semesters", () => {
  const sender = registrationAnnouncement.sender;
  for (const subject of ["ANMELDUNG: Programmierkurse SoSe 2027", "Registration for Programming Courses — summer 2027"]) {
    assert.deepEqual(matchingWatches(headers(subject, sender.toUpperCase())), [registrationAnnouncement]);
    assert.deepEqual(matchingWatches(headers(subject, `other-${sender}`)), []);
  }
  assert.deepEqual(matchingWatches(headers("Programming courses have ended", sender)), []);
});

test("selects the survey registration email and excludes the participation email", () => {
  const sender = surveyRegistration.sender;
  assert.deepEqual(matchingWatches(headers("Survey registration confirmation", sender)), [surveyRegistration]);
  assert.deepEqual(matchingWatches(headers("Confirmation of your participation in our survey", sender)), []);
  assert.equal(surveyRegistration.matchesBody?.("You completed the survey Registration for programming courses."), false);
  assert.equal(surveyRegistration.matchesBody?.("Registration for seminars. To complete this survey, follow the instructions."), false);
  assert.equal(surveyRegistration.matchesBody?.("Anmeldung für die Programmierkurse im Sommersemester. Um diese Umfrage abzuschließen, folgen Sie dem Link."), true);
});

test("the course survey registration matches an HTML-only body with new semester wording", async () => {
  const raw = [
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "",
    "<p>Survey: Registration for <b>programming courses</b>, summer semester 2027.</p>",
    "<p>To complete this survey, follow the instructions.</p>",
  ].join("\r\n");
  const message = await simpleParser(raw, { skipTextToHtml: true, skipImageLinks: true });
  assert.equal(surveyRegistration.matchesBody?.(message.text ?? ""), true);
});
