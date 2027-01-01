import { analyzePdfPages, filterPdfPages, type Lot } from '../../lib/cours/chunk';
import type { CoursMeta } from '../../lib/cours/checks';
import type { LotInfo } from '../../lib/cours/queue';
import { RequestBudget } from '../../lib/gemini/budget';
import type { RobustCfg } from '../../lib/gemini/robust';
import { resolveModelsForTask, type GeminiTaskId } from '../../lib/gemini/router';
import { getSettings } from '../../lib/storage/settings';

export type CoursMetaDraft = Omit<CoursMeta, 'statut'>;
export type CoursEditSeed = { path: string; sha?: string; meta: CoursMetaDraft; md: string; appendPrompt?: boolean };
export type CoursView = { id: string | null; originalPath?: string; baseSha?: string; meta: CoursMetaDraft; md: string };
export type CoursQueueRow = { id: string; done: number; total: number; lots: LotInfo[]; meta?: CoursMetaDraft };

export const EDITOR_LAYOUT_OPTIONS = [
  { value: 'split', label: 'Édition + Aperçu' },
  { value: 'edit', label: 'Édition seule' },
  { value: 'preview', label: 'Lecture seule' },
] as const;

export const RIGHT_PANE_OPTIONS = [
  { value: 'rendu', label: 'Rendu' },
  { value: 'source', label: 'Source' },
] as const;

export const PRIMARY_INSERTS: { label: string; snippet: string }[] = [
  { label: 'Théorème', snippet: '\n> **Théorème (Nom).** Soit $...$ alors $...$.\n' },
  { label: 'Définition', snippet: '\n> **Définition (Terme).** On appelle ... tout ...\n' },
  { label: 'Méthode', snippet: '\n> **Méthode.** Pour montrer que ..., procéder ainsi :\n> 1. ...\n> 2. ...\n' },
  {
    label: 'Schéma circuit',
    snippet:
      '\n```circuit\n{\n  "legende": "Filtre RC passe-bas",\n  "entree": "uₑ(t)",\n  "sortie": "uₛ(t)",\n  "composants": [\n    { "type": "R", "position": "serie", "label": "R" },\n    { "type": "C", "position": "parallele", "label": "C" }\n  ]\n}\n```\n',
  },
];

export const MORE_INSERTS: { label: string; snippet: string }[] = [
  { label: 'Propriété', snippet: '\n> **Propriété.** ...\n' },
  { label: 'Exemple', snippet: '\n> **Exemple.** ...\n' },
  { label: 'Piège', snippet: '\n> **Piège.** Attention à ne pas confondre ...\n' },
  { label: 'Formule $$', snippet: '\n$$\n\\begin{aligned}\n  ...\n\\end{aligned}\n$$\n' },
  {
    label: 'Graphe',
    snippet:
      '\n```graphe\n{\n  "legende": "Courbe de f(x)",\n  "axes": { "x": { "min": -3, "max": 3, "label": "x" }, "y": { "min": -1, "max": 5, "label": "y" }, "grille": true },\n  "courbes": [{ "expr": "x^2", "label": "x²", "style": "plein" }]\n}\n```\n',
  },
  {
    label: 'Graphe animé',
    snippet:
      '\n```graphe\n{\n  "legende": "Oscillateur harmonique amorti",\n  "axes": { "x": { "min": 0, "max": 10, "label": "t" }, "y": { "min": -1.2, "max": 1.2, "label": "u(t)" }, "grille": true },\n  "parametres": [\n    { "nom": "Q", "label": "Q", "min": 0.3, "max": 5, "pas": 0.1, "valeur": 1.2 },\n    { "nom": "w", "label": "ω₀", "min": 1, "max": 4, "pas": 0.1, "valeur": 2 }\n  ],\n  "courbes": [\n    { "expr": "exp(-w*x/(2*Q))*cos(w*x)", "label": "u(t)", "style": "plein" },\n    { "expr": "exp(-w*x/(2*Q))", "style": "tirets" },\n    { "expr": "-exp(-w*x/(2*Q))", "style": "tirets" }\n  ]\n}\n```\n',
  },
  {
    label: 'Molécule',
    snippet:
      '\n```chimie\n{\n  "legende": "Acide éthanoïque",\n  "smiles": "CC(=O)O"\n}\n```\n',
  },
  {
    label: 'Réaction',
    snippet:
      '\n```chimie\n{\n  "legende": "Estérification de Fischer",\n  "smiles": "CC(=O)O.CCO>>CC(=O)OCC.O",\n  "dessus": "H₂SO₄",\n  "dessous": "Δ"\n}\n```\n',
  },
  {
    label: 'Diagramme de Bode',
    snippet:
      '\n```bode\n{\n  "legende": "Système du 2e ordre (K = 10, ω₀ = 10 rad/s, ξ = 0,3)",\n  "K": 10,\n  "alpha": 0,\n  "ordre2": [{ "wn": 10, "xi": 0.3 }],\n  "asymptotes": true,\n  "marges": true\n}\n```\n',
  },
  {
    label: 'Schéma-bloc SI',
    snippet:
      '\n```bloc\n{\n  "legende": "Asservissement en boucle fermée",\n  "entree": "E(p)",\n  "erreur": "ε(p)",\n  "sortie": "S(p)",\n  "comparateur": "-",\n  "directe": [\n    { "nom": "Correcteur", "tf": "K" },\n    { "nom": "Système", "tf": "1/(1+τp)" }\n  ],\n  "retour": "unitaire"\n}\n```\n',
  },
  {
    label: 'Liaisons SI',
    snippet:
      '\n```liaison\n{\n  "legende": "Liaisons usuelles normalisées",\n  "liaisons": [\n    { "type": "pivot", "axe": "x", "solide1": "1", "solide2": "2" },\n    { "type": "glissiere", "axe": "x", "solide1": "1", "solide2": "2" },\n    { "type": "rotule", "solide1": "1", "solide2": "2" }\n  ]\n}\n```\n',
  },
  {
    label: 'Chronogramme',
    snippet:
      '\n```chrono\n{\n  "legende": "Bascule D sur front montant",\n  "signal": [\n    { "name": "clk", "wave": "p......." },\n    { "name": "D", "wave": "0.1..0.1" },\n    { "name": "Q", "wave": "0..1..0." },\n    { "name": "Bus", "wave": "=..==..=", "data": ["A0", "B1", "C2", "D3"] }\n  ]\n}\n```\n',
  },
  {
    label: 'Code Python',
    snippet:
      '\n```python\ndef dichotomie(f, a, b, eps=1e-6):\n    while b - a > eps:\n        m = (a + b) / 2\n        if f(a) * f(m) <= 0:\n            b = m\n        else:\n            a = m\n    return (a + b) / 2\n```\n',
  },
  { label: 'Tableau', snippet: '\n| Hypothèse | Résultat | Condition |\n| --- | --- | --- |\n| ... | ... | ... |\n' },
];

/** Pré-trie optionnellement les pages blanches d'un PDF et retourne les notes de diagnostic. */
export async function maybePresortPdfBuffer(
  input: ArrayBuffer,
  enabled: boolean,
): Promise<{ data: ArrayBuffer; notes: string[] }> {
  const notes: string[] = [];
  if (!enabled) return { data: input, notes };
  try {
    const report = await analyzePdfPages(input);
    if (report.summaryPages.length > 0) {
      notes.push(`sommaire détecté p. ${report.summaryPages.join(', ')}`);
    }
    if (report.skippedBlankPages.length > 0) {
      const filtered = await filterPdfPages(input, report.keptPages);
      if (filtered.droppedCount > 0) {
        notes.push(
          `${filtered.droppedCount} page${filtered.droppedCount > 1 ? 's' : ''} blanche${filtered.droppedCount > 1 ? 's' : ''} écartée${filtered.droppedCount > 1 ? 's' : ''} (p. ${report.skippedBlankPages.join(', ')})`,
        );
      }
      return { data: filtered.data, notes };
    }
  } catch {
    // En cas d'erreur d'analyse locale, on garde le PDF intact.
  }
  return { data: input, notes };
}

/** Construit la configuration Gemini partagée pour une tâche `Cours`. */
export function buildGeminiTaskCfg(
  task: GeminiTaskId,
  onEvent: (message: string) => void,
): { cfg: RobustCfg; budget: RequestBudget } | null {
  const s = getSettings();
  if (!s.geminiKey) return null;
  const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
  const route = resolveModelsForTask(task, s);
  return {
    budget,
    cfg: {
      key: s.geminiKey,
      models: route.models,
      budget,
      task: route.task,
      taskLabel: route.taskLabel,
      reason: route.reason,
      onEvent: (e) => onEvent(`${route.taskLabel} · ${e.message}`),
    },
  };
}

export async function renderPdfPage(canvas: HTMLCanvasElement, data: Uint8Array, pageNumber: number): Promise<void> {
  const { loadPdfJs } = await import('../../lib/pdfjs');
  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument({ data: data.slice() });
  const doc = await loadingTask.promise;
  try {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1.3 });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, canvasContext: canvas.getContext('2d') as CanvasRenderingContext2D, viewport }).promise;
  } finally {
    await loadingTask.destroy();
  }
}

export async function captureSourcePageForGemini(
  lots: Lot[],
  pageNumber: number,
): Promise<{ mime: string; data: Uint8Array } | undefined> {
  const lot = lots.find((l) => pageNumber >= l.fromPage && pageNumber <= l.toPage);
  if (!lot) return undefined;
  if (lot.mime?.startsWith('image/')) {
    return { mime: lot.mime, data: lot.data };
  }
  try {
    const { loadPdfJs } = await import('../../lib/pdfjs');
    const pdfjs = await loadPdfJs();
    const loadingTask = pdfjs.getDocument({ data: lot.data.slice() });
    const doc = await loadingTask.promise;
    try {
      const pdfPage = await doc.getPage(pageNumber - lot.fromPage + 1);
      const isMobile = typeof window !== 'undefined' && window.innerWidth <= 640;
      const baseVp = pdfPage.getViewport({ scale: 1 });
      const targetScale = isMobile ? 1.0 : 1.35;
      const maxDim = isMobile ? 1080 : 1440;
      const capScale = Math.min(targetScale, maxDim / Math.max(1, baseVp.width, baseVp.height));
      const viewport = pdfPage.getViewport({ scale: Math.max(0.5, capScale) });
      const c = document.createElement('canvas');
      c.width = Math.round(viewport.width);
      c.height = Math.round(viewport.height);
      const ctx = c.getContext('2d');
      if (!ctx) return undefined;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, c.width, c.height);
      await pdfPage.render({ canvas: c, canvasContext: ctx, viewport }).promise;
      const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/jpeg', isMobile ? 0.78 : 0.84));
      if (!blob) return undefined;
      return { mime: 'image/jpeg', data: new Uint8Array(await blob.arrayBuffer()) };
    } finally {
      await loadingTask.destroy();
    }
  } catch {
    return undefined;
  }
}
