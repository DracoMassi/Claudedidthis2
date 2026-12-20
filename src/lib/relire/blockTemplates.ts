import type { Block, Fiche } from '../types';

export type EditableBlockType =
  | 'definition'
  | 'theoreme'
  | 'methode'
  | 'formule'
  | 'piege'
  | 'exemple'
  | 'qcm'
  | 'proprietes'
  | 'demonstration'
  | 'question_cours'
  | 'contre_exemple'
  | 'formulaire'
  | 'algorithme';

export const BLOCK_CATALOG: { type: EditableBlockType; label: string }[] = [
  { type: 'definition', label: 'Définition' },
  { type: 'theoreme', label: 'Théorème' },
  { type: 'methode', label: 'Méthode' },
  { type: 'formule', label: 'Formule' },
  { type: 'piege', label: 'Piège' },
  { type: 'exemple', label: 'Exemple' },
  { type: 'qcm', label: 'QCM' },
  { type: 'proprietes', label: 'Propriétés' },
  { type: 'demonstration', label: 'Démonstration' },
  { type: 'question_cours', label: 'Question de cours' },
  { type: 'contre_exemple', label: 'Contre-exemple' },
  { type: 'formulaire', label: 'Formulaire' },
  { type: 'algorithme', label: 'Algorithme' },
];

export function createBlockTemplate(type: EditableBlockType): Block {
  switch (type) {
    case 'definition':
      return { type: 'definition', terme: 'Nouveau terme', enonce: 'Énoncé de la définition.' };
    case 'theoreme':
      return {
        type: 'theoreme',
        nom: 'Nouveau théorème',
        hypotheses: ['Hypothèse principale'],
        enonce: 'Conclusion du théorème.',
      };
    case 'methode':
      return { type: 'methode', titre: 'Nouvelle méthode', etapes: ['Étape 1', 'Étape 2'] };
    case 'demonstration':
      return { type: 'demonstration', titre: 'Démonstration', etapes: ['Point de départ', 'Conclusion'] };
    case 'formule':
      return { type: 'formule', latex: 'a^2 + b^2 = c^2', legende: '' };
    case 'piege':
      return { type: 'piege', texte: 'Erreur fréquente à éviter', correction: 'Bonne pratique à appliquer' };
    case 'exemple':
      return { type: 'exemple', enonce: 'Énoncé de l’exemple', solution: 'Résolution détaillée' };
    case 'qcm':
      return {
        type: 'qcm',
        question: 'Question du QCM ?',
        choix: ['Proposition A', 'Proposition B', 'Proposition C'],
        reponse: 0,
        explication: 'Justification de la bonne réponse.',
      };
    case 'proprietes':
      return {
        type: 'proprietes',
        titre: 'Propriétés clés',
        items: [{ nom: 'Propriété 1', enonce: 'Description de la propriété.' }],
      };
    case 'question_cours':
      return {
        type: 'question_cours',
        question: 'Énoncer et démontrer la propriété clé du chapitre.',
        reponse: 'Rappel des hypothèses puis démonstration concise.',
      };
    case 'contre_exemple':
      return {
        type: 'contre_exemple',
        propriete: 'Affirmation fausse sans hypothèse suffisante',
        exemple: 'Construire une fonction ou matrice qui réfute l’énoncé.',
      };
    case 'formulaire':
      return {
        type: 'formulaire',
        titre: 'Formulaire express',
        lignes: [{ label: 'Relation clé', latex: 'e^{i\\pi} + 1 = 0' }],
      };
    case 'algorithme':
      return {
        type: 'algorithme',
        titre: 'Algorithme classique',
        code: 'def algo(x):\n    return x',
        complexite: 'O(n)',
      };
  }
}

type Pages = Fiche['pages'];

export function moveBlock(pages: Pages, pageIndex: number, fromIndex: number, toIndex: number): Pages {
  return pages.map((p, pi) => {
    if (pi !== pageIndex) return p;
    if (fromIndex < 0 || fromIndex >= p.blocks.length || toIndex < 0 || toIndex >= p.blocks.length || fromIndex === toIndex) {
      return p;
    }
    const next = [...p.blocks];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    return { ...p, blocks: next };
  });
}

export function duplicateBlock(pages: Pages, pageIndex: number, blockIndex: number): Pages {
  return pages.map((p, pi) => {
    if (pi !== pageIndex) return p;
    const target = p.blocks[blockIndex];
    if (!target) return p;
    const copy = JSON.parse(JSON.stringify(target)) as Block;
    const next = [...p.blocks];
    next.splice(blockIndex + 1, 0, copy);
    return { ...p, blocks: next };
  });
}

export function removeBlockAt(pages: Pages, pageIndex: number, blockIndex: number): Pages {
  return pages.map((p, pi) => {
    if (pi !== pageIndex || p.blocks.length <= 1) return p;
    return { ...p, blocks: p.blocks.filter((_, bi) => bi !== blockIndex) };
  });
}

export function insertBlockAt(pages: Pages, pageIndex: number, block: Block): Pages {
  return pages.map((p, pi) => (pi === pageIndex ? { ...p, blocks: [...p.blocks, block] } : p));
}

export function appendPage(pages: Pages): Pages {
  return [...pages, { titre_page: `Page ${pages.length + 1}`, blocks: [createBlockTemplate('definition')] }];
}

export function removePageAt(pages: Pages, pageIndex: number): Pages {
  if (pages.length <= 1) return pages;
  return pages.filter((_, pi) => pi !== pageIndex);
}
