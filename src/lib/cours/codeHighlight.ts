import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import ocaml from 'highlight.js/lib/languages/ocaml';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';

hljs.registerLanguage('python', python);
hljs.registerLanguage('ocaml', ocaml);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('c', c);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('json', json);

const LANG_ALIASES: Record<string, string> = {
  py: 'python',
  python: 'python',
  python3: 'python',
  ocaml: 'ocaml',
  ml: 'ocaml',
  sql: 'sql',
  sqlite: 'sql',
  postgres: 'sql',
  c: 'c',
  h: 'c',
  cpp: 'c',
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  js: 'javascript',
  javascript: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  typescript: 'typescript',
  tsx: 'typescript',
  json: 'json',
};

const LANG_LABELS: Record<string, string> = {
  python: 'Python',
  ocaml: 'OCaml',
  sql: 'SQL',
  c: 'C',
  bash: 'Shell',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  json: 'JSON',
};

/** Résout un alias Markdown (`py`, `ml`, `sh`, etc.) vers un langage enregistré dans highlight.js. */
export function resolveCodeLanguage(rawLang: string): string | null {
  const key = rawLang.trim().toLowerCase().split(/\s+/)[0] ?? '';
  return LANG_ALIASES[key] ?? null;
}

export function getCodeLanguageLabel(lang: string): string {
  return LANG_LABELS[lang] ?? lang.toUpperCase();
}

/** Copie uniquement les nœuds texte et `<span class="hljs-*">` générés par highlight.js dans `target`. */
function appendSafeHighlightedNodes(target: HTMLElement, hljsHtml: string): void {
  const doc = new DOMParser().parseFromString(`<div>${hljsHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return;

  const walk = (src: Node, dst: Node) => {
    for (const child of [...src.childNodes]) {
      if (child.nodeType === 3) {
        dst.appendChild(document.createTextNode(child.nodeValue ?? ''));
      } else if (child.nodeType === 1 && (child as Element).tagName.toLowerCase() === 'span') {
        const cls = ((child as Element).getAttribute('class') ?? '')
          .split(/\s+/)
          .filter((c) => /^hljs-[a-z0-9_-]+$/i.test(c))
          .join(' ');
        const span = document.createElement('span');
        if (cls) span.className = cls;
        walk(child, span);
        dst.appendChild(span);
      } else {
        dst.appendChild(document.createTextNode(child.textContent ?? ''));
      }
    }
  };

  walk(root, target);
}

/**
 * Applique une coloration syntaxique sûre (DOM pur, sans innerHTML brut) à un élément `<code>`.
 * Retourne le langage résolu si coloré, sinon `null` (texte brut conservé).
 */
export function highlightCodeInto(codeEl: HTMLElement, rawLang: string, rawCode: string): string | null {
  const resolved = resolveCodeLanguage(rawLang);
  if (!resolved) {
    codeEl.textContent = rawCode;
    return null;
  }
  try {
    const out = hljs.highlight(rawCode, { language: resolved, ignoreIllegals: true });
    codeEl.className = `hljs language-${resolved}`;
    codeEl.textContent = '';
    appendSafeHighlightedNodes(codeEl, out.value);
    return resolved;
  } catch {
    codeEl.textContent = rawCode;
    return null;
  }
}
