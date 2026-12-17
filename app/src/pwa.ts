import { registerSW } from 'virtual:pwa-register';

// Real PWA updates (KMMX-PWA-PLAN.md › Install and update the PWA). Separate from the demo
// "Offer an update" notice, which only shows the mockup's refresh button.
//
// The generated worker precaches the build, skips waiting and claims open windows. A new worker is
// looked for on launch and whenever the app becomes visible or focused again; once it activates,
// every open window reloads by itself, once, without a prompt. The reloaded page is controlled by
// the worker that is now active, so it sees no further activation and cannot loop.

export function startPwa(): void {
  let registration: ServiceWorkerRegistration | undefined;
  let reloading = false;

  const check = () => {
    if (!registration || registration.installing || !navigator.onLine) return;
    registration.update().catch(() => { /* offline or server gone: try again next time */ });
  };

  registerSW({
    onRegisteredSW(_url, r) {
      registration = r;
      check();
      // The previous controller's worker (same /sw.js) is replaced by this one; drop the caches it left behind.
      caches.keys()
        .then((names) => Promise.all(names.filter((n) => /^kmmx-(control|runtime)-/.test(n)).map((n) => caches.delete(n))))
        .catch(() => { /* storage unavailable: nothing to clean */ });
    },
    onNeedReload() {
      if (reloading) return;
      reloading = true;
      location.reload();
    },
  });

  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  window.addEventListener('focus', check);
}
