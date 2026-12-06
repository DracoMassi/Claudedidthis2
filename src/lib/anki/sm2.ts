import type { Db } from '../storage/db';

export const ANKI_KV_KEY = 'sequentia.anki';

export type AnkiRating = 1 | 2 | 3 | 4;

export type CardSchedule = {
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  dueAt: number;
  lastReviewedAt?: number;
};

export type AnkiStoreMap = Record<string, CardSchedule>;

const DAY_MS = 24 * 60 * 60 * 1000;
const RELEARN_MS = 10 * 60 * 1000;

export function defaultSchedule(now = Date.now()): CardSchedule {
  return {
    ease: 2.5,
    intervalDays: 0,
    reps: 0,
    lapses: 0,
    dueAt: now,
  };
}

/** Algorithme SM-2 adapté : 1 = À revoir, 2 = Difficile, 3 = Bien, 4 = Facile. */
export function scheduleCard(prev: CardSchedule | undefined, rating: AnkiRating, now = Date.now()): CardSchedule {
  const cur = prev ?? defaultSchedule(now);
  if (rating === 1) {
    return {
      ease: Math.max(1.3, Number((cur.ease - 0.2).toFixed(2))),
      intervalDays: 0,
      reps: 0,
      lapses: cur.lapses + 1,
      dueAt: now + RELEARN_MS,
      lastReviewedAt: now,
    };
  }

  let intervalDays: number;
  if (rating === 2) {
    intervalDays = cur.reps === 0 ? 1 : Math.max(1, Math.round(cur.intervalDays * 1.2));
  } else if (rating === 3) {
    intervalDays = cur.reps === 0 ? 1 : cur.reps === 1 ? 6 : Math.max(1, Math.round(cur.intervalDays * cur.ease));
  } else {
    intervalDays = cur.reps === 0 ? 4 : cur.reps === 1 ? 8 : Math.max(2, Math.round(cur.intervalDays * cur.ease * 1.3));
  }

  const easeDelta = rating === 2 ? -0.15 : rating === 4 ? 0.15 : 0;
  const ease = Math.min(3.2, Math.max(1.3, Number((cur.ease + easeDelta).toFixed(2))));

  return {
    ease,
    intervalDays,
    reps: cur.reps + 1,
    lapses: cur.lapses,
    dueAt: now + intervalDays * DAY_MS,
    lastReviewedAt: now,
  };
}

export function formatNextInterval(prev: CardSchedule | undefined, rating: AnkiRating, now = Date.now()): string {
  const next = scheduleCard(prev, rating, now);
  if (next.intervalDays === 0) return '< 10 min';
  if (next.intervalDays === 1) return '1 jour';
  if (next.intervalDays < 14) return `${next.intervalDays} jours`;
  if (next.intervalDays < 45) return `${Math.round(next.intervalDays / 7)} sem.`;
  return `${Math.round(next.intervalDays / 30)} mois`;
}

export async function loadAnkiStore(db: Db): Promise<AnkiStoreMap> {
  const raw = await db.get(ANKI_KV_KEY);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as AnkiStoreMap;
}

export async function saveAnkiStore(db: Db, map: AnkiStoreMap): Promise<void> {
  await db.put(ANKI_KV_KEY, map);
}
