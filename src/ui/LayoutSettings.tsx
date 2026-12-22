import { useState } from 'react';
import {
  DEFAULT_NAV_ORDER,
  DEFAULT_UI_LAYOUT,
  getSettings,
  saveSettings,
  type NavItemId,
  type UiAlign,
  type UiDockSide,
  type UiLayoutConfig,
} from '../lib/storage/settings';
import { ArrowCounterClockwise, ArrowLeft, ArrowRight } from './icons';
import { Section } from './kit';
import SlidingGroup from './SlidingGroup';

const ALIGN_OPTIONS = [
  { value: 'left', label: 'Gauche' },
  { value: 'center', label: 'Centré' },
  { value: 'right', label: 'Droite' },
] as const;

const DOCK_OPTIONS = [
  { value: 'left', label: 'Gauche' },
  { value: 'right', label: 'Droite' },
] as const;

const notify = () => window.dispatchEvent(new Event('sequentia-settings-changed'));

export default function LayoutSettings() {
  const [layout, setLayout] = useState<UiLayoutConfig>(() => getSettings().uiLayout);

  const apply = (next: UiLayoutConfig) => {
    saveSettings({ uiLayout: next });
    setLayout(next);
    notify();
  };

  const patch = (p: Partial<UiLayoutConfig>) => {
    apply({ ...layout, ...p });
  };

  const moveTab = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= layout.navOrder.length) return;
    const nextOrder: NavItemId[] = [...layout.navOrder];
    const [item] = nextOrder.splice(idx, 1);
    nextOrder.splice(target, 0, item);
    patch({ navOrder: nextOrder });
  };

  const reset = () => {
    apply({ ...DEFAULT_UI_LAYOUT, navOrder: [...DEFAULT_NAV_ORDER] });
  };

  return (
    <div className="card" data-ui="layout-settings">
      <Section
        title="Disposition de l’interface"
        hint="Repositionne librement la navigation, les titres, la capsule flottante et les aides visuelles."
      >
        <div className="layout-settings-grid">
          <div className="layout-settings-row">
            <span className="layout-settings-label">Position du menu</span>
            <SlidingGroup
              ariaLabel="Position du menu principal"
              value={layout.navAlign}
              options={ALIGN_OPTIONS}
              onChange={(v) => patch({ navAlign: v as UiAlign })}
            />
          </div>

          <div className="layout-settings-row">
            <span className="layout-settings-label">Alignement du titre</span>
            <SlidingGroup
              ariaLabel="Alignement du titre de page"
              value={layout.titleAlign}
              options={ALIGN_OPTIONS}
              onChange={(v) => patch({ titleAlign: v as UiAlign })}
            />
          </div>

          <div className="layout-settings-row">
            <span className="layout-settings-label">Capsule flottante au scroll</span>
            <SlidingGroup
              ariaLabel="Côté de la capsule flottante"
              value={layout.dockSide}
              options={DOCK_OPTIONS}
              onChange={(v) => patch({ dockSide: v as UiDockSide })}
            />
          </div>
        </div>

        <div className="layout-toggles">
          <label className="layout-toggle">
            <input
              type="checkbox"
              checked={layout.navInTopbar}
              onChange={(e) => patch({ navInTopbar: e.target.checked })}
            />
            <span>Intégrer le menu dans la barre du logo</span>
          </label>
          <label className="layout-toggle">
            <input
              type="checkbox"
              checked={layout.dedupeNavQuick}
              onChange={(e) => patch({ dedupeNavQuick: e.target.checked })}
            />
            <span>Masquer Bibliothèque &amp; Réglages du menu (déjà en haut)</span>
          </label>
          <label className="layout-toggle">
            <input
              type="checkbox"
              checked={layout.showSectionHints}
              onChange={(e) => patch({ showSectionHints: e.target.checked })}
            />
            <span>Afficher les sous-titres des sections</span>
          </label>
          <label className="layout-toggle">
            <input
              type="checkbox"
              checked={layout.showPageLeads}
              onChange={(e) => patch({ showPageLeads: e.target.checked })}
            />
            <span>Afficher la phrase sous le titre de page</span>
          </label>
        </div>

        <div className="layout-order-block">
          <div className="layout-order-head">
            <span className="layout-settings-label">Ordre des onglets</span>
            <button type="button" className="btn ghost layout-reset-btn" onClick={reset}>
              <ArrowCounterClockwise size={14} aria-hidden="true" />
              <span>Réinitialiser la disposition</span>
            </button>
          </div>
          <ol className="layout-order-list" aria-label="Ordre des onglets de navigation">
            {layout.navOrder.map((tab, idx) => (
              <li key={tab} className="layout-order-chip">
                <button
                  type="button"
                  className="layout-move-btn"
                  disabled={idx === 0}
                  aria-label={`Déplacer ${tab} vers la gauche`}
                  onClick={() => moveTab(idx, -1)}
                >
                  <ArrowLeft size={13} aria-hidden="true" />
                </button>
                <span className="layout-order-name">{tab}</span>
                <button
                  type="button"
                  className="layout-move-btn"
                  disabled={idx === layout.navOrder.length - 1}
                  aria-label={`Déplacer ${tab} vers la droite`}
                  onClick={() => moveTab(idx, 1)}
                >
                  <ArrowRight size={13} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        </div>
      </Section>
    </div>
  );
}
