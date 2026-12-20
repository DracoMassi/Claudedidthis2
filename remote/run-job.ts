/**
 * Exécute les tâches envoyées par l'appli (branche `jobs` du dépôt Fiches) : génération d'une fiche, ou transcription de PDF de cours.
 * Tourne dans GitHub Actions (voir sequentia-job.yml), avec la clé Gemini en secret du dépôt. Réutilise le code de l'appli :
 * mêmes consignes, mêmes contrôles (schéma, LaTeX, KaTeX). Le contrôle de débordement, qui exige un vrai navigateur,
 * se refait à l'ouverture du brouillon dans Relire.
 *
 * Le contenu de job.json est traité comme une DONNÉE : jamais exécuté, jamais passé à un shell.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { checkMarkdown } from '../src/lib/cours/checks';
import { splitPdf, type Lot } from '../src/lib/cours/chunk';
import { transcribeLot, transcribeRobust } from '../src/lib/cours/transcribe';
import { verifyLot } from '../src/lib/cours/verify';
import { NotFoundError } from '../src/lib/errors';
import { buildBody } from '../src/lib/gemini/client';
import { robustPost, type RobustCfg } from '../src/lib/gemini/robust';
import type { RetryOpts } from '../src/lib/gemini/retry';
import { buildPrompt, splitCourseBatches } from '../src/lib/generate/context';
import { MAX_TOURS, generateFiche, generateMultiPartFiche } from '../src/lib/generate/loop';
import { loadSources } from '../src/lib/generate/sources';
import type { GithubRepo } from '../src/lib/github/repo';
import { renderFiche } from '../src/lib/render/renderFiche';
import type { JobSpec, JobStatus } from '../src/lib/remote/spec';
import { lintLatex } from '../src/lib/schema/lint';
import schema from '../src/lib/schema/schema.json';
import { validateFiche } from '../src/lib/schema/validate';
import type { Db, Draft } from '../src/lib/storage/db';
import { putDraftFrom } from '../src/ui/draftFrom';

class Cancelled extends Error {}

/** Lecture du dépôt de contenu (checkout de main) avec la même interface que GithubRepo pour loadSources. */
class FsRepo {
  root: string;
  constructor(root: string) { this.root = root; }
  async listTree() {
    const out: { path: string; type: 'blob'; sha: string }[] = [];
    const walk = (dir: string) => {
      for (const n of readdirSync(join(this.root, dir))) {
        const p = `${dir}/${n}`;
        if (statSync(join(this.root, p)).isDirectory()) walk(p); else out.push({ path: p, type: 'blob', sha: '-' });
      }
    };
    if (existsSync(join(this.root, 'corpus'))) walk('corpus');
    return out;
  }
  async readFile(path: string) {
    try { return { content: readFileSync(join(this.root, path), 'utf8'), sha: '-' }; } catch { throw new NotFoundError(path); }
  }
}
const memDb = () => { const m = new Map<string, unknown>(); return { get: async (k: string) => m.get(k), put: async (k: string, v: unknown) => { m.set(k, v); } } as unknown as Db; };

export type RunOpts = {
  /** Checkout de la branche par défaut (charte, schéma, corpus). */
  contentDir: string;
  /** Dossier de la tâche : <checkout de la branche jobs>/jobs/<id>. */
  jobDir: string;
  key: string;
  fetchImpl?: typeof fetch;
  retry?: Partial<RetryOpts>;
  /** Appelé après chaque mise à jour de status.json (commit + push dans le vrai runner). */
  publish?: (message: string) => void;
};

const describe = (e: unknown) => (e instanceof Error ? `${e.name} : ${e.message}` : String(e));
const write = (dir: string, name: string, data: unknown) => writeFileSync(join(dir, name), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`);

export async function runJob(o: RunOpts): Promise<JobStatus> {
  const spec = JSON.parse(readFileSync(join(o.jobDir, 'job.json'), 'utf8')) as JobSpec;
  let last: JobStatus = { etat: 'en_attente', etape: '', maj: '' };
  const status = (p: Pick<JobStatus, 'etat' | 'etape'> & Partial<JobStatus>): JobStatus => {
    last = { maj: new Date().toISOString(), ...p };
    write(o.jobDir, 'status.json', last);
    o.publish?.(`${spec.title} : ${p.etape}`);
    return last;
  };
  const cancelled = () => existsSync(join(o.jobDir, 'cancel'));
  const models = spec.options?.modeles?.length ? spec.options.modeles : ['gemini-3.8-flash'];

  try {
    if (spec.version !== 1 || (spec.kind !== 'generate' && spec.kind !== 'cours')) throw new Error('job.json non reconnu');
    status({ etat: 'en_cours', etape: 'Démarrage sur GitHub…', step: 1, steps: 3 });

    if (spec.kind === 'generate') {
      const brief = spec.brief;
      if (!brief) throw new Error('job.json : brief manquant');
      status({ etat: 'en_cours', etape: 'Lecture du dépôt : charte, exemples et cours…', step: 1, steps: 3 });
      const src = await loadSources(new FsRepo(o.contentDir) as unknown as GithubRepo, memDb(), brief);
      const allowMultiPart = brief.format !== 'post'
        && (brief.densite === 'exhaustif' || ((brief.source_cours?.length ?? 0) > 0 && brief.densite !== 'synthese'));
      const batches = allowMultiPart ? splitCourseBatches(src.sections, 18_000) : [];
      const maxTours = Math.min(MAX_TOURS, spec.options?.tours || MAX_TOURS);
      let annule = false; // generateFiche garde toute erreur du modèle comme résultat : on mémorise l'annulation à part
      let result;
      if (batches.length > 1) {
        let currentPart = 1;
        let systemForDeps = '';
        let partTour = 0;
        result = await generateMultiPartFiche(
          brief,
          batches,
          (batch, part, partBrief) => {
            const p = buildPrompt({ charte: src.charte, schema: schema as object, examples: src.examples, sections: batch, brief: partBrief, refs: spec.refs, part });
            systemForDeps = p.system;
            return p;
          },
          {
            llm: async (messages) => {
              if (cancelled()) { annule = true; throw new Cancelled(); }
              status({ etat: 'en_cours', etape: `Partie ${currentPart}/${batches.length} · Tour ${++partTour} sur ${maxTours} : envoi à Gemini (${models[0]})`, step: 2, steps: 3 });
              return (await robustPost({ key: o.key, models, fetchImpl: o.fetchImpl, retry: o.retry }, buildBody(systemForDeps, messages))).text;
            },
            validate: validateFiche,
            lint: lintLatex,
            render: (f) => ({ katexErrors: renderFiche(document.createElement('div'), f).katexErrors, overflow: [] }),
          },
          {
            maxTours,
            onPart: (idx) => { currentPart = idx; partTour = 0; },
          },
        );
      } else {
        const prompt = buildPrompt({ charte: src.charte, schema: schema as object, examples: src.examples, sections: src.sections, brief, refs: spec.refs });
        let tour = 0;
        result = await generateFiche(brief, prompt, {
          llm: async (messages) => {
            if (cancelled()) { annule = true; throw new Cancelled(); }
            status({ etat: 'en_cours', etape: `Tour ${++tour} sur ${MAX_TOURS} : envoi à Gemini (${models[0]})`, step: 2, steps: 3 });
            return (await robustPost({ key: o.key, models, fetchImpl: o.fetchImpl, retry: o.retry }, buildBody(prompt.system, messages))).text;
          },
          validate: validateFiche,
          lint: lintLatex,
          render: (f) => ({ katexErrors: renderFiche(document.createElement('div'), f).katexErrors, overflow: [] }),
        }, maxTours);
      }
      if (annule) throw new Cancelled();
      let draft: Draft | undefined;
      await putDraftFrom({ putDraft: async (d: Draft) => { draft = d; } } as unknown as Db, brief, result);
      write(o.jobDir, 'result.json', draft);
      if (result.error) return status({ etat: 'erreur', etape: 'Échec', message: describe(result.error) });
      return status({
        etat: 'termine', etape: 'Terminé', step: 3, steps: 3, resultat: result.ok ? 'ok' : 'warn',
        message: result.ok ? `Brouillon prêt après ${result.tours} tour${result.tours > 1 ? 's' : ''}` : 'Brouillon prêt, mais des contrôles restent à corriger (le débordement se vérifie dans Relire)',
      });
    }

    // transcription de PDF
    const dossier = join(o.jobDir, 'cours');
    const pdfs = existsSync(dossier) ? readdirSync(dossier).filter((n) => /\.pdf$/i.test(n)).sort() : [];
    if (!pdfs.length) throw new Error('aucun PDF dans la tâche');
    const lots: Lot[] = [];
    let offset = 0;
    for (const n of pdfs) {
      const copie = new Uint8Array(readFileSync(join(dossier, n))); // copie propre (pas le tampon partagé de Buffer)
      const parts = await splitPdf(copie.buffer as ArrayBuffer, spec.options?.lotPages || 5);
      for (const p of parts) lots.push({ ...p, index: lots.length, fromPage: p.fromPage + offset, toPage: p.toPage + offset });
      offset += parts.length ? parts[parts.length - 1].toPage : 0;
    }
    const cfg: RobustCfg = { key: o.key, models, fetchImpl: o.fetchImpl, retry: o.retry };
    const textes: string[] = [];
    const etats: { index: number; state: string; notes: string[] }[] = [];
    for (const [i, lot] of lots.entries()) {
      if (cancelled()) throw new Cancelled();
      status({ etat: 'en_cours', etape: `Lot ${i + 1} sur ${lots.length} : transcription par Gemini`, step: 2, steps: 3 });
      const md = await transcribeLot(lot, { llm: (l) => transcribeRobust({ cfg, lot: l }) });
      const chk = await verifyLot(lot, md, { extractText: async () => null });
      textes.push(md);
      etats.push({ index: i, state: chk.state, notes: chk.notes });
    }
    const md = textes.join('\n\n');
    write(o.jobDir, 'result.md', `${md}\n`);
    write(o.jobDir, 'result.json', { meta: spec.meta, md, problems: checkMarkdown(md), lots: etats });
    const suspects = etats.filter((e) => e.state !== 'ok').length;
    return status({ etat: 'termine', etape: 'Terminé', step: 3, steps: 3, resultat: suspects ? 'warn' : 'ok', message: suspects ? `Transcription terminée, ${suspects} lot${suspects > 1 ? 's' : ''} à contrôler` : 'Transcription terminée' });
  } catch (e) {
    if (e instanceof Cancelled) return status({ etat: 'annule', etape: 'Annulé', message: 'Annulé à ta demande' });
    return status({ etat: 'erreur', etape: 'Échec', message: describe(e) });
  }
}

/** Valide, commit et pousse ce qui a changé dans le checkout de la branche jobs, avec reprise si la branche a bougé. */
function gitPublish(root: string, message: string): void {
  const git = (...a: string[]) => execFileSync('git', a, { cwd: root, stdio: 'pipe' });
  git('add', '-A', 'jobs');
  try { git('commit', '-m', message); } catch { return; } // rien de nouveau
  for (let i = 0; i < 4; i++) {
    try { git('pull', '--rebase', 'origin', 'jobs'); git('push', 'origin', 'HEAD:jobs'); return; } catch { /* nouvelle tentative */ }
  }
}

async function main(): Promise<void> {
  const arg = (n: string) => process.argv[process.argv.indexOf(n) + 1];
  const contentDir = arg('--content');
  const jobsRoot = arg('--jobs');
  const key = process.env.GEMINI_API_KEY ?? '';
  if (!contentDir || !jobsRoot || !key) throw new Error('usage : run-job.ts --content <dir> --jobs <dir> (GEMINI_API_KEY requis)');
  const dom = new JSDOM('');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, DOMParser: dom.window.DOMParser, XMLSerializer: dom.window.XMLSerializer });
  const dir = join(jobsRoot, 'jobs');
  if (!existsSync(dir)) return;
  for (const id of readdirSync(dir).sort()) {
    const jobDir = join(dir, id);
    if (!existsSync(join(jobDir, 'job.json'))) continue;
    const sp = join(jobDir, 'status.json');
    if (existsSync(sp)) {
      const etat = (JSON.parse(readFileSync(sp, 'utf8')) as JobStatus).etat;
      if (etat !== 'en_attente' && etat !== 'en_cours') continue; // déjà traitée
    }
    mkdirSync(jobDir, { recursive: true });
    await runJob({ contentDir, jobDir, key, publish: (m) => gitPublish(jobsRoot, m) });
    gitPublish(jobsRoot, `${id} : terminé`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(describe(e)); process.exit(1); });
}
