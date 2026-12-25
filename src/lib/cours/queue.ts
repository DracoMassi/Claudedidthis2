import { BlockedError, NetworkError, RateLimitError, TruncatedError } from '../errors';
import { fromBase64, toBase64 } from '../bytes';
import type { Db } from '../storage/db';
import { splitPdf, type Lot } from './chunk';
import { normalizeSinglePageMarker } from './transcribe';
import { checkPageMarkers, findEmptyPages, splitByPage, type LotCheck } from './verify';

type StoredLot = { index: number; fromPage: number; toPage: number; mime?: string; b64: string };
export type LotStatus = {
  state: 'pending' | 'ok' | 'suspect' | 'failed';
  coverage?: number; missing?: number[]; notes?: string[];
  /** Le lot a été redécoupé page par page après une réponse tronquée ou des pages manquantes/vides/décalées. */
  split?: boolean;
};
export type LotInfo = LotStatus & { index: number; fromPage: number; toPage: number };
export type Verify = (lot: Lot, md: string) => Promise<LotCheck>;
/** Événement de progression : un lot commence (`start`) ou vient d'être traité (`done`, avec son verdict). */
export type QueueProgress = { index: number; total: number; phase: 'start' | 'done'; state?: LotStatus['state'] };
type State = {
  lots: StoredLot[];
  results: string[];
  next: number;
  status?: LotStatus[];
  finalMd?: string;
  finalBeforeMd?: string;
  finalAuditNote?: string;
  finalAuditStatus?: 'corrected' | 'partial' | 'failed';
};
const key = (id: string) => `import:${id}`;
const INDEX = 'import:index';

const isPdf = (l: { mime?: string }) => !l.mime || l.mime.includes('pdf');
const placeholder = (l: StoredLot) => `<!-- page ${l.fromPage} -->\n[lot non transcrit : pages ${l.fromPage} à ${l.toPage}]`;
const singlePagePlaceholder = (p: number) => `<!-- page ${p} -->\n[page ${p} non transcrite]`;

/** File d'import reprenable : la progression, les lots et le verdict de chaque lot sont enregistrés après chaque lot. */
export class ImportQueue {
  private db: Db;
  private transcribe: (lot: Lot) => Promise<string>;
  private verify?: Verify;
  constructor(db: Db, transcribe: (lot: Lot) => Promise<string>, verify?: Verify) { this.db = db; this.transcribe = transcribe; this.verify = verify; }

  private async load(id: string): Promise<State> {
    const st = (await this.db.get(key(id))) as State | undefined;
    if (!st) throw new Error(`Import inconnu : ${id}`);
    return st;
  }
  private save(id: string, st: State): Promise<void> { return this.db.put(key(id), st); }
  async ids(): Promise<string[]> { return ((await this.db.get(INDEX)) as string[] | undefined) ?? []; }

  async enqueue(id: string, lots: Lot[]): Promise<void> {
    const st: State = {
      lots: lots.map((l) => ({ index: l.index, fromPage: l.fromPage, toPage: l.toPage, mime: l.mime, b64: toBase64(l.data) })),
      results: lots.map(() => ''), next: 0, status: lots.map(() => ({ state: 'pending' })),
    };
    await this.save(id, st);
    const ids = await this.ids();
    if (!ids.includes(id)) await this.db.put(INDEX, [...ids, id]);
  }

  private toLot(s: StoredLot): Lot { return { index: s.index, fromPage: s.fromPage, toPage: s.toPage, mime: s.mime, data: fromBase64(s.b64) }; }

  /** Transcrit un lot page par page en isolant chaque échec (quota/réseau remontent toujours). */
  private async transcribePagesIndividually(
    lot: Lot,
    keepByPage?: Map<number, string>,
  ): Promise<{ md: string; failedPages: number[]; okCount: number }> {
    const buf = lot.data.buffer.slice(lot.data.byteOffset, lot.data.byteOffset + lot.data.byteLength) as ArrayBuffer;
    const singles = await splitPdf(buf, 1);
    const parts: string[] = [];
    const failedPages: number[] = [];
    let okCount = 0;

    for (const p of singles) {
      const pageNum = lot.fromPage + p.fromPage - 1;
      const existing = keepByPage?.get(pageNum);
      if (existing !== undefined) {
        parts.push(normalizeSinglePageMarker(existing, pageNum));
        okCount++;
        continue;
      }
      try {
        const raw = await this.transcribe({ ...p, index: lot.index, fromPage: pageNum, toPage: pageNum });
        parts.push(normalizeSinglePageMarker(raw, pageNum));
        okCount++;
      } catch (e) {
        if (e instanceof TruncatedError || e instanceof BlockedError) {
          failedPages.push(pageNum);
          parts.push(singlePagePlaceholder(pageNum));
          continue;
        }
        throw e;
      }
    }
    return { md: parts.join('\n\n'), failedPages, okCount };
  }

  /** Transcrit un lot, le contrôle, et enregistre résultat + verdict. Quota ou réseau : l'erreur remonte. */
  private async process(st: State, i: number): Promise<void> {
    const s = st.lots[i];
    const lot = this.toLot(s);
    st.status ??= [];
    let md: string;
    let split = false;
    let failedPages: number[] = [];
    try {
      try {
        md = await this.transcribe(lot);
      } catch (e) {
        // Réponse coupée : on retranscrit page par page plutôt que d'accepter un texte incomplet.
        if (!(e instanceof TruncatedError) || lot.toPage <= lot.fromPage || !isPdf(lot)) throw e;
        const rec = await this.transcribePagesIndividually(lot);
        if (rec.okCount === 0) throw e;
        md = rec.md;
        failedPages = rec.failedPages;
        split = true;
      }
    } catch (e) {
      if (e instanceof TruncatedError || e instanceof BlockedError) {
        st.results[i] = placeholder(s);
        st.status[i] = { state: 'failed', notes: [e instanceof BlockedError ? `Contenu refusé par Gemini (${e.reason})` : 'Réponse tronquée : réduis le nombre de pages par lot dans Réglages'] };
        return;
      }
      throw e;
    }

    if (lot.fromPage === lot.toPage && md.trim()) {
      md = normalizeSinglePageMarker(md, lot.fromPage);
    }

    let chk: LotCheck = { state: 'ok', missing: [], weak: [], notes: [] };
    if (this.verify) {
      try { chk = await this.verify(lot, md); } catch { chk = { state: 'ok', missing: [], weak: [], notes: ['Contrôle automatique impossible'] }; }
    }

    // Reprise automatique page par page si un lot PDF multi-pages a sauté, vidé ou décalé des pages.
    if (!split && lot.toPage > lot.fromPage && isPdf(lot)) {
      const markers = checkPageMarkers(md, lot);
      const emptyPages = chk.empty ?? findEmptyPages(md, lot);
      const hasShiftedNumbering = markers.unexpected.length > 0 || markers.duplicated.length > 0 || !markers.ordered;
      const needsRecovery = hasShiftedNumbering || markers.missing.length > 0 || emptyPages.length > 0;
      if (needsRecovery) {
        let keepByPage: Map<number, string> | undefined;
        if (!hasShiftedNumbering) {
          const badSet = new Set([...markers.missing, ...emptyPages]);
          const byPage = splitByPage(md);
          keepByPage = new Map();
          for (let p = lot.fromPage; p <= lot.toPage; p++) {
            const seg = byPage.get(p);
            if (!badSet.has(p) && seg !== undefined) keepByPage.set(p, seg);
          }
        }
        try {
          const rec = await this.transcribePagesIndividually(lot, keepByPage);
          if (rec.okCount > 0) {
            md = rec.md;
            failedPages = rec.failedPages;
            split = true;
            if (this.verify) {
              try { chk = await this.verify(lot, md); } catch { /* conserve le dernier contrôle */ }
            }
          }
        } catch (e) {
          if (e instanceof RateLimitError || e instanceof NetworkError) throw e;
          // Si le fichier n'est pas découpable (ex. PDF invalide), on conserve le résultat initial marqué suspect.
        }
      }
    }

    const extraNotes = failedPages.length
      ? [`Page ${failedPages.join(', ')} non transcrite après découpage automatique`]
      : [];
    const finalState: LotStatus['state'] = failedPages.length ? 'suspect' : chk.state;
    st.results[i] = md;
    st.status[i] = {
      state: finalState,
      coverage: chk.coverage,
      missing: chk.missing,
      notes: [...(chk.notes ?? []), ...extraNotes],
      ...(split ? { split: true } : {}),
    };
  }

  /** Traite les lots restants. Quota ou réseau : s'arrête avec 'paused' sans perdre ce qui est fait. */
  async run(id: string, onProgress?: (p: QueueProgress) => void): Promise<'done' | 'paused'> {
    const st = await this.load(id);
    for (let i = st.next; i < st.lots.length; i++) {
      onProgress?.({ index: i, total: st.lots.length, phase: 'start' });
      try {
        await this.process(st, i);
      } catch (e) {
        if (e instanceof RateLimitError || e instanceof NetworkError) return 'paused';
        throw e;
      }
      st.next = i + 1;
      await this.save(id, st);
      onProgress?.({ index: i, total: st.lots.length, phase: 'done', state: st.status?.[i]?.state });
    }
    return 'done';
  }

  /** Relance un seul lot déjà traité (suspect ou en échec) ; les erreurs de quota et de réseau remontent à l'appelant. */
  async rerun(id: string, i: number, onProgress?: (p: QueueProgress) => void): Promise<LotStatus> {
    const st = await this.load(id);
    if (i < 0 || i >= st.next) throw new Error(`Lot ${i} pas encore traité`);
    onProgress?.({ index: i, total: st.lots.length, phase: 'start' });
    await this.process(st, i);
    st.finalMd = undefined;
    st.finalBeforeMd = undefined;
    st.finalAuditNote = undefined;
    await this.save(id, st);
    return st.status?.[i] ?? { state: 'ok' };
  }

  /** Import déjà transcrit ailleurs (tâche GitHub) : prêt à relire, sans lot à traiter. */
  async importDone(id: string, md: string): Promise<void> {
    await this.save(id, { lots: [{ index: 0, fromPage: 1, toPage: 1, b64: '' }], results: [md], next: 1, status: [{ state: 'ok' }] });
    const ids = await this.ids();
    if (!ids.includes(id)) await this.db.put(INDEX, [...ids, id]);
  }

  /** Enregistre le Markdown final auto-corrigé après contrôle du rendu par Gemini. */
  async saveFinalResult(
    id: string,
    finalMd: string,
    meta?: { beforeMd?: string; note?: string; status?: 'corrected' | 'partial' | 'failed' },
  ): Promise<void> {
    const st = await this.load(id);
    st.finalMd = finalMd;
    if (meta?.beforeMd !== undefined) st.finalBeforeMd = meta.beforeMd;
    if (meta?.note !== undefined) st.finalAuditNote = meta.note;
    if (meta?.status !== undefined) st.finalAuditStatus = meta.status;
    await this.save(id, st);
  }

  /** Retourne les informations de contrôle/auto-correction IA effectuées avant ouverture dans Relire. */
  async finalAuditInfo(id: string): Promise<{
    audited: boolean;
    beforeMd?: string;
    note?: string;
    status?: 'corrected' | 'partial' | 'failed';
  }> {
    const st = await this.load(id);
    return {
      audited: Boolean(st.finalMd || st.finalAuditNote),
      beforeMd: st.finalBeforeMd,
      note: st.finalAuditNote,
      status: st.finalAuditStatus,
    };
  }

  async progress(id: string): Promise<{ done: number; total: number }> {
    const st = await this.load(id);
    return { done: st.next, total: st.lots.length };
  }
  /** État de chaque lot : en attente, lu et vérifié, suspect, ou en échec. */
  async lotInfos(id: string): Promise<LotInfo[]> {
    const st = await this.load(id);
    return st.lots.map((l, i) => ({
      index: l.index, fromPage: l.fromPage, toPage: l.toPage,
      ...(i >= st.next ? { state: 'pending' as const } : (st.status?.[i] ?? { state: 'ok' as const })),
    }));
  }
  async lots(id: string): Promise<Lot[]> {
    const st = await this.load(id);
    return st.lots.map((l) => this.toLot(l));
  }
  async markdown(id: string): Promise<string> {
    const st = await this.load(id);
    return st.finalMd ?? st.results.slice(0, st.next).join('\n\n');
  }
  async remove(id: string): Promise<void> {
    await this.db.put(key(id), undefined);
    await this.db.put(INDEX, (await this.ids()).filter((x) => x !== id));
  }
}
