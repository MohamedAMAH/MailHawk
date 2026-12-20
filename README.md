<div align="center">

<img src="assets/logo.png" alt="MailHawk logo" width="120">

# MailHawk

### A desktop inbox watcher for TU Dortmund UniMail. Leave it in the tray to get notified when a matching email arrives.

[**Setup**](#setup) • [**Usage**](#usage) • [**Watches**](#watches) • [**Build from Source**](#build-from-source) • [**How It Works**](#how-it-works) • [**Privacy**](#privacy) • [**Contributing**](#contribution-and-support)

![Version](https://img.shields.io/badge/version-1.0.0-8CB31D)
![Windows](https://img.shields.io/badge/Windows-x64-0078D4?logo=windows&logoColor=white)
![Node](https://img.shields.io/badge/node-%E2%89%A524-339933?logo=node.js&logoColor=white)
![Electron](https://img.shields.io/badge/electron-45.8.1-47848F?logo=electron&logoColor=white)
![TypeScript](https://img.shields.io/badge/typescript-7.0.2-3178C6?logo=typescript&logoColor=white)
![IMAP IDLE](https://img.shields.io/badge/IMAP-IDLE%20push-success)
![Read only](https://img.shields.io/badge/mailbox-read--only-informational)

</div>

MailHawk is a small tray app that watches your UniMail inbox for specific emails. It does not poll. It holds one open IMAP connection, and the server tells it when something new arrives. When a message matches one of its watches, MailHawk lists it in its window and shows a Windows notification.

- **IMAP Push.** MailHawk uses IMAP `IDLE` and syncs when the server reports an inbox change. It also syncs when it connects or reconnects.
- **Read-Only**: The inbox is opened read-only and messages are fetched without touching their flags. MailHawk never marks mail as read, moves it or deletes it.
- **Server-Side Filtering**: The server narrows new messages by sender and subject first. MailHawk only downloads a message body when a watch needs one.
- **Catch-Up After Downtime.** MailHawk saves how far it has scanned and resumes from that point after reconnecting or restarting.
- **Lives in the Tray**: Closing the window hides it. The listener keeps running until you quit from the tray menu.
- **A Scope You Can Read at a Glance**: A sonar-style scope, a 60-minute trace and running clocks show that the link is alive, and every matched email is a contact placed by its age.

## Why I built MailHawk

Some university emails matter a lot and arrive at unpredictable times, like course registrations and survey confirmations. I built MailHawk so I could leave a small app running and get an alert without refreshing webmail all day.

## Setup

MailHawk runs from source on Windows. See [Build from Source](#build-from-source) for the tools you need.

1. Install dependencies with `npm ci`.
2. Create a file named `.env` in Electron's user data folder for the app, which is `%APPDATA%\MailHawk` on Windows. Create the folder if it does not exist.

   ```text
   MAIL_USER=your-uni-account-id
   MAIL_PASSWORD=your-uni-account-password
   ```

   Use your Uni-Account ID for `MAIL_USER` and your Uni-Account password for `MAIL_PASSWORD`. Put the password in quotes if it contains a `#`.
3. Run `npm start` to build and launch the app. The window opens and the logo appears in the system tray. Once the listener connects, the status shows **Listening**.

The server is fixed to `unimail.tu-dortmund.de` on port 993 (TLS). Keep `.env` out of version control. It is not part of this repository.

## Usage

MailHawk keeps watching the inbox in the background after it connects.

- **Close the window** to hide it to the tray. The listener keeps running.
- **Right-click the tray icon** and choose **Show MailHawk** to bring the window back. Starting MailHawk a second time also shows the existing window.
- **Choose Quit MailHawk** from the tray menu to stop the listener and exit.
- **Open webmail.** Each intercept has an arrow button that opens TU Dortmund webmail in your default browser. Find the message there using the subject, sender, and time shown in MailHawk.

### The window

| Part | What it shows |
| --- | --- |
| **Status word** | **Listening**, **Connecting**, **Reconnecting** or **Stopped**, with a plain sentence below it explaining why. |
| **Scope** | A sweep arm turns every five seconds and rings roll out from the center while the link is alive. Each match is a contact. Its distance from the center is the age of the message, with rings at 1 day, 1 week, 1 month and 6 months. Contacts flash as the sweep passes. |
| **Counters** | How long MailHawk has been listening, the time since the last server sync, and the number of intercepts. |
| **Trace** | The last 60 minutes. The line ripples while the link is alive. It spikes at each server sync, and a taller spike with a dot marks each intercept. |
| **Intercepts** | The matched emails, newest first, with the latest one highlighted. |

A strong ring marks a sync completed while the window is receiving live updates. Syncs happen on connection, reconnection, and inbox changes. The steady sweep and rippling baseline show the current listening state.

### States

| State | What you see |
| --- | --- |
| **Listening** | A solid ring, a turning sweep and rolling pings. |
| **Connecting** | Dashed rings, no sweep. Nothing is watched until the link is up. |
| **Reconnecting** | Broken rings. MailHawk retries automatically, starting after 2 seconds and backing off to a limit of 60 seconds. Mail that arrived meanwhile is picked up from the checkpoint. |
| **Stopped** | The scope freezes grey with a strike through it, and the status explains why. |

MailHawk stops, instead of retrying, when the server rejects your sign-in. Fix `MAIL_USER` or `MAIL_PASSWORD` in `.env` and restart the app.

## Watches

MailHawk watches for two kinds of email from the Department of Statistics. They are built in and live in `src/domain/watches/`.

| Watch | Sender | Matches when |
| --- | --- | --- |
| **Registration announcement** | `dekanat.statistik@tu-dortmund.de` | The subject announces a programming course registration, in German (*Anmeldung Programmierkurse*) or English (*Registration for Programming Courses*), for any semester. |
| **Survey registration confirmation** | `studienberatung@statistik.tu-dortmund.de` | The subject is *Survey registration confirmation* **and** the body mentions the programming courses and asks you to complete the survey. The body check tells it apart from other surveys that use the same template. |

To add a watch, create a file in `src/domain/watches/` that implements the `MessageWatch` interface (a sender, search keywords, a subject check and an optional body check), then add it to the list in `src/domain/watches/index.ts`.

## Build from Source

### Requirements

| Tool | Version |
| --- | --- |
| Node.js | 24 or newer |
| Electron | 45.8.1 |
| TypeScript | 7.0.2 |
| imapflow | 2.15.0 |
| mailparser | 3.15.5 |

The last four install with `npm ci`. MailHawk targets Windows x64.

```powershell
npm ci
npm start       # build and run
```

### Scripts

| Script | Purpose |
| --- | --- |
| `npm start` | Build and launch from source |
| `npm run build` | Compile TypeScript to `dist/` and copy the window files and fonts |
| `npm run typecheck` | Type-check without emitting files |
| `npm test` | Run the unit tests |

### The logo

`assets/logo.svg` is the source of the logo. `assets/logo.png` is a 1024×1024 PNG with a transparent background, drawn from the same shapes. The tray icon, the window icon and the top-left mark in the window all use the PNG. To change the logo, edit the SVG and render the PNG again.

## How It Works

1. **At startup**, MailHawk reads your credentials from `.env` and loads its checkpoint, a small file with your account name, the mailbox's `UIDVALIDITY` value, and the highest UID it has scanned through.
2. **It connects** to `unimail.tu-dortmund.de:993` over TLS, opens `INBOX` read-only, and listens for changes with `IDLE`. On the first successful connection, it sets a checkpoint for future arrivals.
3. **When the server pushes a change**, MailHawk asks it, in one search, for new messages from the watched senders whose subjects contain the watches' keywords. Only those candidates are looked at.
4. **For each candidate**, it reads the sender and subject. If a watch also needs a body check, it downloads that one message and reads its text.
5. **On a match**, the message appears in the intercept log and MailHawk requests a Windows notification. The checkpoint advances as candidates are processed and through the scanned range when the sync finishes.
6. **If the connection drops**, MailHawk reconnects with an increasing delay and checks everything after the checkpoint. If the server renumbers the mailbox (`UIDVALIDITY` changes), it starts again from the newest message and says so in the status.
7. **To keep the line open**, the connection leaves `IDLE` and re-enters it every 25 minutes. This is a keepalive only and does not check for mail.

## Repository Layout

| Path | Responsibility |
| --- | --- |
| `src/main` | The window, tray, UniMail connection, listener lifecycle, credentials and checkpoint. All mail access stays here. |
| `src/domain/watches` | The watches and the matcher interface. |
| `src/preload` | The restricted bridge between the window and the main process. |
| `src/renderer` | The window itself: markup, styles and the scope, trace and log. |
| `src/shared` | The state and API types shared by the main process and the window. |
| `assets` | The logo (SVG source and PNG). |
| `scripts` | The build step that copies the window files and fonts. |
| `tests` | Tests for the watches, the checkpoint, the credentials and the listener. |

## Documentation

See [AGENTS.md](AGENTS.md) for development notes and repository conventions.

## Known Limitations

- Windows only. The notification uses the Windows tray balloon, and the app has only been run on Windows.
- Start MailHawk manually with `npm start`. It runs from source.
- The server, the mailbox (`INBOX`) and the two watches are fixed in the code. There is no settings screen for them.
- The first successful connection sets the starting point for future matches. Later launches catch up from the saved checkpoint.
- Only the Uni-Account login on `unimail.tu-dortmund.de` is supported. Other mail servers are not.

## Contribution and Support

Issues and pull requests are welcome. Before opening a pull request, run:

```sh
npm run typecheck
npm test
```

## Privacy

- The inbox listener connects to `unimail.tu-dortmund.de` over TLS. The window loads its fonts and logo from local files.
- It reads your mailbox read-only. It does not change flags, move or delete mail.
- It downloads a message body only for the rare message that needs a body check, and it keeps nothing from it. Message text and links, including personal survey links, are never logged or saved.
- The checkpoint file stores your account name, the mailbox's `UIDVALIDITY` value, and the last scanned UID.
- The list of matches and the sync history live in memory and are gone when you quit.
- The main process reads your password from a plain-text `.env` file in `%APPDATA%\MailHawk` and uses it to sign in over TLS. The renderer never receives the credentials.
- The window is sandboxed, cannot navigate away and loads only its own files. The "Open webmail" button asks the main process to open a fixed address in your browser.

## License

MailHawk was created by MohamedAMAH and is released under the [MIT License](LICENSE). You can use, modify, share, and sell the code. Keep the copyright and permission notices with any copy or substantial portion of the software.

Bundled fonts are used under the SIL Open Font License:

- [Bricolage Grotesque](https://fonts.google.com/specimen/Bricolage+Grotesque)
- [Spline Sans Mono](https://fonts.google.com/specimen/Spline+Sans+Mono)
