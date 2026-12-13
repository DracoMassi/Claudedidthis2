import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource-variable/inter';
import '@fontsource-variable/source-serif-4';
import '@fontsource-variable/source-serif-4/wght-italic.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/400-italic.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import '@fontsource-variable/jetbrains-mono';
import 'katex/dist/katex.min.css';
import './theme/theme.css';
import './theme/apple.css';
import './theme/design.css';
import App from './App';
import { getSettings } from './lib/storage/settings';
import { openDb } from './lib/storage/db';
import { loadCustomFonts } from './lib/storage/fontsDb';
import { GithubRepo } from './lib/github/repo';
import { loadFonts } from './lib/github/fonts';
import { addAvailableFonts } from './lib/render/typo';
import { applyTheme } from './theme/themes';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

const mq = window.matchMedia('(prefers-color-scheme: dark)');
const appliquer = () => {
  const s = getSettings();
  applyTheme(document.documentElement, { theme: s.theme, mode: s.mode, overrides: s.themeOverrides }, mq.matches);
};
appliquer();
mq.addEventListener('change', appliquer);
window.addEventListener('sequentia-settings-changed', appliquer);

void openDb().then((db) => loadCustomFonts(db));
const cfg = getSettings();
if (cfg.modeAvance && cfg.githubToken && cfg.owner && cfg.repo) void loadFonts(new GithubRepo(cfg.owner, cfg.repo, cfg.githubToken)).then((r) => addAvailableFonts(r.loaded));
