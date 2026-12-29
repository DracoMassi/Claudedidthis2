import katex from 'katex';
import 'katex/contrib/mhchem';
import { MACROS } from './macros';

function isEscaped(s: string, idx: number): boolean {
  let bs = 0;
  for (let k = idx - 1; k >= 0 && s[k] === '\\'; k--) bs++;
  return bs % 2 === 1;
}

/** Texte avec $…$ et $$…$$ ; les \$ échappés hors maths restent des « $ » littéraux. */
export function renderRich(text: string, errors: string[]): DocumentFragment {
  const frag = document.createDocumentFragment();
  let plain = '';
  let i = 0;
  const flushPlain = () => {
    if (plain) {
      frag.append(plain);
      plain = '';
    }
  };

  while (i < text.length) {
    if (text[i] === '\\' && text[i + 1] === '$' && !isEscaped(text, i)) {
      plain += '$';
      i += 2;
      continue;
    }
    if (text[i] === '$' && !isEscaped(text, i)) {
      const display = text.startsWith('$$', i);
      const delim = display ? '$$' : '$';
      let j = i + delim.length;
      while (j < text.length) {
        if (text.startsWith(delim, j) && !isEscaped(text, j)) break;
        j++;
      }
      if (j < text.length && j > i + delim.length) {
        flushPlain();
        const expr = text.slice(i + delim.length, j);
        const raw = text.slice(i, j + delim.length);
        const span = document.createElement('span');
        try {
          katex.render(expr, span, {
            displayMode: display, macros: { ...MACROS }, throwOnError: true, strict: 'ignore',
          });
        } catch (e) {
          errors.push(String((e as Error).message ?? e));
          span.textContent = raw;
        }
        frag.append(span);
        i = j + delim.length;
        continue;
      }
    }
    plain += text[i];
    i++;
  }
  flushPlain();
  return frag;
}
