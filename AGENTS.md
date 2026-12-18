# MailHawk

- The Windows app uses Electron and TypeScript. Run `npm start` to compile the app and launch Electron locally. Use `npm run typecheck` and `npm test` to verify changes.
- `src/main/` owns the window, tray, UniMail connection, listener lifecycle, and per-user configuration and checkpoint. The host is fixed to `unimail.tu-dortmund.de:993` and the selected mailbox is read-only. Keep IMAP credentials, raw mail, and storage access in the main process.
- `src/domain/watches/` defines the two programming course watches. The registration announcement matches on sender and subject. The survey registration email also needs the course title and a prompt to complete the survey. An additional watch can use the same matcher interface.
- The IMAP server filters new UIDs by the watches' senders and subject keywords before the app fetches any candidates. MailHawk only reads the body for a candidate that needs a body check. It starts with new arrivals, resumes from its UID checkpoint, and reports a new baseline if UIDVALIDITY changes.
- `src/shared/` defines the UI state and API types. `src/preload/` exposes the restricted state bridge, and `src/renderer/` contains the intentionally minimal session list.
- Put `.env` with `MAIL_USER` and `MAIL_PASSWORD` in Electron's user data directory, typically `%APPDATA%\MailHawk`. The watches are built in. Keep passwords, message bodies, and tokenized URLs out of logs and test fixtures.
- Closing the window hides it while the inbox watcher keeps running. Matches show in the session list and trigger a Windows notification through the tray icon at `assets/tray.png`. Its right-click menu shows the window or quits the app and stops the watcher.
- Treat `reference/` as outside the application.
