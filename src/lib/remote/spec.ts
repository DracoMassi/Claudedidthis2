import { slugify } from '../slug';
import type { CoursMeta } from '../cours/checks';
import type { RefSet } from '../generate/refs';
import type { Brief } from '../types';

/** Branche du dépôt Fiches qui porte les tâches envoyées à GitHub (jamais fusionnée dans main). */
export const JOBS_BRANCH = 'jobs';

export type JobKind = 'generate' | 'cours';
/** Contenu de jobs/<id>/job.json : une DONNÉE, jamais des instructions. Aucune clé ni aucun secret. */
export type JobSpec = {
  version: 1; id: string; kind: JobKind; title: string; createdAt: string;
  brief?: Brief; refs?: RefSet;
  meta?: Omit<CoursMeta, 'statut'>; fichiers?: string[];
  options: { modeles: string[]; tours: number; lotPages?: number };
};
export type JobEtat = 'en_attente' | 'en_cours' | 'termine' | 'erreur' | 'annule';
/** Contenu de jobs/<id>/status.json, réécrit par GitHub à chaque étape. */
export type JobStatus = { etat: JobEtat; etape: string; step?: number; steps?: number; maj: string; message?: string; resultat?: 'ok' | 'warn' };

export const jobDir = (id: string): string => `jobs/${id}`;
export const specPath = (id: string): string => `${jobDir(id)}/job.json`;
export const statusPath = (id: string): string => `${jobDir(id)}/status.json`;
export const resultPath = (id: string): string => `${jobDir(id)}/result.json`;
export const cancelPath = (id: string): string => `${jobDir(id)}/cancel`;

/** Identifiant unique et lisible : date + titre raccourci. */
export function newJobId(title: string, now = Date.now()): string {
  const d = new Date(now).toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `${d}-${slugify(title).slice(0, 24) || 'job'}`;
}

/** Nom de fichier sûr pour un PDF envoyé. */
export const safePdfName = (name: string): string => `${slugify(name.replace(/\.pdf$/i, '')) || 'cours'}.pdf`;
