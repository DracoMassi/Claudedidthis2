import { toBase64 } from '../bytes';
import { RequestBudget } from '../gemini/budget';
import { extractJson } from '../gemini/json';
import type { RetryEvent } from '../gemini/retry';
import { modelsOf, robustPost } from '../gemini/robust';
import type { Settings } from '../storage/settings';
import type { Flashcard } from './cards';
import { DIFFICULTY_LABELS, FOCUS_LABELS, type AnkiDifficulty, type AnkiFocus } from './decks';

export type AnkiSourceFile = {
  name: string;
  mime: string;
  data: Uint8Array;
};

type RawGeneratedCard = {
  kind?: string;
  frontTitle?: string;
  frontPrompt?: string;
  backLines?: unknown;
  qcm?: {
    question?: string;
    choix?: unknown;
    reponse?: unknown;
    explication?: string;
  };
};

const ALLOWED_KINDS = new Set<Flashcard['kind']>([
  'Définition',
  'Théorème',
  'Démonstration',
  'Méthode',
  'Formule',
  'Piège',
  'Exemple',
  'QCM',
  'Propriétés',
]);

function normalizeKind(raw: string | undefined, hasQcm: boolean): Flashcard['kind'] {
  if (hasQcm) return 'QCM';
  if (raw && ALLOWED_KINDS.has(raw as Flashcard['kind'])) return raw as Flashcard['kind'];
  const norm = (raw ?? '').toLowerCase();
  if (norm.includes('theor') || norm.includes('théor')) return 'Théorème';
  if (norm.includes('meth') || norm.includes('méth')) return 'Méthode';
  if (norm.includes('form')) return 'Formule';
  if (norm.includes('pieg') || norm.includes('pièg')) return 'Piège';
  if (norm.includes('demo') || norm.includes('démo')) return 'Démonstration';
  if (norm.includes('prop')) return 'Propriétés';
  if (norm.includes('exemp')) return 'Exemple';
  return 'Définition';
}

export function parseGeneratedCards(rawText: string, o: { deckId: string; title: string; matiere: string }): Flashcard[] {
  const parsed = extractJson(rawText) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { cards?: unknown }).cards)
      ? (parsed as { cards: unknown[] }).cards
      : [];

  const out: Flashcard[] = [];
  list.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const c = item as RawGeneratedCard;
    const frontTitle = typeof c.frontTitle === 'string' ? c.frontTitle.trim() : '';
    const frontPrompt = typeof c.frontPrompt === 'string' ? c.frontPrompt.trim() : '';
    const backLines = Array.isArray(c.backLines)
      ? c.backLines.map((x) => String(x ?? '').trim()).filter(Boolean)
      : [];

    let qcm: Flashcard['qcm'];
    if (c.qcm && typeof c.qcm === 'object' && Array.isArray(c.qcm.choix)) {
      const choix = c.qcm.choix.map((x) => String(x ?? '').trim()).filter(Boolean);
      const reponse = typeof c.qcm.reponse === 'number' ? Math.max(0, Math.min(choix.length - 1, Math.floor(c.qcm.reponse))) : 0;
      const explication = typeof c.qcm.explication === 'string' ? c.qcm.explication.trim() : '';
      if (choix.length >= 2) {
        qcm = {
          question: (typeof c.qcm.question === 'string' && c.qcm.question.trim()) || frontPrompt || frontTitle,
          choix,
          reponse,
          explication,
        };
      }
    }

    if (!frontTitle || (!frontPrompt && !qcm) || (backLines.length === 0 && !qcm)) return;
    const finalBack = backLines.length > 0
      ? backLines
      : qcm
        ? [`Réponse : ${String.fromCharCode(65 + qcm.reponse)} — ${qcm.choix[qcm.reponse]}`, ...(qcm.explication ? [qcm.explication] : [])]
        : [];

    out.push({
      id: `${o.deckId}::g-${idx}`,
      fichePath: o.deckId,
      ficheTitre: o.title,
      matiere: o.matiere,
      kind: normalizeKind(c.kind, Boolean(qcm)),
      frontTitle,
      frontPrompt: frontPrompt || qcm?.question || frontTitle,
      backLines: finalBack,
      ...(qcm ? { qcm } : {}),
    });
  });

  if (out.length === 0) throw new Error('Gemini n’a retourné aucune carte exploitable.');
  return out;
}

/**
 * Génère à la demande un paquet sur mesure de cartes Anki avec Gemini à partir d'un document
 * déposé (PDF, images/scans, Markdown/texte), d'un cours ou d'une fiche existante.
 */
export async function generateAnkiCardsWithGemini(o: {
  settings: Settings;
  deckId: string;
  title: string;
  matiere: string;
  count: number;
  focus: AnkiFocus;
  difficulty: AnkiDifficulty;
  textContent?: string;
  files?: AnkiSourceFile[];
  fetchImpl?: typeof fetch;
  onEvent?: (e: RetryEvent) => void;
  onPhase?: (msg: string) => void;
}): Promise<Flashcard[]> {
  if (!o.settings.geminiKey.trim()) {
    throw new Error('Ajoute d’abord ta clé Gemini dans Réglages.');
  }
  const models = modelsOf(o.settings);
  const budget = new RequestBudget(
    { perMinute: o.settings.maxPerMinute, perDay: o.settings.maxPerDay },
    undefined,
    'sequentia.budget',
  );

  const system = `Tu es un professeur de classes préparatoires et lycée expert en mémorisation active (style Anki).
Tu crées des flashcards précises, rigoureuses, sans blabla et en français.
Règles strictes :
- Réponds UNIQUEMENT avec un objet JSON valide de la forme {"cards":[...]}.
- Produis exactement ${o.count} cartes pertinentes couvrant le document fourni sans redondance.
- Orientation demandée : ${FOCUS_LABELS[o.focus]}. Niveau d'exigence : ${DIFFICULTY_LABELS[o.difficulty]}.
- Chaque formule mathématique ou chimique doit être écrite en LaTeX standard entre $...$ (en ligne) ou $$...$$ (bloc).
- Chaque élément de "cards" suit ce format :
  {
    "kind": "Définition" | "Théorème" | "Démonstration" | "Méthode" | "Formule" | "Piège" | "Exemple" | "QCM" | "Propriétés",
    "frontTitle": "Titre court et clair",
    "frontPrompt": "Question active précise (sans donner la réponse)",
    "backLines": ["Réponse structurée ligne 1", "Précision ou formule ligne 2"],
    "qcm": { "question": "...", "choix": ["A", "B", "C"], "reponse": 0, "explication": "..." } // uniquement si kind === "QCM"
  }
- Pour l'orientation QCM, toutes les cartes ont "kind":"QCM" et un objet "qcm" à 3 ou 4 choix. Pour l'orientation Mixte, inclus 20 à 30% de QCM et varie définitions, théorèmes, formules, méthodes et pièges.`;

  const parts: unknown[] = [];
  for (const f of o.files ?? []) {
    parts.push({
      inlineData: {
        mimeType: f.mime || 'application/pdf',
        data: toBase64(f.data),
      },
    });
  }

  const promptText = [
    `Sujet du paquet : ${o.title} (${o.matiere}).`,
    `Nombre de cartes demandé : ${o.count}.`,
    o.textContent?.trim() ? `\nContenu source :\n${o.textContent.trim().slice(0, 48_000)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  parts.push({ text: promptText });

  o.onPhase?.(`Génération de ${o.count} flashcards avec ${models[0]}…`);
  const res = await robustPost(
    { key: o.settings.geminiKey, models, budget, onEvent: o.onEvent, fetchImpl: o.fetchImpl },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
    },
  );

  return parseGeneratedCards(res.text, {
    deckId: o.deckId,
    title: o.title,
    matiere: o.matiere,
  });
}
