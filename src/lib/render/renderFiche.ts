import type { Block, Fiche } from '../types';
import { FORMATS } from './formats';
import { applyLayout, resolveLayout } from './layout';
import { renderRich } from './rich';
import { sanitizeSvg } from './sanitizeSvg';
import { graphToSvg, type Graphe } from '../graph/plot';
import { DEFAULT_PALETTE, applyPalette, type FichePalette } from './palette';
import { DEFAULT_STYLE, type FicheStyle } from './style';
import { applyTypo, resolveTypoExtra } from './typo';

const MATIERES: Record<string, string> = {
  maths: 'Mathématiques', physique: 'Physique', chimie: 'Chimie', si: "Sciences de l'ingénieur",
  informatique: 'Informatique', philosophie: 'Philosophie', histoire: 'Histoire', anglais: 'Anglais', autre: 'Autre',
};
const NIVEAUX: Record<string, string> = {
  terminale: 'Terminale', mpsi: 'MPSI', pcsi: 'PCSI', ptsi: 'PTSI', mp: 'MP', psi: 'PSI', bcpst: 'BCPST', l1: 'L1', l2: 'L2', autre: 'Autre',
};

const FULL_WIDTH_BLOCKS = new Set(['theoreme', 'demonstration', 'methode', 'formule', 'formulaire', 'algorithme', 'graphe', 'figure']);

const str = (b: Block, k: string): string => (typeof b[k] === 'string' ? (b[k] as string) : '');
const arr = (b: Block, k: string): string[] => (Array.isArray(b[k]) ? (b[k] as string[]) : []);

export function renderFiche(root: HTMLElement, fiche: Fiche, style: FichePalette | FicheStyle = DEFAULT_PALETTE): { katexErrors: string[] } {
  const st: FicheStyle = 'palette' in style ? style : { ...DEFAULT_STYLE, palette: style };
  const palette = st.palette;
  const layout = resolveLayout(st.layout);
  const typoExtra = resolveTypoExtra(st.typoExtra);
  const errors: string[] = [];

  const el = (tag: string, cls?: string, text?: string): HTMLElement => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.append(renderRich(text, errors));
    return e;
  };
  const list = (items: string[], tag: 'ul' | 'ol'): HTMLElement => {
    const l = el(tag);
    items.forEach((i) => l.append(el('li', undefined, i)));
    return l;
  };

  const blockNodes = (b: Block): HTMLElement[] => {
    switch (b.type) {
      case 'definition': return [el('h2', 'bloc-titre', str(b, 'terme')), el('p', undefined, str(b, 'enonce'))];
      case 'theoreme': {
        const hyp = arr(b, 'hypotheses');
        return [el('h2', 'bloc-titre', str(b, 'nom')), ...(hyp.length ? [el('p', undefined, 'Hypothèses :'), list(hyp, 'ul')] : []), el('p', undefined, str(b, 'enonce'))];
      }
      case 'demonstration': return [el('h2', 'bloc-titre', str(b, 'titre')), list(arr(b, 'etapes'), 'ol')];
      case 'methode': return [el('h2', 'bloc-titre', str(b, 'titre')), list(arr(b, 'etapes'), 'ol')];
      case 'formule': {
        const d = el('div', 'formule', `$$${str(b, 'latex')}$$`);
        if (!layout.masquerLegendeFormule && str(b, 'legende')) d.append(el('div', 'legende', str(b, 'legende')));
        return [d];
      }
      case 'piege': return [el('h2', 'bloc-titre', 'Piège'), el('p', 'piege-texte', `✗ ${str(b, 'texte')}`), el('p', 'piege-correction', `✓ ${str(b, 'correction')}`)];
      case 'exemple': return [el('h2', 'bloc-titre', 'Exemple'), el('p', undefined, str(b, 'enonce')), el('p', 'solution', `→ ${str(b, 'solution')}`)];
      case 'qcm': {
        const l = list(arr(b, 'choix'), 'ol');
        l.classList.add('qcm-choix');
        const rep = typeof b.reponse === 'number' ? String.fromCharCode(65 + b.reponse) : '?';
        return [el('h2', 'bloc-titre', 'QCM'), el('p', undefined, str(b, 'question')), l, el('p', 'solution', `Réponse : ${rep} — ${str(b, 'explication')}`)];
      }
      case 'proprietes': {
        const items = Array.isArray(b.items) ? (b.items as { nom: string; enonce: string }[]) : [];
        return [el('h2', 'bloc-titre', str(b, 'titre')), ...items.map((it) => {
          const d = el('p', 'propriete');
          d.append(el('strong', undefined, `${it.nom} : `), renderRich(it.enonce, errors));
          return d;
        })];
      }
      case 'graphe': {
        const d = el('div', 'figure');
        d.innerHTML = sanitizeSvg(graphToSvg(b as unknown as Graphe, palette)); // SVG produit par le code, filtré quand même
        if (str(b, 'legende')) d.append(el('div', 'legende', str(b, 'legende')));
        return [d];
      }
      case 'figure': {
        const d = el('div', 'figure');
        d.innerHTML = sanitizeSvg(str(b, 'svg')); // SVG filtré : seul innerHTML autorisé
        if (str(b, 'legende')) d.append(el('div', 'legende', str(b, 'legende')));
        return [d];
      }
      case 'question_cours': {
        return [
          el('h2', 'bloc-titre', 'Question de cours'),
          el('p', 'qc-question', str(b, 'question')),
          el('p', 'solution', `→ ${str(b, 'reponse')}`),
        ];
      }
      case 'contre_exemple': {
        return [
          el('h2', 'bloc-titre', 'Contre-exemple'),
          el('p', 'ce-propriete', `Propriété visée : ${str(b, 'propriete')}`),
          el('p', 'piege-texte', `Contre-exemple : ${str(b, 'exemple')}`),
        ];
      }
      case 'formulaire': {
        const lignes = Array.isArray(b.lignes) ? (b.lignes as { label: string; latex: string }[]) : [];
        const table = document.createElement('table');
        table.className = 'formulaire-table';
        lignes.forEach((lig) => {
          const tr = document.createElement('tr');
          tr.append(el('td', 'formulaire-label', lig.label), el('td', 'formulaire-math', `$$${lig.latex}$$`));
          table.append(tr);
        });
        return [el('h2', 'bloc-titre', str(b, 'titre')), table];
      }
      case 'algorithme': {
        const pre = document.createElement('pre');
        pre.className = 'algo-code';
        const code = document.createElement('code');
        code.textContent = str(b, 'code');
        pre.append(code);
        const nodes = [el('h2', 'bloc-titre', str(b, 'titre')), pre];
        if (str(b, 'complexite')) nodes.push(el('p', 'legende', `Complexité : ${str(b, 'complexite')}`));
        return nodes;
      }
      default: return [el('p', undefined, `[bloc « ${String(b.type)} » non pris en charge]`)];
    }
  };

  const buildLogo = (): HTMLElement => {
    if (layout.logoMode === 'aucun') {
      return el('span', 'fiche-logo-vide');
    }
    if (layout.logoMode === 'image' && layout.logoImageDataUrl) {
      if (layout.logoImageDataUrl.startsWith('<svg')) {
        const wrap = el('span', 'fiche-logo fiche-logo-svg');
        wrap.innerHTML = sanitizeSvg(layout.logoImageDataUrl);
        return wrap;
      }
      const img = document.createElement('img');
      img.className = 'fiche-logo-img';
      img.src = layout.logoImageDataUrl;
      img.alt = '';
      return img;
    }
    return el('span', 'fiche-logo', layout.logoTexte);
  };

  root.innerHTML = '';
  root.setAttribute('data-fiche', '');
  applyPalette(root, palette);
  applyTypo(root, st.polices, st.tailles, typoExtra);
  applyLayout(root, layout);

  const fmt = FORMATS[fiche.meta.format ?? 'fiche'];
  const n = fiche.pages.length;
  fiche.pages.forEach((p, i) => {
    const page = el('section', 'fiche-page');
    page.style.width = `${fmt.width}px`;
    page.style.height = `${fmt.height}px`;
    const head = el('header', 'fiche-entete');
    head.append(buildLogo());
    head.append(el('span', 'fiche-matiere', `${MATIERES[fiche.meta.matiere] ?? fiche.meta.matiere} · ${NIVEAUX[fiche.meta.niveau] ?? fiche.meta.niveau}`));
    page.append(head, el('h1', 'fiche-titre', fiche.meta.titre));
    if (p.titre_page) page.append(el('h3', 'fiche-sous-titre', p.titre_page));
    const corps = el('div', 'fiche-corps');
    p.blocks.forEach((b) => {
      const sec = el('div', `bloc bloc-${b.type}`);
      sec.dataset.span = FULL_WIDTH_BLOCKS.has(b.type) ? 'full' : 'half';
      blockNodes(b).forEach((node) => sec.append(node));
      corps.append(sec);
    });
    page.append(corps);
    const foot = el('footer', 'fiche-pied');
    foot.append(
      el('span', undefined, layout.piedGauche),
      el('span', undefined, layout.afficherPagination ? `${i + 1}/${n}` : ''),
    );
    page.append(foot);
    root.append(page);
  });
  return { katexErrors: errors };
}

export function checkOverflow(root: HTMLElement): number[] {
  return [...root.querySelectorAll<HTMLElement>('.fiche-page')].flatMap((p, i) =>
    p.scrollHeight > p.clientHeight + 1 ? [i + 1] : [],
  );
}

export function measureOverflowDetails(root: HTMLElement): { page: number; extraPx: number; blocks: number }[] {
  return [...root.querySelectorAll<HTMLElement>('.fiche-page')].flatMap((p, i) => {
    const extraPx = Math.round(p.scrollHeight - p.clientHeight);
    return extraPx > 1 ? [{ page: i + 1, extraPx, blocks: p.querySelectorAll('.bloc').length }] : [];
  });
}
