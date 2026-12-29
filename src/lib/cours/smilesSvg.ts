import SmilesDrawer from 'smiles-drawer';
import { sanitizeSvg } from '../render/sanitizeSvg';

export type SmilesSpec = {
  smiles: string;
  legende?: string;
  dessus?: string;
  dessous?: string;
};

export type SmilesRenderResult = {
  svg: string;
  caption: string;
  formula?: string;
  isReaction: boolean;
};

const SUB_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];

function formatFormulaUnicode(formula: string): string {
  return formula.replace(/\d+/g, (digits) =>
    digits.split('').map((d) => SUB_DIGITS[Number(d)] ?? d).join(''),
  );
}

function hashShort(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 7);
}

/**
 * Analyse un bloc ` ```chimie ` / ` ```smiles ` / ` ```molecule `.
 * Supporte soit du JSON (`{ "smiles": "...", "legende": "...", "dessus": "...", "dessous": "..." }`),
 * soit un texte libre (ex. `CC(=O)O` ou lignes `legende: ...` / `dessus: ...` + SMILES).
 */
export function parseSmilesBlock(rawCode: string): SmilesSpec | null {
  const code = rawCode.trim();
  if (!code) return null;

  if (code.startsWith('{')) {
    try {
      const cleaned = code.replace(/,\s*([}\]])/g, '$1');
      const obj = JSON.parse(cleaned) as Record<string, unknown>;
      const rawSmiles = obj.smiles ?? obj.reaction ?? obj.formule;
      if (typeof rawSmiles === 'string' && rawSmiles.trim()) {
        const legende = typeof obj.legende === 'string' ? obj.legende.trim() : typeof obj.titre === 'string' ? obj.titre.trim() : undefined;
        const dessus = typeof obj.dessus === 'string' ? obj.dessus.trim() : typeof obj.reactif === 'string' ? obj.reactif.trim() : undefined;
        const dessous = typeof obj.dessous === 'string' ? obj.dessous.trim() : typeof obj.conditions === 'string' ? obj.conditions.trim() : undefined;
        return {
          smiles: rawSmiles.trim(),
          ...(legende ? { legende } : {}),
          ...(dessus ? { dessus } : {}),
          ...(dessous ? { dessous } : {}),
        };
      }
    } catch {
      return null;
    }
  }

  let smiles = '';
  let legende: string | undefined;
  let dessus: string | undefined;
  let dessous: string | undefined;

  for (const rawLine of code.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;
    const kv = line.match(/^(legende|titre|caption|smiles|reaction|dessus|reactif|dessous|conditions)\s*:\s*(.+)$/i);
    if (kv) {
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (k === 'legende' || k === 'titre' || k === 'caption') legende = v;
      else if (k === 'smiles' || k === 'reaction') smiles = v;
      else if (k === 'dessus' || k === 'reactif') dessus = v;
      else if (k === 'dessous' || k === 'conditions') dessous = v;
      continue;
    }
    if (!smiles) smiles = line;
  }

  if (!smiles) return null;
  return {
    smiles,
    ...(legende ? { legende } : {}),
    ...(dessus ? { dessus } : {}),
    ...(dessous ? { dessous } : {}),
  };
}

function finalizeSmilesSvg(svgEl: SVGSVGElement, spec: SmilesSpec, isReaction: boolean, formula?: string): string {
  const uid = `sd-${hashShort(`${spec.smiles}|${spec.dessus ?? ''}|${spec.dessous ?? ''}`)}`;
  svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svgEl.setAttribute('role', 'img');
  svgEl.setAttribute('class', isReaction ? 'seq-smiles seq-smiles-rxn' : 'seq-smiles seq-smiles-mol');
  const label = spec.legende?.trim()
    || (formula ? `Formule topologique (${formula})` : isReaction ? 'Équation de réaction chimique' : 'Formule topologique');
  svgEl.setAttribute('aria-label', label);
  svgEl.removeAttribute('width');
  svgEl.removeAttribute('height');
  svgEl.style.removeProperty('width');
  svgEl.style.removeProperty('height');
  svgEl.setAttribute('width', '100%');

  const rawViewBox = svgEl.getAttribute('viewBox');
  if (rawViewBox) {
    const nums = rawViewBox.split(/[\s,]+/).map(Number);
    if (nums.length === 4 && nums.every(Number.isFinite)) {
      const [x, y, w, h] = nums;
      const padX = Math.max(10, Math.round(w * 0.06));
      const padY = Math.max(10, Math.round(h * 0.08));
      svgEl.setAttribute('viewBox', `${x - padX} ${y - padY} ${w + padX * 2} ${h + padY * 2}`);
    }
  }

  let markup = svgEl.outerHTML;
  if (isReaction) {
    markup = markup
      .replace(/id="arrowhead"/g, `id="${uid}-arrow"`)
      .replace(/url\(#arrowhead\)/g, `url(#${uid}-arrow)`)
      .replace(/id="cdarrowhead"/g, `id="${uid}-cdarrow"`)
      .replace(/url\(#cdarrowhead\)/g, `url(#${uid}-cdarrow)`);
  }

  return sanitizeSvg(markup);
}

const LIGHT_THEME = {
  C: '#0F172A',
  O: '#DC2626',
  N: '#2563EB',
  F: '#059669',
  CL: '#16A34A',
  BR: '#B45309',
  I: '#7C3AED',
  P: '#EA580C',
  S: '#CA8A04',
  B: '#DB2777',
  SI: '#64748B',
  H: '#475569',
  BACKGROUND: 'transparent',
};

/**
 * Convertit une molécule ou une réaction SMILES en SVG vectoriel autonome et sécurisé.
 * Retourne `null` si la chaîne SMILES est invalide ou si l'environnement ne fournit pas de DOM SVG.
 */
export function smilesSpecToSvg(spec: SmilesSpec): SmilesRenderResult | null {
  if (typeof document === 'undefined' || !spec.smiles.trim()) return null;
  const smiles = spec.smiles.trim();
  const isReaction = smiles.includes('>');

  const molOptions = {
    width: isReaction ? 220 : 340,
    height: isReaction ? 150 : 210,
    bondThickness: 1.5,
    fontSizeLarge: 11,
    fontSizeSmall: 7,
    padding: 18,
    compactDrawing: false,
    themes: {
      sequentia: LIGHT_THEME,
    },
  };

  try {
    if (isReaction) {
      let result: SmilesRenderResult | null = null;
      SmilesDrawer.parseReaction(
        smiles,
        (rxn) => {
          const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          const rdrawer = new SmilesDrawer.ReactionDrawer(
            {
              fontSize: 10,
              fontFamily: 'Inter, system-ui, sans-serif',
              spacing: 14,
              arrow: { length: 58, headSize: 6, thickness: 1.4, margin: 4 },
              plus: { size: 10, thickness: 1.4 },
            },
            molOptions,
          );
          rdrawer.draw(
            rxn,
            svgEl,
            'sequentia',
            null,
            spec.dessus ?? '{reagents}',
            spec.dessous ?? '',
          );
          const clean = finalizeSmilesSvg(svgEl, spec, true);
          if (clean) {
            result = {
              svg: clean,
              caption: spec.legende || 'Réaction chimique',
              isReaction: true,
            };
          }
        },
        () => {
          result = null;
        },
      );
      return result;
    }

    let result: SmilesRenderResult | null = null;
    SmilesDrawer.parse(
      smiles,
      (tree) => {
        const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const drawer = new SmilesDrawer.SvgDrawer(molOptions);
        drawer.draw(tree, svgEl, 'sequentia', false);
        const rawFormula = drawer.getMolecularFormula();
        const formula = rawFormula ? formatFormulaUnicode(rawFormula) : undefined;
        const clean = finalizeSmilesSvg(svgEl, spec, false, formula);
        if (clean) {
          const caption = spec.legende
            ? (formula ? `${spec.legende} (${formula})` : spec.legende)
            : (formula ? `Formule brute : ${formula}` : 'Formule topologique');
          result = {
            svg: clean,
            caption,
            formula,
            isReaction: false,
          };
        }
      },
      () => {
        result = null;
      },
    );
    return result;
  } catch {
    return null;
  }
}
