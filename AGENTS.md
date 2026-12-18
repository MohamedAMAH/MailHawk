# MailHawk

- The Windows app uses Electron and TypeScript. Run `npm start` to compile the app and launch Electron locally. Use `npm run typecheck` and `npm test` to verify changes.
- `src/main/` owns the window, tray, UniMail connection, listener lifecycle, and per-user configuration and checkpoint. The host is fixed to `unimail.tu-dortmund.de:993` and the selected mailbox is read-only. Keep IMAP credentials, raw mail, and storage access in the main process.
- `src/domain/` handles rule validation and matching. `src/shared/` defines the UI state and API types. `src/preload/` exposes the restricted state bridge, and `src/renderer/` contains the intentionally minimal session list.
- Runtime configuration belongs in Electron's user data directory, typically `%APPDATA%\MailHawk`. The app reads `MAIL_USER` and `MAIL_PASSWORD` from `.env` and reads the watch rules from `rules.json`. Keep passwords, message bodies, and tokenized URLs out of logs and test fixtures.
- MailHawk starts with new arrivals, resumes from its saved UID checkpoint, and reports a new baseline if the server changes UIDVALIDITY. Tests cover rules, local state, listener retries, and downtime catch-up.
- Closing the window hides it while the inbox watcher keeps running. The tray icon lives at `assets/tray.png`. Its right-click menu shows the window or quits the app and stops the watcher.
- Treat `reference/` as outside the application.
