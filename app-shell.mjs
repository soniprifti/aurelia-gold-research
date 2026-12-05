const ALERT_KEY = "aurelia.signalAlerts.v1";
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
const viewLinks = [...document.querySelectorAll("[data-view-link]")];
const views = [...document.querySelectorAll(".app-view[data-view]")];
let installPrompt = null;
let alertsEnabled = false;
let pushError = "";
let currentSignalConfig = null;
let lastConfigSignature = "";

try {
  alertsEnabled = localStorage.getItem(ALERT_KEY) === "true"
    && "Notification" in window && Notification.permission === "granted";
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
          : alertsEnabled ? "Notifications are on. Aurelia checks your selected market every minute and can alert while this app is closed."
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
alertsButton?.addEventListener("click", () => {
  if (alertsEnabled) {
    alertsEnabled = false;
    try { localStorage.setItem(ALERT_KEY, "false"); } catch {}
    renderAlerts();
  } else openSettings();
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

window.addEventListener("aurelia:signal", async event => {
  if (!alertsEnabled || !("Notification" in window) || Notification.permission !== "granted") return;
  const detail = event.detail || {};
  const registration = await registrationPromise;
  try {
    const title = detail.title || "Aurelia signal update";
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
  } catch {}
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

function showView(name, updateHistory = false) {
  const view = views.find(item => item.dataset.view === name) || views[0];
  if (!view) return;
  for (const item of views) {
    const active = item === view;
    item.hidden = !active;
    item.setAttribute("aria-hidden", String(!active));
  }
  for (const link of viewLinks) {
    const active = link.dataset.viewLink === view.dataset.view;
    link.classList.toggle("active", active && Boolean(link.closest(".rail-nav")));
    if (link.closest(".rail-nav")) {
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }
  if (updateHistory && location.hash !== `#${view.id}`) history.pushState({ view: view.dataset.view }, "", `#${view.id}`);
  if (updateHistory) window.scrollTo({ top: 0, behavior: "smooth" });
}

for (const link of viewLinks) {
  link.addEventListener("click", event => {
    event.preventDefault();
    showView(link.dataset.viewLink, true);
  });
}

window.addEventListener("aurelia:navigate", event => showView(event.detail?.view, true));
window.addEventListener("popstate", () => {
  const target = location.hash ? document.querySelector(location.hash) : null;
  showView(target?.closest(".app-view")?.dataset.view || "market");
});
const initialTarget = location.hash ? document.querySelector(location.hash) : null;
showView(initialTarget?.closest(".app-view")?.dataset.view || "market");

renderAlerts();
