import { useEffect } from 'react';
import { createPortal } from 'react-dom';

type Props = {
  open: boolean;
  onClose: () => void;
};

type ShortcutGroup = {
  title: string;
  items: { keys: string[]; label: string }[];
};

const GROUPS: ShortcutGroup[] = [
  {
    title: 'Navigation globale',
    items: [
      { keys: ['⌘ / Ctrl', 'K'], label: 'Recherche rapide plein texte & commandes' },
      { keys: ['1–6'], label: 'Basculer entre les onglets principaux' },
      { keys: ['?'], label: 'Afficher / fermer cette aide clavier' },
      { keys: ['Esc'], label: 'Fermer le lecteur, la palette ou le tiroir ouvert' },
    ],
  },
  {
    title: 'Bibliothèque',
    items: [
      { keys: ['/'], label: 'Aller directement dans la barre de recherche' },
      { keys: ['G'], label: 'Basculer entre la vue Mosaïque et Graphe' },
    ],
  },
  {
    title: 'Lecture & Flashcards',
    items: [
      { keys: ['M'], label: 'Ouvrir le mode lecture plein écran (cours ouvert)' },
      { keys: ['⌘ / Ctrl', 'S'], label: 'Sauvegarder la fiche en relecture' },
      { keys: ['↑', '↓'], label: 'Parcourir les résultats dans la palette ⌘K' },
    ],
  },
];

export default function ShortcutsModal({ open, onClose }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const modal = (
    <div
      className="cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Raccourcis clavier"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="shortcuts-panel">
        <div className="shortcuts-head">
          <b>Raccourcis clavier</b>
          <button type="button" className="btn ghost expert-mini-btn" onClick={onClose} aria-label="Fermer les raccourcis">
            Fermer
          </button>
        </div>
        <div className="shortcuts-groups">
          {GROUPS.map((g) => (
            <section key={g.title} className="shortcuts-group">
              <h3>{g.title}</h3>
              <ul>
                {g.items.map((item) => (
                  <li key={item.label}>
                    <span>{item.label}</span>
                    <span className="shortcuts-keys">
                      {item.keys.map((k) => (
                        <kbd key={k} className="kbd-hint">{k}</kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
