import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { parseRules, type Rule } from "../domain/rules";

export interface Credentials {
  user: string;
  pass: string;
}

export interface WatchConfig {
  credentials: Credentials;
  rules: Rule[];
}

async function readConfigFile(directory: string, name: string): Promise<string> {
  try {
    return await readFile(join(directory, name), "utf8");
  } catch {
    throw new Error(`Could not read ${name}. Add it to ${directory} and restart MailHawk.`);
  }
}

export async function loadConfig(directory: string): Promise<WatchConfig> {
  const env = parseEnv(await readConfigFile(directory, ".env"));
  const user = env.MAIL_USER?.trim();
  const pass = env.MAIL_PASSWORD;
  if (!user || !pass?.trim()) {
    throw new Error(`Set MAIL_USER and MAIL_PASSWORD in ${join(directory, ".env")}, then restart MailHawk.`);
  }

  const source = await readConfigFile(directory, "rules.json");
  let input: unknown;
  try {
    input = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error(`Fix the JSON syntax in ${join(directory, "rules.json")}, then restart MailHawk.`);
  }
  try {
    return { credentials: { user, pass }, rules: parseRules(input) };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "The rules are invalid.";
    throw new Error(`${detail} Check ${join(directory, "rules.json")} and restart MailHawk.`);
  }
}
