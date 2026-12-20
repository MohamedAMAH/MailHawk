export interface MatchNotification {
  key: string;
  sender: string;
  subject: string;
  receivedAt: string;
}

/** What the listener is doing right now; `status` carries the human-readable detail. */
export type ListenerPhase = "starting" | "connecting" | "watching" | "retrying" | "stopped";

export interface MailHawkState {
  revision: number;
  phase: ListenerPhase;
  status: string;
  /** ISO time the inbox was last synced: on connect and on every change the server pushes. */
  lastCheckedAt?: string;
  /** ISO time the listener entered the listening phase; unset while it is not listening. */
  watchingSince?: string;
  /** ISO times of every sync in the last 24 hours, oldest first. */
  recentSyncs: readonly string[];
  matches: readonly MatchNotification[];
}

export interface MailHawkApi {
  getState(): Promise<MailHawkState>;
  onStateChanged(listener: (state: MailHawkState) => void): () => void;
  /** Opens TU Dortmund webmail in the default browser. */
  openWebmail(): Promise<void>;
}
