// Service worker registration and the "new version available" flow.

/**
 * @param {{ onUpdate: (apply: () => void) => void }} p
 *   onUpdate is called when a new version is waiting; call apply() to
 *   activate it and reload.
 */
export function registerServiceWorker({ onUpdate }) {
  if (!('serviceWorker' in navigator)) return;

  let updateRequested = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only reload when the user asked for it, not when the first SW takes control.
    if (!updateRequested) return;
    updateRequested = false;
    location.reload();
  });

  const promptUpdate = (worker) =>
    onUpdate(() => {
      updateRequested = true;
      worker.postMessage({ type: 'SKIP_WAITING' });
    });

  const register = async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);

      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(worker);
        });
      });

      // Check for a new deploy whenever the app comes back to the foreground.
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) reg.update().catch(() => {});
      });
    } catch (err) {
      console.warn('Service worker registration failed:', err);
    }
  };

  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
