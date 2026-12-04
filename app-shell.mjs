const ALERT_KEY = "aurelia.signalAlerts.v1";
const installButton = document.getElementById("install-app");
const alertsButton = document.getElementById("signal-alerts");
const settingsButton = document.getElementById("settings-open");
const settingsDialog = document.getElementById("notification-settings");
const notificationToggle = document.getElementById("notification-toggle");
const notificationState = document.getElementById("notification-state");
const notificationInstructions = document.getElementById("notification-instructions");
const signalModeSelect = document.getElementById("signal-mode");
const installHelp = document.getElementById("install-help");
const drawer = document.getElementById("tool-drawer");
let installPrompt = null;
let alertsEnabled = false;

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
        : alertsEnabled ? "Notifications are on. New trend-watch changes or strict EMA crosses will alert while this page is open."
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
  if (alertsEnabled) {
    alertsEnabled = false;
    try { localStorage.setItem(ALERT_KEY, "false"); } catch {}
    renderAlerts();
    return;
  }
  if (!("Notification" in window)) return renderAlerts();
  let permission = Notification.permission;
  if (permission === "default") {
    try { permission = await Notification.requestPermission(); } catch { permission = "denied"; }
  }
  if (permission !== "granted") {
    renderAlerts();
    document.getElementById("notification-help")?.setAttribute("open", "");
    return;
  }
  alertsEnabled = true;
  try { localStorage.setItem(ALERT_KEY, "true"); } catch {}
  renderAlerts();
  window.dispatchEvent(new CustomEvent("aurelia:alerts-enabled"));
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

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) renderAlerts();
});

drawer?.addEventListener("toggle", () => {
  if (drawer.open) drawer.scrollIntoView({ behavior: "smooth", block: "start" });
});
document.querySelectorAll('a[href="#tool-drawer"]').forEach(link => link.addEventListener("click", () => {
  if (drawer) drawer.open = true;
}));

renderAlerts();
