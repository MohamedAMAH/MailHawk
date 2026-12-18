import type { MessageWatch } from "./index";
import { mentionsCourseRegistration } from "./course-registration";

export const registrationAnnouncement: MessageWatch = {
  sender: "dekanat.statistik@tu-dortmund.de",
  searchSubjects: ["programmierkurse", "programming"],
  matchesSubject: mentionsCourseRegistration,
};
