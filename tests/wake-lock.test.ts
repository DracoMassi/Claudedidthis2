import { describe, expect, it, vi } from 'vitest';
import { attachJobWakeLock, createWakeLockController, type WakeLockSentinelLike } from '../src/lib/wakeLock';

function makeSentinel() {
  let released = false;
  const listeners = new Set<() => void>();
  const sentinel: WakeLockSentinelLike = {
    get released() { return released; },
    release: vi.fn(async () => {
      released = true;
      for (const l of [...listeners]) l();
    }),
    addEventListener: (type, cb) => { if (type === 'release') listeners.add(cb); },
    removeEventListener: (type, cb) => { if (type === 'release') listeners.delete(cb); },
  };
  const triggerOsRelease = () => {
    released = true;
    for (const l of [...listeners]) l();
  };
  return { sentinel, triggerOsRelease };
}

describe('Screen Wake Lock controller', () => {
  it('acquires when wanted, releases when no longer wanted, and avoids duplicate requests', async () => {
    const first = makeSentinel();
    const requestWakeLock = vi.fn(async () => first.sentinel);
    const ctrl = createWakeLockController({ requestWakeLock, isVisible: () => true });

    await ctrl.setWanted(true);
    await ctrl.setWanted(true);
    expect(requestWakeLock).toHaveBeenCalledTimes(1);
    expect(ctrl.isHeld()).toBe(true);

    await ctrl.setWanted(false);
    expect(first.sentinel.release).toHaveBeenCalledTimes(1);
    expect(ctrl.isHeld()).toBe(false);
  });

  it('re-acquires on visibility change after OS revokes the sentinel', async () => {
    const s1 = makeSentinel();
    const s2 = makeSentinel();
    let count = 0;
    let visible = true;
    let visCb: (() => void) | null = null;
    const requestWakeLock = vi.fn(async () => (++count === 1 ? s1.sentinel : s2.sentinel));
    const ctrl = createWakeLockController({
      requestWakeLock,
      isVisible: () => visible,
      onVisibilityChange: (cb) => {
        visCb = cb;
        return () => { visCb = null; };
      },
    });

    await ctrl.setWanted(true);
    expect(ctrl.isHeld()).toBe(true);

    // L'OS coupe le verrou quand l'utilisateur change d'app
    visible = false;
    s1.triggerOsRelease();
    expect(ctrl.isHeld()).toBe(false);

    // Retour sur l'app : réacquisition automatique
    visible = true;
    visCb?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(requestWakeLock).toHaveBeenCalledTimes(2);
    expect(ctrl.isHeld()).toBe(true);
    ctrl.dispose();
  });

  it('fails silently when Wake Lock API is unsupported or rejected', async () => {
    const ctrlNoApi = createWakeLockController({});
    await expect(ctrlNoApi.setWanted(true)).resolves.toBeUndefined();
    expect(ctrlNoApi.isHeld()).toBe(false);

    const ctrlRejected = createWakeLockController({
      requestWakeLock: async () => { throw new Error('Low power mode'); },
      isVisible: () => true,
    });
    await expect(ctrlRejected.setWanted(true)).resolves.toBeUndefined();
    expect(ctrlRejected.isHeld()).toBe(false);
  });

  it('syncs automatically with job store subscriptions', async () => {
    let active = false;
    let listener: (() => void) | null = null;
    const s = makeSentinel();
    const requestWakeLock = vi.fn(async () => s.sentinel);

    const detach = attachJobWakeLock(
      (cb) => {
        listener = cb;
        return () => { listener = null; };
      },
      () => active,
      { requestWakeLock, isVisible: () => true },
    );

    expect(requestWakeLock).toHaveBeenCalledTimes(0);

    active = true;
    listener?.();
    await Promise.resolve();
    expect(requestWakeLock).toHaveBeenCalledTimes(1);

    active = false;
    listener?.();
    await Promise.resolve();
    expect(s.sentinel.release).toHaveBeenCalledTimes(1);

    detach();
  });
});
