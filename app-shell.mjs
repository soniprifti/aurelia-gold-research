import { storageKey } from "./gracex-storage.mjs";
const ALERT_KEY = storageKey("signalAlerts.v1");
const JOURNAL_TOKEN_KEY = storageKey("paperJournalToken.v1");
const JOURNAL_CURSOR_KEY = storageKey("paperJournalCursor.v1");
const PUSH_API_URL = "https://aurelia-push.soniprifti77.workers.dev";
const installButton = document.getElementById("install-app");
const alertsButton = document.getElementById("signal-alerts");
const settingsButton = document.getElementById("settings-open");
const settingsDialog = document.getElementById("notification-settings");
const notificationToggle = document.getElementById("notification-toggle");
const notificationState = document.getElementById("notification-state");
const notificationInstructions = document.getElementById("notification-instructions");
const signalModeSelect = document.getElementById("signal-mode");
const installHelp = document.getElementById("install-help");
const pages = new Map([...document.querySelectorAll(".app-page")].map(page => [page.dataset.page, page]));
const pageTitles = new Map([["home", "Home"], ["trade", "Trade"], ["analyzer", "Analyzer"], ["journal", "Journal"]]);
const pageAliases = new Map([["overview", "home"], ["chart", "trade"], ["market", "trade"], ["signals", "trade"], ["analysis", "trade"], ["paper", "journal"], ["market-desk", "trade"], ["paper-journal", "journal"], ["historical-replay", "analyzer"], ["tool-drawer", "analyzer"]]);
let installPrompt = null;
let alertsEnabled = false;
let pushError = "";
let currentSignalConfig = null;
let lastConfigSignature = "";
let pushStateBusy = false;
let backgroundAlertsDetached = false;
let pushSyncPromise = null;
let journalSyncPromise = Promise.resolve();
let journalSyncCursor = "";
let journalRevision = 0;

try { journalSyncCursor = localStorage.getItem(JOURNAL_CURSOR_KEY) || ""; } catch {}

try {
  alertsEnabled = localStorage.getItem(ALERT_KEY) === "true"
    && "Notification" in window && Notification.permission === "granted";
  signalModeSelect.value = localStorage.getItem(storageKey("signalMode.v1")) === "strict" ? "strict" : "trend";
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
    const exchangeOnly = currentSignalConfig && currentSignalConfig.marketDataSource !== "BiQuote";
    notificationState.textContent = !supported
      ? "This browser cannot show notifications. On iPhone, first add GRACEX to the Home Screen and open it from its icon."
      : permission === "denied" ? "Notifications are blocked by the browser. Use the steps below to allow this site, then return here."
        : pushError ? pushError
          : alertsEnabled && exchangeOnly ? "On-screen alerts work while GRACEX is open. Background alerts currently support BiQuote markets only."
            : alertsEnabled ? "Notifications are on. GRACEX checks your selected market every minute and can alert while this app is closed."
          : permission === "granted" ? "Your browser allows notifications, but GRACEX alerts are currently off."
            : "Notifications are available but not enabled. Turn them on below, then choose Allow in the browser prompt.";
  }
  if (notificationInstructions) {
    const agent = navigator.userAgent;
    notificationInstructions.textContent = /iPhone|iPad|iPod/i.test(agent)
      ? "iPhone: open this site in Safari, use Share → Add to Home Screen, then open GRACEX from its new icon and tap Turn on notifications. If previously blocked, check iPhone Settings → Notifications → GRACEX. iOS 16.4 or later is required."
      : /Android/i.test(agent)
        ? "Android Chrome: open the three-dot menu → Settings → Site settings → Notifications → soniprifti.github.io → Allow. Return here and tap Turn on notifications. If Chrome itself is blocked, enable notifications for Chrome in Android Settings → Apps."
        : "Desktop Chrome or Edge: select the site-controls icon beside the address, open Site settings, set Notifications to Allow, then return and tap Turn on notifications.";
  }
  document.getElementById("notification-help")?.toggleAttribute("open", permission === "denied");
}

function savedAlertsEnabled() {
  try { return localStorage.getItem(ALERT_KEY) === "true"; } catch { return false; }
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

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function getJournalToken() {
  try {
    const saved = localStorage.getItem(JOURNAL_TOKEN_KEY);
    if (/^[A-Za-z0-9_-]{43}$/.test(saved || "")) return saved;
  } catch {}
  const token = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  try {
    localStorage.setItem(JOURNAL_TOKEN_KEY, token);
    localStorage.removeItem(JOURNAL_CURSOR_KEY);
    journalSyncCursor = "";
  } catch {}
  return token;
}

async function serverPushConfig() {
  const response = await fetch(`${PUSH_API_URL}/push/config`, { cache: "no-store", credentials: "omit" });
  const data = await response.json();
  if (!response.ok || !data.publicKey) throw new Error(data.error || `Push service unavailable (${response.status}).`);
  return data;
}

async function saveServerSubscription(subscription, config) {
  const journalToken = await getJournalToken();
  const response = await fetch(`${PUSH_API_URL}/push/subscribe`, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
    body: JSON.stringify({ subscription: subscription.toJSON(), journalToken, config }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Could not save background alerts (${response.status}).`);
  return data;
}

async function loadServerPushState(subscription = null) {
  if (pushStateBusy) return;
  pushStateBusy = true;
  try {
    let revision;
    do {
      revision = journalRevision;
      await journalSyncPromise.catch(() => null);
    } while (revision !== journalRevision);
    const journalToken = await getJournalToken();
    const response = await fetch(`${PUSH_API_URL}/push/state`, {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
      body: JSON.stringify({
        journalToken,
        ...(subscription ? { subscription: subscription.toJSON() } : {}),
        ...(journalSyncCursor ? { since: journalSyncCursor } : {}),
      }),
    });
    if (!response.ok) return;
    const state = await response.json();
    if (revision !== journalRevision) return;
    if (typeof state.journalCursor === "string" && state.journalCursor > journalSyncCursor) {
      journalSyncCursor = state.journalCursor;
      try { localStorage.setItem(JOURNAL_CURSOR_KEY, journalSyncCursor); } catch {}
    }
    window.dispatchEvent(new CustomEvent("gracex:push-state", { detail: state }));
  } catch {} finally { pushStateBusy = false; }
}

async function writeServerJournal({ trades = [], clear = false } = {}) {
  const journalToken = await getJournalToken();
  const write = async payload => {
    const response = await fetch(`${PUSH_API_URL}/push/journal`, {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
      body: JSON.stringify({ journalToken, ...payload }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Could not save paper journal (${response.status}).`);
    return data;
  };
  if (clear) {
    const result = await write({ clear: true });
    journalSyncCursor = "";
    try { localStorage.removeItem(JOURNAL_CURSOR_KEY); } catch {}
    return result;
  }
  let saved = 0;
  for (let index = 0; index < trades.length; index += 100) {
    const result = await write({ trades: trades.slice(index, index + 100) });
    saved += Number(result.saved) || 0;
  }
  return { synced: true, saved };
}

function queueServerJournal(detail = {}) {
  journalRevision++;
  journalSyncPromise = journalSyncPromise.catch(() => null).then(() => writeServerJournal(detail));
  return journalSyncPromise.then(result => {
    if (result?.error) throw new Error(result.error);
    if (pushError.startsWith("Paper journal backup failed")) {
      pushError = "";
      renderAlerts();
    }
    return result;
  }).catch(error => {
    pushError = `Paper journal backup failed; this browser copy is still saved. ${error.message}`;
    renderAlerts();
    return { error: pushError };
  });
}

window.gracexSyncJournal = trades => queueServerJournal({ trades: Array.isArray(trades) ? trades : [] });
window.gracexLoadJournal = async () => {
  const registration = await registrationPromise;
  const subscription = alertsEnabled ? await registration?.pushManager?.getSubscription() : null;
  return loadServerPushState(subscription);
};
window.addEventListener("gracex:journal-save", event => {
  void queueServerJournal(event.detail || {});
});

async function syncServerSubscription(config) {
  const registration = await registrationPromise;
  const subscription = await registration?.pushManager?.getSubscription();
  if (subscription) {
    const result = await saveServerSubscription(subscription, config);
    await loadServerPushState(subscription);
    return result;
  }
}

async function updateServerPushConfig(config) {
  if (!config || !alertsEnabled) return null;
  if (config.marketDataSource !== "BiQuote") return null;
  const signature = JSON.stringify({ ...config, currentSide: undefined, lastBarTime: undefined });
  if (signature === lastConfigSignature) return pushSyncPromise;
  lastConfigSignature = signature;
  pushSyncPromise = syncServerSubscription(config).catch(error => {
    pushError = error instanceof TypeError ? "Could not update your background alert settings." : error.message;
    renderAlerts();
    lastConfigSignature = "";
    return { error: pushError };
  });
  return pushSyncPromise;
}

window.gracexSyncPushConfig = async config => {
  currentSignalConfig = config || currentSignalConfig;
  return updateServerPushConfig(currentSignalConfig);
};

async function removeServerSubscription() {
  const registration = await registrationPromise;
  const subscription = await registration?.pushManager?.getSubscription();
  if (!subscription) return;
  const journalToken = await getJournalToken();
  const response = await fetch(`${PUSH_API_URL}/push/unsubscribe`, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
    body: JSON.stringify({ subscription: subscription.toJSON(), journalToken }),
  });
  if (!response.ok) throw new Error(`Could not stop background alerts (${response.status}).`);
}

const registrationPromise = "serviceWorker" in navigator
  ? navigator.serviceWorker.register("./sw.js").catch(() => null)
  : Promise.resolve(null);

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  installButton.textContent = "Install app";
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
alertsButton?.addEventListener("click", openSettings);

notificationToggle?.addEventListener("click", async () => {
  notificationToggle.disabled = true;
  const permissionRevoked = "Notification" in window && Notification.permission !== "granted";
  if (alertsEnabled || permissionRevoked && savedAlertsEnabled()) {
    try {
      const registration = await registrationPromise;
      const subscription = await registration?.pushManager?.getSubscription();
      if (subscription) {
        if (!backgroundAlertsDetached) await removeServerSubscription();
        await subscription.unsubscribe();
      }
      alertsEnabled = false;
      backgroundAlertsDetached = false;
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
    if (currentSignalConfig && currentSignalConfig.marketDataSource !== "BiQuote") {
      throw new Error("Background alerts currently support BiQuote markets only. Choose a BiQuote market to enable them.");
    }
    const pushConfig = await serverPushConfig();
    if (permission === "default") permission = await Notification.requestPermission();
    if (permission !== "granted") {
      document.getElementById("notification-help")?.setAttribute("open", "");
      return;
    }
    const registration = await registrationPromise;
    if (!registration?.pushManager) throw new Error("Background push is not supported here. Add GRACEX to your Home Screen and try again.");
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(pushConfig.publicKey),
    });
    if (!currentSignalConfig) throw new Error("Market analysis is still loading. Try again in a moment.");
    await saveServerSubscription(subscription, currentSignalConfig);
    await loadServerPushState(subscription);
    alertsEnabled = true;
    pushError = "";
    try { localStorage.setItem(ALERT_KEY, "true"); } catch {}
    window.dispatchEvent(new CustomEvent("gracex:alerts-enabled"));
  } catch (error) {
    pushError = error instanceof TypeError ? "Could not reach the background push service. Check your connection and try again." : error.message;
  } finally {
    notificationToggle.disabled = false;
    renderAlerts();
  }
});

async function showSignalNotification(detail = {}) {
  if (!alertsEnabled || !("Notification" in window) || Notification.permission !== "granted"
    || !["SIGNAL", "ENTRY", "TAKE_PROFIT", "STOP_LOSS", "KILL_SWITCH"].includes(detail.type)) return false;
  const registration = await registrationPromise;
  try {
    const title = detail.title || `GRACEX ${detail.type.toLowerCase().replaceAll("_", " ")}`;
    const options = {
      body: detail.body || "A new closed-candle signal is available to review.",
      icon: "./icon-512.png",
      badge: "./icon-512.png",
      tag: detail.tag || `aurelia-${Date.now()}`,
      renotify: false,
      timestamp: Date.now(),
      data: { url: location.href },
    };
    if (registration?.showNotification) await registration.showNotification(title, options);
    else new Notification(title, options);
    return true;
  } catch { return false; }
}

window.addEventListener("gracex:signal", event => {
  void showSignalNotification(event.detail || {});
});

navigator.serviceWorker?.addEventListener("message", event => {
  if (!["GRACEX_PUSH", "AURELIA_PUSH"].includes(event.data?.type)) return;
  void showSignalNotification(event.data.payload || {}).then(handled => {
    event.ports?.[0]?.postMessage({ handled });
  });
});

signalModeSelect?.addEventListener("change", () => {
  try { localStorage.setItem(storageKey("signalMode.v1"), signalModeSelect.value); } catch {}
  window.dispatchEvent(new CustomEvent("gracex:signal-mode-change", { detail: { mode: signalModeSelect.value } }));
});

window.addEventListener("gracex:push-config", event => {
  currentSignalConfig = event.detail || null;
  if (!currentSignalConfig) return;
  const signature = JSON.stringify({ ...currentSignalConfig, currentSide: undefined, lastBarTime: undefined });
  if (signature === lastConfigSignature) return;
  if (currentSignalConfig.marketDataSource !== "BiQuote") {
    lastConfigSignature = signature;
    if (!alertsEnabled) return;
    removeServerSubscription().then(() => {
      backgroundAlertsDetached = true;
      pushError = "On-screen alerts remain active. Background alerts support BiQuote markets only.";
      renderAlerts();
    }).catch(error => {
      pushError = error.message;
      renderAlerts();
    });
    return;
  }
  backgroundAlertsDetached = false;
  if (alertsEnabled) updateServerPushConfig(currentSignalConfig).then(() => {
    pushError = "";
    renderAlerts();
  }).catch(error => {
    pushError = error instanceof TypeError ? "Could not update your background alert settings." : error.message;
    renderAlerts();
  });
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    renderAlerts();
    syncBackgroundState();
  }
});

async function syncBackgroundState() {
  const registration = await registrationPromise;
  const subscription = alertsEnabled ? await registration?.pushManager?.getSubscription() : null;
  await loadServerPushState(subscription);
}

setInterval(() => {
  if (!document.hidden) syncBackgroundState();
}, 60_000);

function activatePage(value, { updateHistory = false, scroll = true } = {}) {
  const requested = String(value || "home").replace(/^#/, "").toLowerCase();
  const pageName = pageAliases.get(requested) || requested;
  if (!pages.has(pageName)) return false;
  for (const [name, page] of pages) {
    const active = name === pageName;
    page.hidden = !active;
    page.classList.toggle("is-active", active);
  }
  document.querySelectorAll(".rail-nav a[data-page]").forEach(link => {
    const active = link.dataset.page === pageName;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.title = `GRACEX | ${pageTitles.get(pageName)}`;
  if (updateHistory && location.hash !== `#${pageName}`) history.pushState(null, "", `#${pageName}`);
  if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
  window.dispatchEvent(new CustomEvent("gracex:page-change", { detail: { page: pageName } }));
  if (pageName === "trade") requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  return true;
}

document.addEventListener("click", event => {
  const link = event.target.closest?.("a[data-page]");
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  activatePage(link.dataset.page, { updateHistory: true });
});
window.addEventListener("gracex:navigate", event => activatePage(event.detail?.page, { updateHistory: true }));
window.addEventListener("popstate", () => activatePage(location.hash, { scroll: true }));
activatePage(location.hash || "home", { scroll: false });

renderAlerts();
window.dispatchEvent(new Event("gracex:journal-client-ready"));
void syncBackgroundState();
