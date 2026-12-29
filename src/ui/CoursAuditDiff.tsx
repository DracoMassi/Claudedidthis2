import { diffLines, diffWordsWithSpace } from 'diff';
import { useMemo, useState } from 'react';

export type AuditStatusKind = 'corrected' | 'partial' | 'failed' | 'clean';

export type DiffToken = {
  kind: 'same' | 'add' | 'del';
  text: string;
};

export type DiffLine = {
  kind: 'same' | 'add' | 'del' | 'sep';
  text: string;
  tokens?: DiffToken[];
};

const CONTEXT_LINES = 2;

function splitChunkLines(chunk: string): string[] {
  const normalized = chunk.replace(/\r\n/g, '\n');
  const parts = normalized.split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

function buildWordPairTokens(delLine: string, addLine: string): { delTokens: DiffToken[]; addTokens: DiffToken[] } {
  const parts = diffWordsWithSpace(delLine, addLine);
  const delTokens: DiffToken[] = [];
  const addTokens: DiffToken[] = [];
  for (const part of parts) {
    if (part.added) {
      addTokens.push({ kind: 'add', text: part.value });
    } else if (part.removed) {
      delTokens.push({ kind: 'del', text: part.value });
    } else {
      delTokens.push({ kind: 'same', text: part.value });
      addTokens.push({ kind: 'same', text: part.value });
    }
  }
  return { delTokens, addTokens };
}

/**
 * Calcule un diff ligne à ligne + mise en évidence mot/symbole via `diff` (jsdiff)
 * entre deux versions d'un cours Markdown, avec repliement des longs passages inchangés.
 */
export function computeSimpleLineDiff(before: string, after: string): {
  lines: DiffLine[];
  added: number;
  removed: number;
  changed: boolean;
} {
  if (before === after) {
    return { lines: [], added: 0, removed: 0, changed: false };
  }

  const rawChanges = diffLines(before.replace(/\r\n/g, '\n'), after.replace(/\r\n/g, '\n'));
  const expanded: DiffLine[] = [];
  let added = 0;
  let removed = 0;

  for (let i = 0; i < rawChanges.length; i++) {
    const cur = rawChanges[i];
    const next = rawChanges[i + 1];

    if (cur.removed && next?.added) {
      const delLines = splitChunkLines(cur.value);
      const addLines = splitChunkLines(next.value);
      const pairCount = Math.min(delLines.length, addLines.length);

      for (let k = 0; k < delLines.length; k++) {
        removed++;
        if (k < pairCount) {
          const { delTokens } = buildWordPairTokens(delLines[k], addLines[k]);
          expanded.push({ kind: 'del', text: delLines[k], tokens: delTokens });
        } else {
          expanded.push({ kind: 'del', text: delLines[k] });
        }
      }
      for (let k = 0; k < addLines.length; k++) {
        added++;
        if (k < pairCount) {
          const { addTokens } = buildWordPairTokens(delLines[k], addLines[k]);
          expanded.push({ kind: 'add', text: addLines[k], tokens: addTokens });
        } else {
          expanded.push({ kind: 'add', text: addLines[k] });
        }
      }
      i++;
      continue;
    }

    const lines = splitChunkLines(cur.value);
    if (cur.added) {
      for (const text of lines) {
        added++;
        expanded.push({ kind: 'add', text });
      }
    } else if (cur.removed) {
      for (const text of lines) {
        removed++;
        expanded.push({ kind: 'del', text });
      }
    } else {
      for (const text of lines) {
        expanded.push({ kind: 'same', text });
      }
    }
  }

  // Ne garde qu'un petit contexte de 2 lignes autour de chaque modification.
  const keep = new Uint8Array(expanded.length);
  for (let i = 0; i < expanded.length; i++) {
    if (expanded[i].kind === 'add' || expanded[i].kind === 'del') {
      const s = Math.max(0, i - CONTEXT_LINES);
      const e = Math.min(expanded.length - 1, i + CONTEXT_LINES);
      for (let j = s; j <= e; j++) keep[j] = 1;
    }
  }

  const out: DiffLine[] = [];
  let skipping = false;
  for (let i = 0; i < expanded.length; i++) {
    if (keep[i]) {
      out.push(expanded[i]);
      skipping = false;
    } else if (!skipping) {
      out.push({ kind: 'sep', text: '…' });
      skipping = true;
    }
  }

  return { lines: out, added, removed, changed: added > 0 || removed > 0 };
}

const STATUS_LABEL: Record<AuditStatusKind, string> = {
  corrected: 'Corrigé',
  partial: 'Partiel',
  failed: 'Échec',
  clean: 'Contrôlé',
};

export function CoursAuditDiff({
  status,
  note,
  beforeMd,
  afterMd,
  busy,
  onRerunAudit,
  onRestoreBefore,
}: {
  status: AuditStatusKind | null;
  note?: string;
  beforeMd: string | null;
  afterMd: string;
  busy?: boolean;
  onRerunAudit?: () => void;
  onRestoreBefore?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const diff = useMemo(
    () => (beforeMd && beforeMd !== afterMd ? computeSimpleLineDiff(beforeMd, afterMd) : null),
    [beforeMd, afterMd],
  );

  if (!status && !diff && !note) return null;

  const badgeKind: AuditStatusKind = status ?? (diff?.changed ? 'corrected' : 'clean');

  return (
    <div className="cours-audit-card" data-status={badgeKind} role="region" aria-label="Résultat de l’audit du cours">
      <div className="cours-audit-head">
        <span className={`cours-audit-badge is-${badgeKind}`}>{STATUS_LABEL[badgeKind]}</span>
        <span className="cours-audit-summary">
          {note || (diff?.changed ? 'Modifications prêtes à relire avant enregistrement.' : 'Aucune anomalie détectée.')}
        </span>
        {diff?.changed && (
          <span className="cours-audit-stats tabular" aria-label={`${diff.added} ajouts, ${diff.removed} suppressions`}>
            <span className="is-add">+{diff.added}</span>
            <span className="is-del">−{diff.removed}</span>
          </span>
        )}
      </div>
      <div className="cours-audit-actions">
        {diff?.changed && (
          <button
            type="button"
            className="btn ghost expert-mini-btn"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? 'Masquer Avant / Après' : 'Voir Avant / Après'}
          </button>
        )}
        {diff?.changed && onRestoreBefore && (
          <button type="button" className="btn ghost expert-mini-btn" onClick={onRestoreBefore}>
            Restaurer Avant
          </button>
        )}
        {onRerunAudit && (
          <button
            type="button"
            className="btn ghost expert-mini-btn"
            disabled={busy}
            onClick={onRerunAudit}
          >
            {busy ? 'Audit visuel…' : 'Relancer l’audit visuel'}
          </button>
        )}
      </div>
      {expanded && diff?.changed && (
        <div className="cours-audit-diff" role="region" aria-label="Diff Avant / Après">
          {diff.lines.slice(0, 260).map((line, idx) => (
            <div key={idx} className={`cours-diff-line is-${line.kind}`}>
              <span className="cours-diff-sign" aria-hidden="true">
                {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : line.kind === 'sep' ? '⋮' : ' '}
              </span>
              <span className="cours-diff-text">
                {line.tokens
                  ? line.tokens.map((tok, ti) =>
                    tok.kind === 'same' ? (
                      <span key={ti}>{tok.text}</span>
                    ) : (
                      <mark key={ti} className={`cours-diff-tok is-${tok.kind}`}>{tok.text}</mark>
                    ),
                  )
                  : (line.text || ' ')}
              </span>
            </div>
          ))}
          {diff.lines.length > 260 && (
            <div className="cours-diff-more muted">
              … {diff.lines.length - 260} lignes supplémentaires modifiées.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
