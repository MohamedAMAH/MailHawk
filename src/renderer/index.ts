// MailHawk sounding-chart console. A script (not a module); the block keeps its names out of the global scope.
{
  type State = import("../shared/state").MailHawkState;
  type Api = import("../shared/state").MailHawkApi;
  type Phase = import("../shared/state").ListenerPhase;
  type Match = import("../shared/state").MatchNotification;

  const SVG = "http://www.w3.org/2000/svg";
  const SWEEP_MS = 5_000;
  const TRACE_SPAN = 3_600_000;
  const api = (window as Window & { mailhawk?: Api }).mailhawk;
  const byId = <T extends Element>(id: string) => document.getElementById(id) as T | null;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const phaseWord: Record<Phase, string> = {
    starting: "Starting",
    connecting: "Connecting",
    watching: "Listening",
    retrying: "Reconnecting",
    stopped: "Stopped",
  };
  const captionWord: Record<Phase, string> = {
    starting: "Powering up",
    connecting: "Acquiring link",
    watching: "Sweeping",
    retrying: "Searching",
    stopped: "Offline",
  };

  const fullFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "medium" });
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  const clock = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  const stamp = (date: Date) =>
    `${pad(date.getDate())}.${pad(date.getMonth() + 1)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const duration = (ms: number) => {
    const total = Math.max(0, Math.floor(ms / 1000));
    return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
  };

  const phaseElement = byId<HTMLElement>("phase");
  const statusElement = byId<HTMLElement>("status");
  const captionElement = byId<HTMLElement>("caption-state");
  const clockElement = byId<HTMLTimeElement>("clock");
  const uptimeElement = byId<HTMLTimeElement>("uptime");
  const sinceElement = byId<HTMLTimeElement>("since-sync");
  const countElement = byId<HTMLElement>("intercept-count");
  const markName = byId<HTMLElement>("mark-name");
  const sweepElement = byId<HTMLElement>("sweep");
  const pushRing = byId<SVGCircleElement>("push-ring");
  const contactLayer = byId<SVGGElement>("contacts");
  const contourLayer = byId<SVGGElement>("contours");
  const tickLayer = byId<SVGGElement>("bearing-ticks");
  const entryList = byId<HTMLOListElement>("entries");
  const emptyElement = byId<HTMLElement>("empty");
  const emptyTitle = byId<HTMLElement>("empty-title");
  const emptyDetail = byId<HTMLElement>("empty-detail");
  const entryTemplate = byId<HTMLTemplateElement>("entry-template");
  const traceCanvas = byId<HTMLCanvasElement>("trace");

  const entries = new Map<string, HTMLLIElement>();
  let syncs: readonly string[] = [];
  let matches: readonly Match[] = [];
  let revision = -1;
  let phase: Phase = "starting";
  let lastCheckedAt: string | undefined;
  let watchingSince: string | undefined;
  let firstRender = true;
  let sweepAnimation: Animation | undefined;

  // ── Text decode: characters resolve out of noise ──
  const NOISE = "/\\<>#*+=-01ABCDEFHKLMNPRSTVXZ";
  const decoding = new WeakMap<Element, number>();

  function decode(element: Element | null, text: string, duration = 520) {
    if (!element) return;
    cancelAnimationFrame(decoding.get(element) ?? 0);
    if (reducedMotion.matches) {
      element.textContent = text;
      return;
    }
    const start = performance.now();
    const frame = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const settled = Math.floor(progress * text.length);
      element.textContent = [...text].map((char, i) =>
        i < settled || char === " " ? char : NOISE[Math.floor(Math.random() * NOISE.length)]).join("");
      if (progress < 1) decoding.set(element, requestAnimationFrame(frame));
    };
    decoding.set(element, requestAnimationFrame(frame));
  }

  // ── Scope geometry ──
  // Range grows with message age on a log scale: 1 day, 1 week, 1 month and 6 months are labelled rings.
  const MAX_HOURS = 24 * 183; // about six months; anything older sits on the rim
  const range = (hours: number) => 14 + 76 * Math.min(1, Math.log1p(Math.max(0, hours)) / Math.log1p(MAX_HOURS));
  const bearing = (key: string) => {
    let hash = 2166136261;
    for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
    return ((hash >>> 0) % 3600) / 10; // degrees clockwise from the top
  };
  const polar = (degrees: number, distance: number) => {
    const radians = ((degrees - 90) * Math.PI) / 180;
    return { x: Math.cos(radians) * distance, y: Math.sin(radians) * distance };
  };

  function setRing(id: string, labelId: string, hours: number) {
    const r = range(hours);
    byId(id)?.setAttribute("r", r.toFixed(2));
    // Labels sit just inside their ring so none can reach past the dial edge.
    byId(labelId)?.setAttribute("y", (-r + 10).toFixed(2));
  }
  setRing("ring-1d", "label-1d", 24);
  setRing("ring-1w", "label-1w", 24 * 7);
  setRing("ring-1m", "label-1m", 24 * 30);
  setRing("ring-6m", "label-6m", MAX_HOURS);

  // Bearing ticks outside the disc, every 5°, long every 30°
  for (let deg = 0; deg < 360; deg += 5) {
    const major = deg % 30 === 0;
    const a = polar(deg, 101);
    const b = polar(deg, major ? 109 : 105);
    const tick = document.createElementNS(SVG, "line");
    tick.setAttribute("x1", a.x.toFixed(2));
    tick.setAttribute("y1", a.y.toFixed(2));
    tick.setAttribute("x2", b.x.toFixed(2));
    tick.setAttribute("y2", b.y.toFixed(2));
    if (major) tick.setAttribute("class", "major");
    tickLayer?.append(tick);
  }

  // Drifting contour lines: wavy bands over a 400-wide strip that loops every 80px.
  for (let i = 0; i < 7; i++) {
    const y = -90 + i * 30;
    const phaseShift = i * 1.3;
    let d = "";
    for (let x = -140; x <= 260; x += 10) {
      const wave = Math.sin((x + phaseShift * 20) / 18 + i) * 6 + Math.sin((x - i * 11) / 41) * 5;
      d += `${x === -140 ? "M" : "L"} ${x} ${(y + wave).toFixed(1)} `;
    }
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    contourLayer?.append(path);
  }

  // The sweep turns once every five seconds on the document timeline, so contacts can flash on their bearing.
  function startSweep() {
    if (!sweepElement || reducedMotion.matches) return;
    sweepAnimation = sweepElement.animate(
      [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
      { duration: SWEEP_MS, iterations: Infinity },
    );
    sweepAnimation.startTime = 0;
  }

  function plotContacts(list: readonly Match[], arrived: ReadonlySet<string>) {
    if (!contactLayer) return;
    contactLayer.replaceChildren();
    [...list].reverse().forEach((match) => {
      const newest = match === list[0];
      const degrees = bearing(match.key);
      const hours = (Date.now() - new Date(match.receivedAt).getTime()) / 3_600_000;
      const { x, y } = polar(degrees, range(hours));
      const group = document.createElementNS(SVG, "g");
      group.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);

      const flash = document.createElementNS(SVG, "circle");
      flash.setAttribute("class", "contact-flash");
      flash.setAttribute("r", "6");
      group.append(flash);
      if (newest) {
        const beacon = document.createElementNS(SVG, "circle");
        beacon.setAttribute("class", "contact-beacon");
        beacon.setAttribute("r", "7");
        const lock = document.createElementNS(SVG, "circle");
        lock.setAttribute("class", "contact-lock");
        lock.setAttribute("r", "7.5");
        group.append(beacon, lock);
      }
      const dot = document.createElementNS(SVG, "circle");
      dot.setAttribute("class", "contact-dot");
      dot.setAttribute("r", newest ? "3.4" : "2.6");
      group.append(dot);
      contactLayer.append(group);

      if (!reducedMotion.matches) {
        // The flash peaks the instant the sweep crosses this bearing.
        const flashAnimation = flash.animate([
          { opacity: 0.95, transform: "scale(0.7)" },
          { opacity: 0, transform: "scale(2.1)" },
        ], { duration: SWEEP_MS, iterations: Infinity, easing: "cubic-bezier(0.1, 0.8, 0.3, 1)" });
        flashAnimation.startTime = (degrees / 360) * SWEEP_MS;
        if (arrived.has(match.key)) {
          dot.animate([{ transform: "scale(4)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }],
            { duration: 700, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
        }
      }
    });
  }

  // A strong ring leaves the hub when the server pushes.
  function pushPing() {
    if (!pushRing || reducedMotion.matches) return;
    pushRing.animate([
      { transform: "scale(0.02)", opacity: 1 },
      { transform: "scale(1)", opacity: 0 },
    ], { duration: 1_600, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  }

  // ── Oscilloscope trace: the last 60 minutes; the baseline ripples, events spike ──
  const trace = traceCanvas?.getContext("2d");
  const palette = { lime: "", text: "", olive: "", soft: "", panel: "" };

  function readPalette() {
    const styles = getComputedStyle(document.documentElement);
    palette.lime = styles.getPropertyValue("--lime").trim();
    palette.text = styles.getPropertyValue("--text").trim();
    palette.olive = styles.getPropertyValue("--olive").trim();
    palette.soft = styles.getPropertyValue("--text-soft").trim();
    palette.panel = styles.getPropertyValue("--panel").trim();
  }
  readPalette();

  function drawTrace(now: number) {
    if (!traceCanvas || !trace) return;
    const dpr = window.devicePixelRatio || 1;
    const width = traceCanvas.clientWidth;
    const height = traceCanvas.clientHeight;
    if (!width || !height) return;
    if (traceCanvas.width !== Math.round(width * dpr)) {
      traceCanvas.width = Math.round(width * dpr);
      traceCanvas.height = Math.round(height * dpr);
    }
    trace.setTransform(dpr, 0, 0, dpr, 0, 0);
    trace.clearRect(0, 0, width, height);

    const base = height - 12;
    const t = now / 1000;
    const xOf = (time: number) => width - ((Date.now() - time) / TRACE_SPAN) * width;
    const live = phase === "watching";

    // Time scale
    trace.lineWidth = 1;
    trace.strokeStyle = palette.olive;
    trace.beginPath();
    for (let minute = 0; minute <= 60; minute += 5) {
      const x = width - (minute / 60) * width;
      trace.moveTo(Math.round(x) + 0.5, height - (minute % 15 === 0 ? 9 : 5));
      trace.lineTo(Math.round(x) + 0.5, height);
    }
    trace.stroke();

    // Event spikes collected first so the ripple can ride over them
    const spikes: { x: number; h: number; hit: boolean }[] = [];
    for (const sync of syncs) {
      const time = Date.parse(sync);
      if (Date.now() - time <= TRACE_SPAN) spikes.push({ x: xOf(time), h: 0.42, hit: false });
    }
    for (const match of matches) {
      const time = new Date(match.receivedAt).getTime();
      if (Date.now() - time <= TRACE_SPAN) spikes.push({ x: xOf(time), h: 0.92, hit: true });
    }
    const spikeAt = (x: number) => {
      let value = 0;
      for (const spike of spikes) {
        const d = Math.abs(x - spike.x);
        if (d < 9) value = Math.max(value, spike.h * (1 - d / 9));
      }
      return value;
    };

    // Baseline: ripples while live, dashed and flat otherwise
    trace.lineWidth = 1.75;
    trace.strokeStyle = live ? palette.lime : palette.soft;
    trace.setLineDash(live ? [] : phase === "stopped" ? [] : [4, 5]);
    trace.beginPath();
    const amp = live ? 1.6 : 0;
    for (let x = 0; x <= width; x += 2) {
      const ripple = Math.sin(x * 0.09 - t * 3.2) * amp + Math.sin(x * 0.23 + t * 5.1) * amp * 0.5;
      const y = base - ripple - spikeAt(x) * (height - 16);
      if (x === 0) trace.moveTo(x, y); else trace.lineTo(x, y);
    }
    trace.stroke();
    trace.setLineDash([]);

    // Intercept markers
    for (const spike of spikes) {
      if (!spike.hit) continue;
      trace.fillStyle = palette.text;
      trace.beginPath();
      trace.arc(spike.x, base - spike.h * (height - 16), 3.5, 0, Math.PI * 2);
      trace.fill();
    }

    // Leading cursor: the present
    trace.strokeStyle = palette.text;
    trace.lineWidth = 1.5;
    trace.beginPath();
    trace.moveTo(width - 0.75, 0);
    trace.lineTo(width - 0.75, height);
    trace.stroke();
  }

  let traceFrame = 0;
  let lastDraw = 0;
  function loop(now: number) {
    if (now - lastDraw > 33) {
      drawTrace(now);
      lastDraw = now;
    }
    traceFrame = requestAnimationFrame(loop);
  }

  // ── Intercept log ──
  function createEntry(match: Match) {
    const entry = entryTemplate?.content.firstElementChild?.cloneNode(true) as HTMLLIElement;
    const received = new Date(match.receivedAt);
    const time = entry.querySelector("time");
    if (time) {
      time.dateTime = match.receivedAt;
      time.title = fullFormat.format(received);
      time.textContent = stamp(received);
    }
    entry.querySelector(".subject")!.textContent = match.subject || "(No subject)";
    entry.querySelector(".sender")!.textContent = match.sender || "Unknown sender";
    entry.querySelector("button")?.addEventListener("click", () => {
      void api?.openWebmail().catch(() => undefined);
    });
    return entry;
  }

  function renderEntries(list: readonly Match[]) {
    if (!entryList) return new Set<string>();
    const arrived = new Set<string>();
    list.forEach((match, index) => {
      let entry = entries.get(match.key);
      if (!entry) {
        entry = createEntry(match);
        entries.set(match.key, entry);
        if (!firstRender) {
          entry.classList.add("is-arriving");
          arrived.add(match.key);
        }
      }
      entry.classList.toggle("is-newest", index === 0);
      const slot = entryList.children.item(index);
      if (slot !== entry) entryList.insertBefore(entry, slot);
    });
    if (emptyElement) emptyElement.hidden = list.length > 0;
    return arrived;
  }

  const emptyCopy: Record<Phase, [string, string]> = {
    starting: ["No intercepts yet.", "MailHawk is starting up."],
    connecting: ["No intercepts yet.", "Connecting to UniMail. Nothing is being watched until the link is up."],
    watching: ["No intercepts yet.", "MailHawk flags the programming course emails the moment they land."],
    retrying: ["Link lost.", "Reconnecting. Mail that arrived meanwhile is picked up from the checkpoint."],
    stopped: ["Not listening.", "Nothing can be flagged until the problem above is fixed and MailHawk restarts."],
  };

  function render(state: State) {
    if (state.revision <= revision) return;
    revision = state.revision;

    document.body.dataset.phase = state.phase;
    if (state.phase !== phase || firstRender) {
      decode(phaseElement, phaseWord[state.phase]);
      if (captionElement) captionElement.textContent = captionWord[state.phase];
    }
    phase = state.phase;
    if (statusElement) statusElement.textContent = state.status;
    watchingSince = state.watchingSince;
    if (emptyTitle && emptyDetail) {
      [emptyTitle.textContent, emptyDetail.textContent] = emptyCopy[state.phase];
    }
    syncs = state.recentSyncs;

    if (state.lastCheckedAt && state.lastCheckedAt !== lastCheckedAt && !firstRender) pushPing();
    lastCheckedAt = state.lastCheckedAt;

    matches = state.matches;
    const arrived = renderEntries(state.matches);
    if (countElement) countElement.textContent = pad(state.matches.length);
    plotContacts(state.matches, arrived);
    firstRender = false;
  }

  function showBridgeError() {
    if (statusElement && revision < 0) {
      statusElement.textContent = "Could not connect to the MailHawk listener.";
      document.body.dataset.phase = "stopped";
      phase = "stopped";
      decode(phaseElement, phaseWord.stopped);
    }
  }

  // Running clocks
  function tickClocks() {
    const now = new Date();
    if (clockElement) {
      clockElement.textContent = clock(now);
      clockElement.dateTime = now.toISOString();
    }
    if (uptimeElement) {
      uptimeElement.textContent = watchingSince ? duration(now.getTime() - Date.parse(watchingSince)) : "--:--:--";
    }
    if (sinceElement) {
      if (lastCheckedAt) {
        const seconds = Math.floor((now.getTime() - Date.parse(lastCheckedAt)) / 1000);
        sinceElement.textContent = seconds >= 3600
          ? `${Math.floor(seconds / 3600)}h ${pad(Math.floor(seconds / 60) % 60)}m`
          : `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
      } else {
        sinceElement.textContent = "--:--";
      }
    }
  }
  tickClocks();
  setInterval(tickClocks, 1_000);
  setInterval(() => plotContacts(matches, new Set()), 60_000);

  decode(markName, "MailHawk", 700);
  setTimeout(() => document.body.classList.remove("is-booting"), 1_400);
  startSweep();
  if (!reducedMotion.matches) traceFrame = requestAnimationFrame(loop); else drawTrace(0);
  window.addEventListener("pagehide", () => cancelAnimationFrame(traceFrame), { once: true });

  if (api) {
    const unsubscribe = api.onStateChanged(render);
    window.addEventListener("pagehide", unsubscribe, { once: true });
    void api.getState().then(render, showBridgeError);
  } else {
    showBridgeError();
  }
}
