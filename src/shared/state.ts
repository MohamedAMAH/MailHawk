export interface MatchNotification {
  key: string;
  sender: string;
  subject: string;
  receivedAt: string;
}

export interface MailHawkState {
  revision: number;
  status: string;
  matches: readonly MatchNotification[];
}

export interface MailHawkApi {
  getState(): Promise<MailHawkState>;
  onStateChanged(listener: (state: MailHawkState) => void): () => void;
}
