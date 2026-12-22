import type { Job } from '../lib/jobs/store';
import { StatusBadge } from './status';
import { useNow } from './useJobs';

const fmt = (sec: number) => (sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, '0')} s`);

const DEFAULT_STATIONS: Record<Job['kind'], string[]> = {
  generate: ['Rédaction', 'Reprise', 'Contrôle', 'Finalisation'],
  cours: ['Lot 1', 'Lot 2', 'Lot 3', 'Lot 4'],
  remote: ['Envoi', 'File GitHub', 'Exécution', 'Import'],
};

function stationLabelFor(job: Job, index: number, total: number): string {
  if (job.stations && job.stations[index]) return job.stations[index];
  if (job.kind === 'cours') return `Lot ${index + 1}`;
  if (job.kind === 'generate' && total === 4) return DEFAULT_STATIONS.generate[index];
  if (job.kind === 'remote' && total === 4) return DEFAULT_STATIONS.remote[index];
  if (index === 0) return 'Départ';
  if (index === total - 1) return 'Arrivée';
  return `Étape ${index + 1}`;
}

/**
 * Progression façon ligne de métro parisien : épine schématique, stations typées,
 * rame animée vers la station courante et ruban live de 3 lignes issu du streaming Gemini.
 */
export default function LiveProgress({ job, onResume, onCancel }: { job: Job; onResume?: () => void; onCancel?: () => void }) {
  const active = job.state === 'running' || job.state === 'waiting';
  const now = useNow(active);
  const since = Math.max(0, Math.round((now - job.since) / 1000));
  const totalSec = Math.max(0, Math.round((now - job.startedAt) / 1000));
  const waiting = job.state === 'waiting';
  const unit = { generate: 'Tour', cours: 'Lot', remote: 'Étape' }[job.kind];
  const left = waiting && job.resumeAt ? Math.max(0, Math.ceil((job.resumeAt - now) / 1000)) : 0;

  const totalStations = Math.max(2, Math.min(job.steps || 4, 8));
  const mappedCurrent = job.steps > 0
    ? Math.max(0, Math.min(totalStations, Math.round((job.step / job.steps) * totalStations)))
    : 1;
  const activeIdx = Math.max(0, Math.min(totalStations - 1, mappedCurrent - 1));
  const linePct = totalStations > 1 ? Math.round((activeIdx / (totalStations - 1)) * 100) : 0;
  const showAllLabels = totalStations <= 5;
  const lines = (job.streamLines ?? []).slice(-3);

  return (
    <div className="liveprog metro-wrap" data-ui="metro-progress" data-waiting={waiting || undefined}>
      <div className="liveprog-head">
        <StatusBadge state={waiting ? 'retry' : 'running'}>{waiting ? 'En attente' : 'En cours'}</StatusBadge>
        <b role="status" aria-live="polite">{job.message}</b>
      </div>

      <div
        className="metro-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={job.steps || totalStations}
        aria-valuenow={job.step}
        aria-label={`${unit} ${job.step} sur ${job.steps}`}
      >
        <div className="metro-spine" aria-hidden="true">
          <span className="metro-fill" style={{ width: `${linePct}%` }} />
          {!waiting && active && (
            <span className="metro-train" style={{ left: `${linePct}%` }} />
          )}
        </div>
        <ol className="metro-stations">
          {Array.from({ length: totalStations }, (_, i) => {
            const state = i < activeIdx ? 'done' : i === activeIdx ? (waiting ? 'wait' : 'now') : 'todo';
            const label = stationLabelFor(job, i, totalStations);
            const showLabel = showAllLabels || i === 0 || i === activeIdx || i === totalStations - 1;
            return (
              <li key={i} className="metro-station" data-s={state}>
                <span className="metro-dot" aria-hidden="true" />
                {showLabel && <span className="metro-label">{label}</span>}
              </li>
            );
          })}
        </ol>
      </div>

      {lines.length > 0 && (
        <div className="metro-stream" aria-label="Aperçu en direct de la rédaction">
          {lines.map((line, i) => {
            const isLast = i === lines.length - 1;
            const depth = lines.length - 1 - i;
            return (
              <div
                key={`${i}-${line.slice(0, 16)}`}
                className="metro-stream-line"
                data-depth={depth}
              >
                <span className="metro-stream-text">{line}</span>
                {isLast && active && !waiting && <span className="metro-caret" aria-hidden="true" />}
              </div>
            );
          })}
        </div>
      )}

      <small className="liveprog-time" aria-hidden="true">
        {job.step > 0 ? `${unit} ${job.step} sur ${job.steps} · ` : ''}étape en cours depuis {fmt(since)} · total {fmt(totalSec)}
        {waiting ? ` · reprise dans ${fmt(left)}` : ''}
        {!waiting && job.kind !== 'remote' && since >= 45 ? ' · Gemini met du temps à répondre, la requête est toujours en cours' : ''}
      </small>

      {waiting && (onResume || onCancel) && (
        <div className="toolbar" style={{ marginTop: 8, marginBottom: 0 }}>
          {onResume && <button type="button" className="btn" onClick={onResume}>Reprendre maintenant</button>}
          {onCancel && <button type="button" onClick={onCancel}>Annuler la reprise</button>}
        </div>
      )}
    </div>
  );
}
