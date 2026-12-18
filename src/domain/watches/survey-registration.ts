import type { MessageWatch } from "./index";
import { mentionsCourseRegistration, normalizeText } from "./course-registration";

export const surveyRegistration: MessageWatch = {
  sender: "studienberatung@statistik.tu-dortmund.de",
  searchSubjects: ["registration"],
  matchesSubject(subject) {
    const text = normalizeText(subject);
    return text === "survey registration confirmation" || text === "confirmation of survey registration";
  },
  matchesBody(body) {
    return mentionsCourseRegistration(body) &&
      /\b(?:to complete (?:this|the|your) survey|complete (?:this|the|your) survey|um (?:diese|die) umfrage abzuschlie(?:ß|ss)en)\b/
        .test(normalizeText(body));
  },
};
