import { journalStats } from '../gemini/journal';
import { resolveModelsForTask } from '../gemini/router';
import { getSettings } from '../storage/settings';

export type ImportEstimate = {
  pendingLots: number;
  estimatedCalls: number;
  minSeconds: number;
  maxSeconds: number;
  primaryOcrModel: string;
  liteModelActive: boolean;
  exceedsDailyQuota: boolean;
  remainingDayQuota?: number;
};

function isLiteModel(model: string): boolean {
  return /lite|flash-lite/i.test(model);
}

/** Formate une durée en secondes de manière lisible en français (ex. `35 s`, `2 min 10`). */
export function formatDurationCompact(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${m} min` : `${m} min ${String(rem).padStart(2, '0')}`;
}

/**
 * Estime la durée, le nombre d'appels Gemini et la compatibilité avec le quota jour
 * avant de lancer ou reprendre un import par lots.
 */
export function estimateCoursImport(o: {
  pendingLots: number;
  autoAudit?: boolean;
  avgMsPerLot?: number;
  remainingDayQuota?: number;
  ocrModel?: string;
}): ImportEstimate {
  const pendingLots = Math.max(0, Math.floor(o.pendingLots));
  const auditCalls = o.autoAudit && pendingLots > 0 ? 1 : 0;
  const estimatedCalls = pendingLots + auditCalls;

  let ocrModel = o.ocrModel ?? '';
  if (!ocrModel) {
    try {
      ocrModel = resolveModelsForTask('ocr_scan', getSettings()).primary;
    } catch {
      ocrModel = 'gemini-3.5-flash-lite';
    }
  }

  const lite = isLiteModel(ocrModel);
  let measuredSec = 0;
  if (typeof o.avgMsPerLot === 'number' && Number.isFinite(o.avgMsPerLot) && o.avgMsPerLot > 0) {
    measuredSec = Math.min(60, Math.max(4, o.avgMsPerLot / 1000));
  } else {
    try {
      const stats = journalStats();
      if (stats.ok >= 2 && stats.avgMs > 0) {
        measuredSec = Math.min(60, Math.max(4, stats.avgMs / 1000));
      }
    } catch {
      /* journal indisponible */
    }
  }

  const baseMin = measuredSec > 0 ? measuredSec * 0.8 : lite ? 9 : 16;
  const baseMax = measuredSec > 0 ? measuredSec * 1.45 : lite ? 20 : 34;
  const auditMin = auditCalls ? 8 : 0;
  const auditMax = auditCalls ? 22 : 0;

  const minSeconds = pendingLots > 0 ? Math.max(1, Math.round(pendingLots * baseMin + auditMin)) : 0;
  const maxSeconds = pendingLots > 0 ? Math.max(minSeconds, Math.round(pendingLots * baseMax + auditMax)) : 0;

  const exceedsDailyQuota =
    typeof o.remainingDayQuota === 'number' && Number.isFinite(o.remainingDayQuota) && estimatedCalls > o.remainingDayQuota;

  return {
    pendingLots,
    estimatedCalls,
    minSeconds,
    maxSeconds,
    primaryOcrModel: ocrModel,
    liteModelActive: lite,
    exceedsDailyQuota,
    ...(typeof o.remainingDayQuota === 'number' ? { remainingDayQuota: o.remainingDayQuota } : {}),
  };
}

/** Formate l'estimation en une ligne concise prête pour l'UI d'import. */
export function formatImportEstimate(est: ImportEstimate): string {
  if (est.pendingLots === 0) return 'Tous les lots sont déjà traités';
  const calls = `${est.estimatedCalls} appel${est.estimatedCalls > 1 ? 's' : ''}`;
  const range = `${formatDurationCompact(est.minSeconds)}–${formatDurationCompact(est.maxSeconds)}`;
  const modelTag = est.liteModelActive ? `${est.primaryOcrModel} (rapide)` : est.primaryOcrModel;
  const parts = [`Estimation : ~${calls}`, range, modelTag];
  if (est.exceedsDailyQuota && typeof est.remainingDayQuota === 'number') {
    parts.push(`quota jour juste (${est.remainingDayQuota} restant${est.remainingDayQuota > 1 ? 's' : ''})`);
  }
  return parts.join(' · ');
}
