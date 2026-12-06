import type { Block, Fiche } from '../types';

export type Flashcard = {
  id: string;
  fichePath: string;
  ficheTitre: string;
  matiere: string;
  kind: 'Définition' | 'Théorème' | 'Démonstration' | 'Méthode' | 'Formule' | 'Piège' | 'Exemple' | 'QCM' | 'Propriétés';
  frontTitle: string;
  frontPrompt: string;
  backLines: string[];
  qcm?: {
    question: string;
    choix: string[];
    reponse: number;
    explication: string;
  };
};

const str = (b: Block, k: string): string => (typeof b[k] === 'string' ? (b[k] as string) : '');
const arr = (b: Block, k: string): string[] => (Array.isArray(b[k]) ? (b[k] as string[]) : []);

/** Extrait toutes les cartes mémoire actives d'une fiche (définitions, théorèmes, formules, pièges, méthodes, QCM…). */
export function cardsFromFiche(fichePath: string, fiche: Fiche): Flashcard[] {
  const out: Flashcard[] = [];
  const base = {
    fichePath,
    ficheTitre: fiche.meta.titre,
    matiere: fiche.meta.matiere,
  };

  fiche.pages.forEach((page, pi) => {
    page.blocks.forEach((b, bi) => {
      const id = `${fichePath}::${pi}:${bi}`;
      switch (b.type) {
        case 'definition': {
          const terme = str(b, 'terme');
          const enonce = str(b, 'enonce');
          if (!terme || !enonce) return;
          out.push({
            ...base,
            id,
            kind: 'Définition',
            frontTitle: terme,
            frontPrompt: 'Quelle est la définition précise ?',
            backLines: [enonce],
          });
          break;
        }
        case 'theoreme': {
          const nom = str(b, 'nom');
          const hyp = arr(b, 'hypotheses');
          const enonce = str(b, 'enonce');
          if (!nom || !enonce) return;
          out.push({
            ...base,
            id,
            kind: 'Théorème',
            frontTitle: nom,
            frontPrompt: 'Énonce les hypothèses exactes et la conclusion du théorème.',
            backLines: [
              ...(hyp.length ? [`Hypothèses : ${hyp.join(' ; ')}`] : []),
              enonce,
            ],
          });
          break;
        }
        case 'demonstration': {
          const titre = str(b, 'titre');
          const etapes = arr(b, 'etapes');
          if (!titre || !etapes.length) return;
          out.push({
            ...base,
            id,
            kind: 'Démonstration',
            frontTitle: titre,
            frontPrompt: 'Retrouve les grandes étapes de la démonstration.',
            backLines: etapes.map((e, k) => `${k + 1}. ${e}`),
          });
          break;
        }
        case 'methode': {
          const titre = str(b, 'titre');
          const etapes = arr(b, 'etapes');
          if (!titre || !etapes.length) return;
          out.push({
            ...base,
            id,
            kind: 'Méthode',
            frontTitle: titre,
            frontPrompt: 'Quelles sont les étapes de cette méthode ?',
            backLines: etapes.map((e, k) => `${k + 1}. ${e}`),
          });
          break;
        }
        case 'formule': {
          const latex = str(b, 'latex');
          const legende = str(b, 'legende');
          if (!latex) return;
          out.push({
            ...base,
            id,
            kind: 'Formule',
            frontTitle: legende || `Formule · ${fiche.meta.titre}`,
            frontPrompt: 'Écris ou retrouve la formule exacte.',
            backLines: [`$$${latex}$$`],
          });
          break;
        }
        case 'piege': {
          const texte = str(b, 'texte');
          const correction = str(b, 'correction');
          if (!texte || !correction) return;
          out.push({
            ...base,
            id,
            kind: 'Piège',
            frontTitle: 'Piège fréquent à corriger',
            frontPrompt: texte,
            backLines: [`Correction : ${correction}`],
          });
          break;
        }
        case 'exemple': {
          const enonce = str(b, 'enonce');
          const solution = str(b, 'solution');
          if (!enonce || !solution) return;
          out.push({
            ...base,
            id,
            kind: 'Exemple',
            frontTitle: `Application · ${fiche.meta.titre}`,
            frontPrompt: enonce,
            backLines: [solution],
          });
          break;
        }
        case 'qcm': {
          const question = str(b, 'question');
          const choix = arr(b, 'choix');
          const reponse = typeof b.reponse === 'number' ? b.reponse : 0;
          const explication = str(b, 'explication');
          if (!question || !choix.length) return;
          const lettre = String.fromCharCode(65 + reponse);
          out.push({
            ...base,
            id,
            kind: 'QCM',
            frontTitle: 'Question à choix multiples',
            frontPrompt: question,
            backLines: [`Réponse : ${lettre} — ${choix[reponse] ?? ''}`, ...(explication ? [explication] : [])],
            qcm: { question, choix, reponse, explication },
          });
          break;
        }
        case 'proprietes': {
          const titre = str(b, 'titre');
          const items = Array.isArray(b.items) ? (b.items as { nom: string; enonce: string }[]) : [];
          if (!titre || !items.length) return;
          out.push({
            ...base,
            id,
            kind: 'Propriétés',
            frontTitle: titre,
            frontPrompt: `Retrouve les ${items.length} propriétés associées.`,
            backLines: items.map((it) => `${it.nom} : ${it.enonce}`),
          });
          break;
        }
        default:
          break;
      }
    });
  });

  return out;
}

function toAnkiMath(text: string): string {
  return text
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => `\\[${String(m).trim()}\\]`)
    .replace(/\$([^$\n]+?)\$/g, (_, m) => `\\(${String(m).trim()}\\)`)
    .replace(/\t/g, ' ')
    .replace(/\r?\n/g, '<br>');
}

/** Exporte un paquet de cartes au format texte/TSV compatible avec l'import natif d'Anki. */
export function exportAnkiTsv(cards: Flashcard[]): string {
  const header = ['#separator:tab', '#html:true', '#tags column:3'];
  const rows = cards.map((c) => {
    const front = `<b>${toAnkiMath(c.frontTitle)}</b><br>${toAnkiMath(c.frontPrompt)}${
      c.qcm ? '<br><br>' + c.qcm.choix.map((ch, i) => `${String.fromCharCode(65 + i)}. ${toAnkiMath(ch)}`).join('<br>') : ''
    }`;
    const back = c.backLines.map(toAnkiMath).join('<br><br>');
    const tag = `${c.matiere.replace(/\s+/g, '_')}_${c.kind.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()}`;
    return `${front}\t${back}\t${tag}`;
  });
  return [...header, ...rows].join('\n');
}
