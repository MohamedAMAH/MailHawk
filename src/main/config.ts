import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";

export interface Credentials {
  user: string;
  pass: string;
}

export async function loadCredentials(directory: string): Promise<Credentials> {
  const path = join(directory, ".env");
  let source: string;
  try {
    source = await readFile(path, "utf8");
  } catch {
    throw new Error(`Could not read .env. Add it to ${directory} and restart MailHawk.`);
  }
  const env = parseEnv(source);
  const user = env.MAIL_USER?.trim();
  const pass = env.MAIL_PASSWORD;
  if (!user || !pass?.trim()) {
    throw new Error(`Set MAIL_USER and MAIL_PASSWORD in ${path}, then restart MailHawk.`);
  }
  return { user, pass };
}
