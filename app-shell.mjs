const ALERT_KEY = "aurelia.signalAlerts.v1";
const QUIET_KEY = "aurelia.quietWhileWorking.v1";
const DELIVERED_KEY = "aurelia.deliveredAlerts.v1";
const PUSH_API_URL = "https://aurelia-push.soniprifti77.workers.dev";
const installButton = document.getElementById("install-app");
const alertsButton = document.getElementById("signal-alerts");
const settingsButton = document.getElementById("settings-open");
const settingsDialog = document.getElementById("notification-settings");
const notificationToggle = document.getElementById("notification-toggle");
const notificationState = document.getElementById("notification-state");
const notificationInstructions = document.getElementById("notification-instructions");
const signalModeSelect = document.getElementById("signal-mode");
const quietToggle = document.getElementById("quiet-while-working");
const toastStack = document.getElementById("signal-toast-stack");
const installHelp = document.getElementById("install-help");
const viewLinks = [...document.querySelectorAll("[data-view-link]")];
const views = [...document.querySelectorAll(".app-view[data-view]")];
let installPrompt = null;
let alertsEnabled = false;
let quietWhileWorking = false;
let pushError = "";
let currentSignalConfig = null;
let lastConfigSignature = "";

try {
  alertsEnabled = localStorage.getItem(ALERT_KEY) === "true"
    && "Notification" in window && Notification.permission === "granted";
  quietWhileWorking = localStorage.getItem(QUIET_KEY) === "true";
  if (quietToggle) quietToggle.checked = quietWhileWorking;
  signalModeSelect.value = localStorage.getItem("aurelia.signalMode.v1") === "strict" ? "strict" : "trend";
} catch { if (signalModeSelect) signalModeSelect.value = "trend"; }

function renderAlerts() {
  const supported = "Notification" in window;
  const permission = supported ? Notification.permission : "unsupported";
  if (permission !== "granted") alertsEnabled = false;
  if (alertsButton) {
    alertsButton.setAttribute("aria-pressed", String(alertsEnabled));
    alertsButton.textContent = alertsEnabled ? "Alerts on · Settings" : "Set up alerts";
  }
  if (notificationToggle) {
    notificationToggle.disabled = !supported;
    notificationToggle.textContent = !supported ? "Not available in this browser"
      : alertsEnabled ? "Turn off notifications" : permission === "denied" ? "Permission blocked" : "Turn on notifications";
  }
  if (notificationState) {
    notificationState.textContent = !supported
      ? "This browser cannot show notifications. On iPhone, first add Aurelia to the Home Screen and open it from its icon."
      : permission === "denied" ? "Notifications are blocked by the browser. Use the steps below to allow this site, then return here."
        : pushError ? pushError
          : alertsEnabled ? quietWhileWorking
            ? "Alerts are on. While Aurelia is focused, signals use quiet popups; background alerts still work when this app is closed."
            : "Notifications are on. Aurelia checks your selected market every minute and can alert while this app is closed."
          : permission === "granted" ? "Your browser allows notifications, but Aurelia alerts are currently off."
            : "Notifications are available but not enabled. Turn them on below, then choose Allow in the browser prompt.";
  }
  if (notificationInstructions) {
    const agent = navigator.userAgent;
    notificationInstructions.textContent = /iPhone|iPad|iPod/i.test(agent)
      ? "iPhone: open this site in Safari, use Share → Add to Home Screen, then open Aurelia from its new icon and tap Turn on notifications. If previously blocked, check iPhone Settings → Notifications → Aurelia. iOS 16.4 or later is required."
      : /Android/i.test(agent)
        ? "Android Chrome: open the three-dot menu → Settings → Site settings → Notifications → soniprifti.github.io → Allow. Return here and tap Turn on notifications. If Chrome itself is blocked, enable notifications for Chrome in Android Settings → Apps."
        : "Desktop Chrome or Edge: select the site-controls icon beside the address, open Site settings, set Notifications to Allow, then return and tap Turn on notifications.";
  }
  document.getElementById("notification-help")?.toggleAttribute("open", permission === "denied");
}

function openSettings() {
  renderAlerts();
  if (settingsDialog && !settingsDialog.open) settingsDialog.showModal();
}

function decodeApplicationServerKey(value) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function serverPushConfig() {
  const response = await fetch(`${PUSH_API_URL}/push/config`, { cache: "no-store", credentials: "omit" });
  const data = await response.json();
  if (!response.ok || !data.publicKey) throw new Error(data.error || `Push service unavailable (${response.status}).`);
  return data;
}

async function saveServerSubscription(subscription, config) {
  const response = await fetch(`${PUSH_API_URL}/push/subscribe`, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
    body: JSON.stringify({ subscription: subscription.toJSON(), config }),
  });
  if (!response.ok) throw new Error(`Could not save background alerts (${response.status}).`);
}

async function syncServerSubscription(config) {
  const registration = await registrationPromise;
  const subscription = await registration?.pushManager?.getSubscription();
  if (subscription) await saveServerSubscription(subscription, config);
}

async function removeDisabledSubscription() {
  if (alertsEnabled) return;
  const registration = await registrationPromise;
  if (alertsEnabled) return;
  const subscription = await registration?.pushManager?.getSubscription();
  if (!subscription || alertsEnabled) return;
  const response = await fetch(`${PUSH_API_URL}/push/unsubscribe`, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
    body: JSON.stringify({ subscription: subscription.toJSON() }),
  });
  if (!response.ok) throw new Error(`Could not clean up disabled background alerts (${response.status}).`);
  await subscription.unsubscribe();
}

function isPageFocused() {
  return document.visibilityState === "visible" && document.hasFocus();
}

function alertKey(detail = {}) {
  const tag = String(detail.tag || "");
  const match = tag.match(/^aurelia-([A-Z0-9]+)-(1m|5m|15m|1h|4h)-(?:signal|trend-watch|fresh-ema-cross)-(\d+)$/);
  return match ? `aurelia-${match[1]}-${match[2]}-${match[3]}` : tag || `aurelia-${Date.now()}`;
}

function claimAlert(key, mark = true) {
  try {
    const now = Date.now();
    const records = JSON.parse(localStorage.getItem(DELIVERED_KEY) || "{}");
    for (const [id, time] of Object.entries(records)) {
      if (!Number.isFinite(Number(time)) || now - Number(time) > 5 * 60_000) delete records[id];
    }
    const seenAt = Number(records[key]);
    const seen = Number.isFinite(seenAt) && seenAt <= now && now - seenAt < 5 * 60_000;
    if (!seen && mark) records[key] = now;
    localStorage.setItem(DELIVERED_KEY, JSON.stringify(records));
    return seen;
  } catch { return false; }
}

function releaseAlert(key) {
  try {
    const records = JSON.parse(localStorage.getItem(DELIVERED_KEY) || "{}");
    delete records[key];
    localStorage.setItem(DELIVERED_KEY, JSON.stringify(records));
  } catch {}
}

function showSignalToast(detail) {
  if (!toastStack) return false;
  const type = String(detail.type || "SIGNAL").toUpperCase();
  const kind = /STOP|LOSS/.test(type) ? "risk" : /TAKE|PROFIT/.test(type) ? "result" : /ENTRY/.test(type) ? "entry" : "signal";
  const toast = document.createElement("article");
  toast.className = "signal-toast";
  toast.dataset.kind = kind;

  const mark = document.createElement("span");
  mark.className = "signal-toast-mark";
  mark.setAttribute("aria-hidden", "true");
  mark.textContent = kind === "risk" ? "!" : kind === "entry" ? "+" : kind === "result" ? "R" : "A";

  const content = document.createElement("div");
  content.className = "signal-toast-content";
  const eyebrow = document.createElement("span");
  eyebrow.className = "signal-toast-eyebrow";
  eyebrow.textContent = kind === "signal" ? "LIVE SIGNAL" : `${kind.toUpperCase()} · PAPER ONLY`;
  const title = document.createElement("strong");
  title.className = "signal-toast-title";
  title.textContent = detail.title || "Aurelia signal update";
  const body = document.createElement("span");
  body.className = "signal-toast-body";
  body.textContent = detail.body || "A market update is ready to review.";
  content.append(eyebrow, title, body);

  const close = document.createElement("button");
  close.className = "signal-toast-close";
  close.type = "button";
  close.setAttribute("aria-label", "Dismiss notification");
  close.textContent = "x";
  const timer = document.createElement("span");
  timer.className = "signal-toast-timer";
  timer.setAttribute("aria-hidden", "true");
  toast.append(mark, content, close, timer);
  toastStack.prepend(toast);

  const dismiss = () => {
    clearTimeout(timeout);
    toast.classList.add("is-leaving");
    setTimeout(() => toast.remove(), 240);
  };
  const timeout = setTimeout(dismiss, 8_000);
  close.addEventListener("click", dismiss);
  while (toastStack.children.length > 3) toastStack.lastElementChild.remove();
  return true;
}

async function deliverAlert(detail = {}) {
  if (!alertsEnabled || !("Notification" in window) || Notification.permission !== "granted") return false;
  const key = alertKey(detail);
  if (claimAlert(key)) return true;
  if (quietWhileWorking && isPageFocused()) {
    if (showSignalToast(detail)) return true;
    releaseAlert(key);
    return false;
  }

  try {
    const registration = await registrationPromise;
    const options = {
      body: detail.body || "A new closed-candle signal is available to review.",
      icon: "./icon-512.png",
      badge: "./icon-512.png",
      tag: key,
      renotify: false,
      timestamp: Date.now(),
      data: { url: location.href },
    };
    if (registration?.showNotification) await registration.showNotification(detail.title || "Aurelia signal update", options);
    else new Notification(detail.title || "Aurelia signal update", options);
    return true;
  } catch {
    releaseAlert(key);
    return false;
  }
}

const registrationPromise = "serviceWorker" in navigator
  ? navigator.serviceWorker.register("./sw.js").catch(() => null)
  : Promise.resolve(null);

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  installButton.textContent = "Install";
});

window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installButton.textContent = "App installed";
});

installButton?.addEventListener("click", async () => {
  if (!installPrompt) {
    installHelp?.showModal();
    return;
  }
  try {
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") installButton.textContent = "App installed";
  } catch { installHelp?.showModal(); }
  installPrompt = null;
});

settingsButton?.addEventListener("click", openSettings);
alertsButton?.addEventListener("click", () => {
  openSettings();
});

quietToggle?.addEventListener("change", () => {
  quietWhileWorking = quietToggle.checked;
  try { localStorage.setItem(QUIET_KEY, String(quietWhileWorking)); } catch {}
  renderAlerts();
});

notificationToggle?.addEventListener("click", async () => {
  notificationToggle.disabled = true;
  if (alertsEnabled) {
    try {
      const registration = await registrationPromise;
      const subscription = await registration?.pushManager?.getSubscription();
      if (subscription) {
        const response = await fetch(`${PUSH_API_URL}/push/unsubscribe`, {
          method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
          body: JSON.stringify({ subscription: subscription.toJSON() }),
        });
        if (!response.ok) throw new Error(`Could not turn off background alerts (${response.status}).`);
        await subscription.unsubscribe();
      }
      alertsEnabled = false;
      pushError = "";
      try { localStorage.setItem(ALERT_KEY, "false"); } catch {}
    } catch (error) { pushError = error.message; }
    notificationToggle.disabled = false;
    renderAlerts();
    return;
  }
  if (!("Notification" in window)) {
    notificationToggle.disabled = false;
    return renderAlerts();
  }
  let permission = Notification.permission;
  try {
    const pushConfig = await serverPushConfig();
    if (permission === "default") permission = await Notification.requestPermission();
    if (permission !== "granted") {
      document.getElementById("notification-help")?.setAttribute("open", "");
      return;
    }
    const registration = await registrationPromise;
    if (!registration?.pushManager) throw new Error("Background push is not supported here. Add Aurelia to your Home Screen and try again.");
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(pushConfig.publicKey),
    });
    if (!currentSignalConfig) throw new Error("Market analysis is still loading. Try again in a moment.");
    await saveServerSubscription(subscription, currentSignalConfig);
    alertsEnabled = true;
    pushError = "";
    try { localStorage.setItem(ALERT_KEY, "true"); } catch {}
    window.dispatchEvent(new CustomEvent("aurelia:alerts-enabled"));
  } catch (error) {
    pushError = error instanceof TypeError ? "Could not reach the background push service. Check your connection and try again." : error.message;
  } finally {
    notificationToggle.disabled = false;
    renderAlerts();
  }
});

window.addEventListener("aurelia:signal", event => {
  deliverAlert(event.detail || {});
});

navigator.serviceWorker?.addEventListener("message", event => {
  if (event.data?.type !== "aurelia:push-preview") return;
  const detail = event.data.payload || {};
  deliverAlert(detail).then(handled => event.ports?.[0]?.postMessage({ handled }));
});

signalModeSelect?.addEventListener("change", () => {
  try { localStorage.setItem("aurelia.signalMode.v1", signalModeSelect.value); } catch {}
  window.dispatchEvent(new CustomEvent("aurelia:signal-mode-change", { detail: { mode: signalModeSelect.value } }));
});

window.addEventListener("aurelia:push-config", event => {
  currentSignalConfig = event.detail || null;
  if (!currentSignalConfig) return;
  const signature = JSON.stringify(currentSignalConfig);
  if (signature === lastConfigSignature) return;
  lastConfigSignature = signature;
  if (alertsEnabled) syncServerSubscription(currentSignalConfig).catch(error => {
    pushError = error instanceof TypeError ? "Could not update your background alert settings." : error.message;
    renderAlerts();
  });
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) renderAlerts();
});

function showView(name, updateHistory = false, scroll = true) {
  const view = views.find(item => item.dataset.view === name) || views[0];
  if (!view) return;
  const drawer = view.querySelector("details.tool-drawer");
  if (drawer) drawer.open = true;
  for (const link of viewLinks) {
    const active = link.dataset.viewLink === view.dataset.view;
    link.classList.toggle("active", active && Boolean(link.closest(".rail-nav")));
    if (link.closest(".rail-nav")) {
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }
  if (updateHistory && location.hash !== `#${view.id}`) history.pushState({ view: view.dataset.view }, "", `#${view.id}`);
  if (scroll) (drawer?.querySelector("summary") || view).scrollIntoView({ behavior: "smooth", block: "start" });
}

for (const link of viewLinks) {
  link.addEventListener("click", event => {
    event.preventDefault();
    showView(link.dataset.viewLink, true);
    if (event.detail) link.blur();
  });
}

window.addEventListener("popstate", () => {
  const target = location.hash ? document.querySelector(location.hash) : null;
  showView(target?.closest(".app-view")?.dataset.view || "market", false, false);
});
const initialTarget = location.hash ? document.querySelector(location.hash) : null;
showView(initialTarget?.closest(".app-view")?.dataset.view || "market", false, Boolean(initialTarget));

function sourceText(id) {
  return document.getElementById(id)?.textContent?.trim() || "—";
}

function setPeek(name, value, unit, meta) {
  const valueNode = document.querySelector(`[data-peek-value="${name}"]`);
  const unitNode = document.querySelector(`[data-peek-unit="${name}"]`);
  const metaNode = document.querySelector(`[data-peek-meta="${name}"]`);
  if (valueNode) valueNode.textContent = value;
  if (unitNode) unitNode.textContent = unit;
  if (metaNode) metaNode.textContent = meta;
}

const motionTimers = new WeakMap();

function animateNode(node, className) {
  if (!node || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  clearTimeout(motionTimers.get(node));
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
  motionTimers.set(node, setTimeout(() => node.classList.remove(className), 650));
}

function updateQuickViews() {
  const instrument = sourceText("instrument-title").split(" · ")[0];
  const signal = sourceText("plan-bias");
  const direction = document.getElementById("plan-bias")?.dataset.side || "none";
  const feed = sourceText("market-feed-status");
  const quorum = sourceText("quorum-direction");
  const quorumSide = document.getElementById("quorum-result")?.dataset.side || "none";
  const openText = sourceText("journal-open-count");
  const openCount = openText.match(/^\d+/)?.[0] || "0";
  const winRate = sourceText("journal-rate");
  const closed = sourceText("journal-closed");
  const status = sourceText("learning-status");
  const interval = document.getElementById("market-interval")?.value || "5m";

  setPeek("market", sourceText("market-price"), instrument, `${signal} · ${feed}`);
  setPeek("journal", openCount, "open paper", `${closed} closed · ${winRate} saved win rate`);
  setPeek("strategy", status, "model", sourceText("learning-params"));
  setPeek("replay", sourceText("history-closed"), "closed", `${sourceText("history-win-rate")} win rate · ${sourceText("history-average-r")} average R`);
  setPeek("research", sourceText("test-return"), "holdout", `${sourceText("edge")} vs hold · ${sourceText("drawdown")} drawdown`);

  const marketSymbol = document.getElementById("manager-symbol");
  if (marketSymbol) marketSymbol.textContent = instrument;
  const managerFeed = document.getElementById("manager-feed");
  if (managerFeed) managerFeed.textContent = `${sourceText("market-price")} · ${feed}`;
  const managerSignal = document.getElementById("manager-signal");
  if (managerSignal) managerSignal.textContent = signal;
  const signalCard = document.getElementById("manager-signal-card");
  if (signalCard) signalCard.dataset.tone = ["long", "short"].includes(direction) ? direction === "long" ? "up" : "down" : "watch";
  const signalNote = document.getElementById("manager-signal-note");
  if (signalNote) signalNote.textContent = sourceText("plan-title");
  const managerQuorum = document.getElementById("manager-quorum");
  if (managerQuorum) managerQuorum.textContent = quorum;
  const quorumCard = document.getElementById("manager-quorum-card");
  if (quorumCard) quorumCard.dataset.tone = quorumSide === "long" ? "up" : quorumSide === "short" ? "down" : "watch";
  const quorumNote = document.getElementById("manager-quorum-note");
  if (quorumNote) quorumNote.textContent = sourceText("quorum-support");
  const managerOpen = document.getElementById("manager-paper-open");
  if (managerOpen) managerOpen.textContent = `${openCount} open`;
  const managerPaperNote = document.getElementById("manager-paper-note");
  if (managerPaperNote) managerPaperNote.textContent = `${sourceText("robot-open")} automatic · local only`;

  const summary = document.getElementById("drawer-strategy-summary");
  if (summary) summary.textContent = `${status} · ${sourceText("learning-params")}`;
  const journalSummary = document.getElementById("drawer-journal-summary");
  if (journalSummary) journalSummary.textContent = `${openText} · ${closed} closed · ${winRate} saved win rate`;
  const robotSummary = document.getElementById("drawer-robot-summary");
  if (robotSummary) robotSummary.textContent = `${sourceText("robot-open")} open · ${sourceText("robot-closed")} closed · ${sourceText("robot-rate")} win rate`;
  const replaySummary = document.getElementById("drawer-replay-summary");
  if (replaySummary) replaySummary.textContent = `${instrument} · ${interval} · ${sourceText("history-closed")} closed · ${sourceText("history-win-rate")} win rate`;
  const researchSummary = document.getElementById("drawer-research-summary");
  if (researchSummary) researchSummary.textContent = `${sourceText("test-return")} holdout · ${sourceText("edge")} vs buy-and-hold · ${sourceText("test-period-short")}`;
}

const quickViewSources = [
  "instrument-title", "market-price", "market-feed-status", "plan-bias", "plan-title", "quorum-direction", "quorum-support", "quorum-result",
  "journal-open-count", "journal-closed", "journal-rate", "robot-open", "robot-closed", "robot-rate", "learning-status", "learning-params",
  "history-closed", "history-win-rate", "history-average-r", "test-return", "edge", "drawdown", "test-period-short",
];
for (const id of quickViewSources) {
  const source = document.getElementById(id);
  if (!source) continue;
  let previous = source.textContent.trim();
  new MutationObserver(() => {
    const next = source.textContent.trim();
    if (next !== previous && next && next !== "—") {
      if (["market-price", "test-return", "history-closed", "history-win-rate", "journal-rate", "learning-status"].includes(id)) animateNode(source, "live-update");
      if (id === "plan-bias") animateNode(document.getElementById("manager-signal-card"), "signal-updating");
      if (["quorum-direction", "quorum-support"].includes(id)) animateNode(document.getElementById("manager-quorum-card"), "signal-updating");
      if (id === "journal-open-count") animateNode(document.getElementById("manager-paper-open"), "live-update");
    }
    previous = next;
    updateQuickViews();
  }).observe(source, { attributes: true, childList: true, characterData: true, subtree: true });
}
const chart = document.getElementById("market-chart");
if (chart) new MutationObserver(() => animateNode(chart, "chart-updating")).observe(chart, { childList: true });
for (const [id, pattern] of [["quorum-status", /UPDATING/], ["timeframe-scan-status", /SCANNING|UPDATING/]]) {
  const status = document.getElementById(id);
  if (!status) continue;
  const update = () => status.classList.toggle("is-working", pattern.test(status.textContent));
  new MutationObserver(update).observe(status, { childList: true, characterData: true, subtree: true });
  update();
}
const marketRefresh = document.getElementById("market-refresh");
if (marketRefresh) {
  const refreshLive = document.getElementById("refresh-live");
  const update = () => refreshLive?.classList.toggle("is-working", marketRefresh.disabled);
  new MutationObserver(update).observe(marketRefresh, { attributes: true, attributeFilter: ["disabled"] });
  update();
}
document.addEventListener("change", updateQuickViews);
updateQuickViews();

renderAlerts();
removeDisabledSubscription().catch(() => {
  pushError = "Could not clean up an old background subscription. Reconnect and turn alerts off in Settings.";
  renderAlerts();
});
