import { registrationAnnouncement } from "./registration-announcement";
import { surveyRegistration } from "./survey-registration";

export interface MessageHeaders {
  senderAddresses: readonly string[];
  sender: string;
  subject: string;
  receivedAt: string;
}

export interface MessageWatch {
  sender: string;
  searchSubjects: readonly string[];
  matchesSubject(subject: string): boolean;
  matchesBody?(body: string): boolean;
}

export const courseWatches = [registrationAnnouncement, surveyRegistration] satisfies MessageWatch[];

export function matchingWatches(headers: MessageHeaders): MessageWatch[] {
  const addresses = headers.senderAddresses.map((address) => address.toLowerCase());
  return courseWatches.filter((watch) =>
    addresses.includes(watch.sender) && watch.matchesSubject(headers.subject));
}
