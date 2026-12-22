import { buildBody } from '../lib/gemini/client';
import { RequestBudget } from '../lib/gemini/budget';
import { robustPost } from '../lib/gemini/robust';
import { resolveModelsForTask, type GeminiTaskId } from '../lib/gemini/router';
import { extractStreamLines } from '../lib/gemini/streamPreview';
import type { RetryEvent } from '../lib/gemini/retry';
import type { GenerateDeps, OverflowDetail } from '../lib/generate/loop';
import { checkOverflow, measureOverflowDetails, renderFiche } from '../lib/render/renderFiche';
import { styleFromSettings } from '../lib/render/style';
import { lintLatex } from '../lib/schema/lint';
import { validateFiche } from '../lib/schema/validate';
import { getSettings, type Settings } from '../lib/storage/settings';
import { MAX_TOURS } from '../lib/generate/loop';
import type { Fiche } from '../lib/types';

/** Rend la fiche hors écran, aux dimensions de son format, pour mesurer erreurs KaTeX et débordement. */
export function renderOffscreen(f: Fiche): { katexErrors: string[]; overflow: number[]; overflowDetails: OverflowDetail[] } {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0';
  document.body.appendChild(host);
  try {
    const { katexErrors } = renderFiche(host, f, styleFromSettings(getSettings())); // mêmes polices et tailles que l'affichage final
    return { katexErrors, overflow: checkOverflow(host), overflowDetails: measureOverflowDetails(host) };
  } finally { host.remove(); }
}

/**
 * Dépendances de la boucle de génération : Gemini (plafonds locaux, reprises, routeur par tâche),
 * validation, lint, rendu. `onEvent` reçoit chaque tentative (« Serveur surchargé, nouvel essai dans 2 s »).
 */
export function makeGenerateDeps(
  s: Settings,
  system: string,
  onTour: (n: number) => void,
  onEvent?: (e: RetryEvent) => void,
  onPhase?: (message: string) => void,
  task: GeminiTaskId = 'fiche_stem',
  onStreamLines?: (lines: string[]) => void,
): GenerateDeps {
  const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
  let n = 0;
  return {
    llm: async (messages) => {
      onTour(++n);
      const r = resolveModelsForTask(task, getSettings());
      onPhase?.(`Tour ${n} sur ${MAX_TOURS} : envoi à Gemini (${r.primary} · ${r.taskLabel})…`);
      onStreamLines?.([]);
      let lastPush = 0;
      const onStreamText = onStreamLines
        ? (acc: string) => {
            const now = Date.now();
            if (now - lastPush < 80) return;
            lastPush = now;
            const preview = extractStreamLines(acc, 3);
            if (preview.length > 0) onStreamLines(preview);
          }
        : undefined;
      const res = await robustPost({
        key: s.geminiKey,
        models: r.models,
        budget,
        onEvent,
        onStreamText,
        task: r.task,
        taskLabel: r.taskLabel,
        reason: r.reason,
      }, buildBody(system, messages));
      if (onStreamLines) {
        const finalPreview = extractStreamLines(res.text, 3);
        if (finalPreview.length > 0) onStreamLines(finalPreview);
      }
      onPhase?.(`Tour ${n} sur ${MAX_TOURS} : réponse reçue, lecture du JSON…`);
      return res.text;
    },
    validate: (d) => { onPhase?.('Contrôle du schéma…'); return validateFiche(d); },
    lint: (f) => { onPhase?.('Contrôle du LaTeX…'); return lintLatex(f); },
    render: (f) => { onPhase?.('Rendu de la fiche et contrôle du débordement…'); return renderOffscreen(f); },
  };
}
