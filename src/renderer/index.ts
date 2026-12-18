type RendererState = import("../shared/state").MailHawkState;
type RendererApi = import("../shared/state").MailHawkApi;

const mailhawkApi = (window as Window & { mailhawk?: RendererApi }).mailhawk;
const statusElement = document.querySelector<HTMLParagraphElement>("#status");
const matchList = document.querySelector<HTMLOListElement>("#matches");
const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const rows = new Map<string, HTMLLIElement>();
let revision = -1;

function render(state: RendererState) {
  if (state.revision <= revision || !statusElement || !matchList) return;
  revision = state.revision;
  statusElement.textContent = state.status;
  for (const [index, match] of state.matches.entries()) {
    let row = rows.get(match.key);
    if (!row) {
      row = document.createElement("li");
      const subject = document.createElement("strong");
      subject.textContent = match.subject || "(No subject)";
      const sender = document.createElement("span");
      sender.textContent = match.sender || "Unknown sender";
      const time = document.createElement("time");
      time.dateTime = match.receivedAt;
      time.textContent = formatter.format(new Date(match.receivedAt));
      row.append(subject, sender, time);
      rows.set(match.key, row);
    }
    const current = matchList.children.item(index);
    if (current !== row) matchList.insertBefore(row, current);
  }
}

function showBridgeError() {
  if (statusElement && revision < 0) {
    statusElement.textContent = "Could not connect to the MailHawk listener.";
  }
}

if (mailhawkApi) {
  const unsubscribe = mailhawkApi.onStateChanged(render);
  window.addEventListener("pagehide", unsubscribe, { once: true });
  void mailhawkApi.getState().then(render, showBridgeError);
} else {
  showBridgeError();
}
