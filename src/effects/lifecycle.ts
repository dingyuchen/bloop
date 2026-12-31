import type { Flight } from '../capture/contracts';

export function callbacks({ onArrive, onLand }: Pick<Flight, 'onArrive' | 'onLand'>) {
  let arrived = false;
  let landed = false;
  function arrive() {
    if (arrived) return;
    arrived = true;
    onArrive?.();
  }
  function land() {
    if (landed) return;
    landed = true;
    try {
      arrive();
    } finally {
      onLand();
    }
  }
  return { arrive, land };
}

// Retirement requires both the overlay commit and the Skia child cleanup.
export function lifetime(afterFrames: (fn: () => void) => void, dispose: () => void) {
  let mounted = false, retired = false, scheduled = false;
  function check() {
    if (mounted || !retired || scheduled) return;
    scheduled = true;
    afterFrames(() => {
      if (!mounted) dispose();
      else scheduled = false;
    });
  }
  return {
    mount() {
      mounted = true;
      return () => { mounted = false; check(); };
    },
    retire() { retired = true; check(); },
  };
}
