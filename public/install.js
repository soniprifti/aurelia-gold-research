/* GRACEX web installation; no credentials, orders or notification enrollment. */
(() => {
  'use strict';
  let promptEvent = null, busy = false, installed = false;
  const node = id => document.getElementById(id);
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  function render() {
    const b = node('gx-install-web'); if (!b) return;
    b.disabled = busy || installed || standalone();
    b.textContent = installed || standalone() ? 'GRACEX installed' : busy ? 'Opening installation…' : 'Install GRACEX';
  }
  function instructions() {
    const d = node('gx-install-instructions'); if (!d) return;
    if (!d.open) d.showModal();
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptEvent = e; render(); });
  window.addEventListener('appinstalled', () => { installed = true; promptEvent = null; render(); });
  document.addEventListener('DOMContentLoaded', () => {
    const b = node('gx-install-web'); if (!b) return;
    b.addEventListener('click', async () => {
      if (busy || installed || standalone()) return;
      const p = promptEvent;
      if (!p) { instructions(); return; }
      promptEvent = null; busy = true; render();
      try { await p.prompt(); const choice = await p.userChoice; if (choice?.outcome === 'accepted') installed = true; }
      catch { instructions(); }
      finally { busy = false; render(); }
    });
    render();
    if (window.isSecureContext && 'serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('./gracex-sw.js', {scope:'./',updateViaCache:'none'}).catch(() => {});
    }
  });
})();
