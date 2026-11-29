const interval = 5_000;

export function pollETAs(update, visibility = document, clock = globalThis) {
  let timer, active, stopped = false;

  async function refresh() {
    if (stopped || active || visibility.hidden) return;
    active = new AbortController();
    try {
      await update(active.signal);
    } finally {
      active = undefined;
    }
  }

  function pause() {
    clock.clearInterval(timer);
    active?.abort();
  }

  function visibilityChanged() {
    if (visibility.hidden) {
      pause();
    } else {
      clock.clearInterval(timer);
      timer = clock.setInterval(refresh, interval);
      refresh();
    }
  }

  visibility.addEventListener("visibilitychange", visibilityChanged);
  visibilityChanged();
  return {
    refresh,
    stop() {
      stopped = true;
      pause();
      visibility.removeEventListener("visibilitychange", visibilityChanged);
    }
  };
}
