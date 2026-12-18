export interface Rule {
  id: string;
  sender?: string;
  subjectContains?: string;
  bodyContains?: string[];
}

export interface MessageHeaders {
  senderAddresses: readonly string[];
  sender: string;
  subject: string;
  receivedAt: string;
}

function normalized(value: string): string {
  return value.normalize("NFC").toLowerCase();
}

function optionalText(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value.trim();
}

export function parseRules(input: unknown): Rule[] {
  if (!Array.isArray(input) || !input.length) {
    throw new Error("Provide an array with at least one rule.");
  }

  const ids = new Set<string>();
  const knownFields = new Set(["id", "sender", "subjectContains", "bodyContains"]);
  return input.map((item, index) => {
    const label = `Rule ${index + 1}`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`${label} must be an object.`);
    }

    const value = item as Record<string, unknown>;
    if (Object.keys(value).some((key) => !knownFields.has(key))) {
      throw new Error(`${label} contains an unknown field.`);
    }
    const id = optionalText(value.id, `${label} ID`);
    if (!id || ids.has(id)) {
      throw new Error(`${label} must have a unique ID.`);
    }
    const sender = optionalText(value.sender, `${label} sender`);
    if (sender && !/^[^\s@<>]+@[^\s@<>]+$/.test(sender)) {
      throw new Error(`${label} sender must be an email address.`);
    }
    const subjectContains = optionalText(value.subjectContains, `${label} subjectContains`);

    let bodyContains: string[] | undefined;
    if (value.bodyContains !== undefined) {
      if (!Array.isArray(value.bodyContains) || !value.bodyContains.length) {
        throw new Error(`${label} bodyContains must be a non-empty array of strings.`);
      }
      bodyContains = value.bodyContains.map((keyword) => {
        if (typeof keyword !== "string" || !keyword.trim()) {
          throw new Error(`${label} body keywords must be non-empty strings.`);
        }
        return normalized(keyword.trim());
      });
    }

    if (!sender && !subjectContains && !bodyContains) {
      throw new Error(`${label} must have at least one condition.`);
    }
    ids.add(id);
    return {
      id,
      sender: sender && normalized(sender),
      subjectContains: subjectContains && normalized(subjectContains),
      bodyContains,
    };
  });
}

export function matchHeaders(rules: readonly Rule[], headers: MessageHeaders): Rule[] {
  const addresses = headers.senderAddresses.map(normalized);
  const subject = normalized(headers.subject);
  return rules.filter((rule) =>
    (!rule.sender || addresses.includes(rule.sender)) &&
    (!rule.subjectContains || subject.includes(rule.subjectContains)));
}

export function matchedRuleIds(candidates: readonly Rule[], body?: string): string[] {
  const text = body === undefined ? undefined : normalized(body);
  return candidates
    .filter((rule) => !rule.bodyContains ||
      (text !== undefined && rule.bodyContains.every((keyword) => text.includes(keyword))))
    .map((rule) => rule.id);
}
