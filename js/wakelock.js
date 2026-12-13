// Keeps the screen on while the camera is active (Screen Wake Lock API).
// The browser releases the lock when the page is hidden; we re-acquire on return.

export function createWakeLock() {
  let sentinel = null;
  let pending = false;
  let wanted = false;

  async function acquire() {
    if (!wanted || sentinel || pending || document.hidden || !('wakeLock' in navigator)) return;
    pending = true;
    try {
      sentinel = await navigator.wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        sentinel = null;
      });
      if (!wanted) release();
    } catch {
      // Refused (e.g. battery saver). Not critical.
    } finally {
      pending = false;
    }
  }

  function release() {
    sentinel?.release().catch(() => {});
    sentinel = null;
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) acquire();
  });

  return {
    enable() {
      wanted = true;
      acquire();
    },
    disable() {
      wanted = false;
      release();
    },
  };
}
