const ALERT_KEY = "aurelia.signalAlerts.v1";
const installButton = document.getElementById("install-app");
const alertsButton = document.getElementById("signal-alerts");
const installHelp = document.getElementById("install-help");
const drawer = document.getElementById("tool-drawer");
let installPrompt = null;
let alertsEnabled = false;

try { alertsEnabled = localStorage.getItem(ALERT_KEY) === "true"; } catch {}

function renderAlerts() {
  if (!alertsButton) return;
  alertsButton.setAttribute("aria-pressed", String(alertsEnabled));
  alertsButton.textContent = alertsEnabled ? "Signal alerts on" : "Enable signal alerts";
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
  await installPrompt.prompt();
  const choice = await installPrompt.userChoice;
  if (choice.outcome === "accepted") installButton.textContent = "App installed";
  installPrompt = null;
});

alertsButton?.addEventListener("click", async () => {
  if (alertsEnabled) {
    alertsEnabled = false;
  } else if (!("Notification" in window)) {
    alertsButton.textContent = "Alerts not supported";
    return;
  } else {
    let permission = Notification.permission;
    if (permission === "default") {
      try { permission = await Notification.requestPermission(); } catch { permission = "denied"; }
    }
    if (permission !== "granted") {
      alertsButton.textContent = permission === "denied" ? "Allow alerts in settings" : "Alerts not enabled";
      return;
    }
    alertsEnabled = true;
  }
  try { localStorage.setItem(ALERT_KEY, String(alertsEnabled)); } catch {}
  renderAlerts();
});

window.addEventListener("aurelia:signal", async event => {
  if (!alertsEnabled || !("Notification" in window) || Notification.permission !== "granted") return;
  const detail = event.detail || {};
  const registration = await registrationPromise;
  if (!registration) return;
  try {
    await registration.showNotification(detail.title || "Aurelia signal update", {
      body: detail.body || "A new closed-candle signal is available to review.",
      icon: "./icon-512.png",
      badge: "./icon-512.png",
      tag: detail.tag || `aurelia-${Date.now()}`,
      renotify: false,
      timestamp: Date.now(),
      data: { url: location.href },
    });
  } catch {}
});

drawer?.addEventListener("toggle", () => {
  if (drawer.open) drawer.scrollIntoView({ behavior: "smooth", block: "start" });
});
document.querySelectorAll('a[href="#tool-drawer"]').forEach(link => link.addEventListener("click", () => {
  if (drawer) drawer.open = true;
}));

renderAlerts();
