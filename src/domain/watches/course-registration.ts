const registrationTitle = /\b(?:registration (?:for )?programming courses?|anmeldung (?:fur (?:die )?)?programmierkurse)\b/;

export function normalizeText(text: string): string {
  return text.normalize("NFKD").toLowerCase().replace(/\p{Mark}/gu, "")
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ").trim();
}

export function mentionsCourseRegistration(text: string): boolean {
  return registrationTitle.test(normalizeText(text));
}
