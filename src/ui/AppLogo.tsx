import { sanitizeLogoDataUrl } from '../lib/render/layout';
import type { AppLogoConfig } from '../lib/storage/settings';

const MONOGRAM_PATHS: Record<AppLogoConfig['monogramme'], string> = {
  sigma: 'M18 5H7l6 7-6 7h11',
  etoile: 'M12 3l2.6 5.9L21 9.8l-4.6 4.4 1.2 6.3L12 17.4 6.4 20.5l1.2-6.3L3 9.8l6.4-.9L12 3z',
  cahier: 'M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6V4zm0 4h13M9 4v16',
  infini: 'M8.5 16a4 4 0 1 1 2.9-6.8l1.2 1.6 1.2-1.6A4 4 0 1 1 15.5 16a4 4 0 0 1-2.9-1.2L12 14l-.6.8A4 4 0 0 1 8.5 16z',
};

export const DEFAULT_BRAND_LOGO_SRC = '/assets/aistudio/Sequentia_167cd80c.png';

export default function AppLogo({ config }: { config: AppLogoConfig }) {
  const size = Math.max(18, Math.min(42, Number(config.taille) || 24));
  const rawText = (config.texte || '').trim();
  const label = rawText || 'sequentia';
  const styleClass = `logo app-logo-wrap app-logo-style-${config.style}`;
  const cleanRaw = sanitizeLogoDataUrl(config.imageDataUrl);
  const safeImageSrc = cleanRaw.startsWith('<svg')
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleanRaw)}`
    : cleanRaw;
  const useDefaultBrandLogo =
    config.mode === 'texte' && rawText.toLowerCase() === 'sequentia';

  if (useDefaultBrandLogo) {
    return (
      <div className={styleClass} aria-label="Séquentia">
        <img
          src={DEFAULT_BRAND_LOGO_SRC}
          alt="Séquentia"
          className="app-logo-brand-img"
          style={{ height: `${Math.round(size * 1.55)}px` }}
        />
      </div>
    );
  }

  return (
    <div
      className={styleClass}
      style={{ fontSize: `${size}px` }}
      aria-label={label}
    >
      {config.mode === 'image' && safeImageSrc && (
        <img
          src={safeImageSrc}
          alt={label}
          className="app-logo-img"
          style={{ height: `${Math.round(size * 1.25)}px` }}
        />
      )}
      {config.mode === 'monogramme' && (
        <span className="app-logo-badge" aria-hidden="true" style={{ width: `${Math.round(size * 1.22)}px`, height: `${Math.round(size * 1.22)}px` }}>
          <svg
            viewBox="0 0 24 24"
            width={Math.round(size * 0.72)}
            height={Math.round(size * 0.72)}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={MONOGRAM_PATHS[config.monogramme] ?? MONOGRAM_PATHS.sigma} />
          </svg>
        </span>
      )}
      {(config.mode !== 'image' || !safeImageSrc || rawText.length > 0) && (
        <span className="app-logo-text">{label}</span>
      )}
    </div>
  );
}
