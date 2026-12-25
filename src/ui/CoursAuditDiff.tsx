import { useMemo, useState } from 'react';

export type AuditStatusKind = 'corrected' | 'partial' | 'failed' | 'clean';

export type DiffLine = {
  kind: 'same' | 'add' | 'del';
  text: string;
};

/**
 * Calcule un diff ligne à ligne lisible et rapide (sans dépendance externe) entre deux versions d'un cours Markdown.
 * Garde un petit contexte autour des zones modifiées pour que l'aperçu Avant / Après reste digeste.
 */
export function computeSimpleLineDiff(before: string, after: string): {
  lines: DiffLine[];
  added: number;
  removed: number;
  changed: boolean;
} {
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');

  if (before === after) {
    return { lines: [], added: 0, removed: 0, changed: false };
  }

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;

  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const out: DiffLine[] = [];
  let added = 0;
  let removed = 0;

  if (start > 0) {
    const ctxStart = Math.max(0, start - 2);
    for (let i = ctxStart; i < start; i++) out.push({ kind: 'same', text: a[i] });
  }

  // Fenêtre LCS bornée pour éviter tout ralentissement sur un très long cours
  const MAX_LCS = 160;
  if (midA.length <= MAX_LCS && midB.length <= MAX_LCS) {
    const n = midA.length;
    const m = midB.length;
    const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        out.push({ kind: 'same', text: midA[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.push({ kind: 'del', text: midA[i] });
        removed++;
        i++;
      } else {
        out.push({ kind: 'add', text: midB[j] });
        added++;
        j++;
      }
    }
    while (i < n) {
      out.push({ kind: 'del', text: midA[i++] });
      removed++;
    }
    while (j < m) {
      out.push({ kind: 'add', text: midB[j++] });
      added++;
    }
  } else {
    for (const line of midA) {
      out.push({ kind: 'del', text: line });
      removed++;
    }
    for (const line of midB) {
      out.push({ kind: 'add', text: line });
      added++;
    }
  }

  if (endA + 1 < a.length) {
    const ctxEnd = Math.min(a.length, endA + 3);
    for (let i = endA + 1; i < ctxEnd; i++) out.push({ kind: 'same', text: a[i] });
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
          {diff.lines.slice(0, 240).map((line, idx) => (
            <div key={idx} className={`cours-diff-line is-${line.kind}`}>
              <span className="cours-diff-sign" aria-hidden="true">
                {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}
              </span>
              <span className="cours-diff-text">{line.text || ' '}</span>
            </div>
          ))}
          {diff.lines.length > 240 && (
            <div className="cours-diff-more muted">
              … {diff.lines.length - 240} lignes supplémentaires modifiées.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
