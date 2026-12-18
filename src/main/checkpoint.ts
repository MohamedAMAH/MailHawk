import { randomUUID } from "node:crypto";
import { open, readFile, rename, rm } from "node:fs/promises";

export interface Checkpoint {
  account: string;
  uidValidity: string;
  lastUid: number;
}

export interface CheckpointStore {
  load(): Promise<Checkpoint | undefined>;
  save(checkpoint: Checkpoint): Promise<void>;
}

export class CheckpointError extends Error {}

const isCheckpoint = (value: unknown): value is Checkpoint =>
  typeof value === "object" && value !== null &&
  "account" in value && typeof value.account === "string" && value.account.length > 0 &&
  "uidValidity" in value && typeof value.uidValidity === "string" && /^[1-9]\d*$/.test(value.uidValidity) &&
  "lastUid" in value && typeof value.lastUid === "number" &&
  Number.isInteger(value.lastUid) && value.lastUid >= 0 && value.lastUid <= 0xffffffff;

export function checkpointFile(path: string): CheckpointStore {
  return {
    async load() {
      try {
        const checkpoint: unknown = JSON.parse(await readFile(path, "utf8"));
        if (!isCheckpoint(checkpoint)) {
          throw new Error("Invalid checkpoint.");
        }
        return checkpoint;
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
        throw new CheckpointError(`Could not read the inbox checkpoint at ${path}.`);
      }
    },
    async save(checkpoint) {
      const temporaryPath = `${path}.${randomUUID()}.tmp`;
      try {
        const file = await open(temporaryPath, "wx", 0o600);
        try {
          await file.writeFile(`${JSON.stringify(checkpoint)}\n`, "utf8");
          await file.sync();
        } finally {
          await file.close();
        }
        await rename(temporaryPath, path);
      } catch {
        await rm(temporaryPath, { force: true }).catch(() => undefined);
        throw new CheckpointError(`Could not save the inbox checkpoint at ${path}.`);
      }
    },
  };
}
