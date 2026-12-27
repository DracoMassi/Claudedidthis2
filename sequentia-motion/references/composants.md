# Composants Séquentia (dimensions, états & sources)

Valeurs lues dans le code source de `DracoMassi/Claudedidthis2`. Toute propriété absente est notée **« à confirmer »**.

---

## 1. Courbes et durées d’animation déjà présentes dans le site

Sources : `src/theme/apple.css:7-11, 101-103, 230-245` et `src/theme/tokens.css:72-80`.

| Variable | Valeur | Usage réel |
|---|---|---|
| `--ease-apple` / `--ui-ease` | `cubic-bezier(0.2, 0, 0, 1)` | Hover, press, labels, switches |
| `--ease-out-expo` / `--ui-ease-spring` | `cubic-bezier(0.16, 1, 0.3, 1)` | Pastille de navigation glissante, dock flottant |
| `--ui-ease-decel` | `cubic-bezier(0.22, 1, 0.36, 1)` | Apparition d’écran (`.screen`, `design.css:37`) |
| `--ui-ease-bounce` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | Disponible dans `tokens.css` (usage précis : à confirmer) |
| `--dur-instant` | `90ms` (~3 frames @ 30 fps) | Press / appui bouton |
| `--dur-fast` / `--ui-dur-fast` | `140ms` (~4 frames @ 30 fps) | Hover, focus, label flottant |
| `--dur-base` | `180ms` (~5 frames @ 30 fps) | Apparition libellé / erreur / segmented |
| `--ui-dur-base` | `200ms` (6 frames @ 30 fps) | Changement d’écran (`screen-in`, opacité uniquement) |
| `--ui-dur-motion` | `280ms` (~8 frames @ 30 fps) | Ouverture du rail dock (`nav-dock-track`) |
| Pastille `.nav-indicator` | `240ms var(--ease-out-expo)` | Glissement `transform` / `width` (`apple.css:102`) |

> **Rappel motion design (`SKILL.md`)** : en vidéo, les clics doivent rester **secs et très rapides** (`3 à 5 frames @ 30 fps`).

---

## 2. Boutons principaux : `Générer`, `Valider la fiche`, `Valider le cours`

Sources :
- Styles : `src/theme/apple.css:46-60`, `src/theme/design.css:90`.
- `Générer` : `src/ui/Generate.tsx:720-722` (`<FxButton fx="magnetic" type="button" className="btn btn-lg">`).
- `Valider la fiche` : `src/ui/Review.tsx:741` (`<AsyncButton className="btn btn-lg" fx="shine" successLabel="Validée">`).
- `Valider le cours` : `src/ui/Cours.tsx:1448` (`<FxButton fx="shine" className="btn">`).

| Propriété | `.btn` (`Valider le cours`) | `.btn.btn-lg` (`Générer`, `Valider la fiche`) |
|---|---|---|
| Hauteur min | `40px` | `46px` |
| Padding horizontal | `0 18px` | `0 24px` |
| Taille texte | `15.5px` | `16.5px` |
| Graisse | `600` (`font-weight: 600`) | `600` |
| Rayon | `var(--r-control)` (`999px`) | `999px` |
| Repos | fond `#DD0033`, texte `#FFFFFF` | fond `#DD0033`, texte `#FFFFFF` |
| Survol (site) | `--tint-hover` hérité / filtre CSS (`apple.css:53-56`) | idem |
| Appui (site) | `transform: scale(.99); opacity: .9` (`90ms`) | idem |
| **Appui (vidéo validé)** | **fond `#FFFFFF`, texte `#DD0033`, bordure `2px solid #DD0033`** | **idem** |
| Désactivé | `opacity: .4; cursor: not-allowed` | idem |

```css
/* Extrait minimal fidèle à src/theme/apple.css & src/theme/design.css */
.btn {
  min-height: 40px; padding: 0 18px; border: 0; border-radius: 999px;
  background: #DD0033; color: #FFFFFF; font-size: 15.5px; font-weight: 600;
  letter-spacing: -0.012em;
  transition: transform 90ms cubic-bezier(0.2, 0, 0, 1);
}
.btn-lg { min-height: 46px; padding: 0 24px; font-size: 16.5px; }
```

Bouton secondaire `.btn.ghost` (`src/theme/apple.css:60`) : fond `var(--tint)` (`color-mix(in srgb, var(--text) 6%, transparent)`), texte `var(--text)`, `font-weight: 400`.

---

## 3. Bascule `Édition / Aperçu` (`SlidingGroup`)

Sources :
- Composant : `src/ui/SlidingGroup.tsx:12-74`.
- CSS : `src/theme/design.css:183-186`.
- Libellés exacts :
  - `src/ui/Review.tsx:59-68` : desktop `Édition + Aperçu | Édition seule | Lecture seule` ; mobile `Édition | Aperçu`.
  - `src/ui/Cours.tsx:75-84` : desktop `Édition + Aperçu | Édition seule | Lecture seule` ; panneau droit `Rendu | Source`.

Dimensions & états :
- Conteneur `.segmented` : `padding: 4px`, `gap: 3px`, `border-radius: 999px`, fond `color-mix(in srgb, var(--text) 7%, transparent)`, bordure `1px solid color-mix(in srgb, var(--text) 10%, transparent)`, `backdrop-filter: blur(12px)`.
- Bouton interne : `min-height: 32px`, `padding: 0 14px`, `font-size: 13.5px`, `font-weight: 500`, `border-radius: 999px`.
- État actif (`aria-pressed="true"` / pastille `.seg-indicator`) : fond `#DD0033`, texte `#FFFFFF`, `font-weight: 600`.
- Survol inactif : fond `color-mix(in srgb, var(--text) 7%, transparent)`.
- Transition : `background-color 180ms ease, color 160ms ease` (pastille glissante via `useSlidingIndicator`).

---

## 4. Champ de sujet (`Sujet de la fiche`)

Sources :
- Composant : `src/ui/Generate.tsx:405-419` (`TextField`).
- CSS : `src/theme/apple.css:327-355`.

Dimensions & états :
- Hauteur min : `56px`, largeur `100%`, `padding: 24px 16px 8px`, `font-size: 16px`, `border-radius: 12px` (`--r-field`).
- Repos : fond `color-mix(in srgb, var(--text) 4.5%, var(--card))`, bordure `1px solid color-mix(in srgb, var(--text) 12%, transparent)`.
- Survol : bordure `color-mix(in srgb, var(--text) 24%, transparent)`.
- Focus : bordure `color-mix(in srgb, var(--accent) 70%, transparent)`, anneau `box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 14%, transparent)`.
- Erreur (`aria-invalid="true"`) : bordure `--danger`, halo `color-mix(in srgb, var(--danger) 12%, transparent)`.
- Label flottant : `16px` au repos (`left: 17px; top: 17px`), passe à `translateY(-11px) scale(.76)` au focus / champ rempli (`140ms var(--ease-apple)`), couleur `--accent-text` au focus.
- Astuce (`.hint`) : `13px`, `color-mix(in srgb, var(--text) 55%, transparent)`.
- Exemples d’auto-frappe réels du code (`src/ui/Generate.tsx:410-416`) :
  - `Continuité et dérivabilité`
  - `Théorème des valeurs intermédiaires`
  - `Oscillateur harmonique amorti`
  - `Algèbre linéaire`
  - `Premier principe de la thermodynamique`

---

## 5. Pastilles de vérification & chips (`.sbadge`, `.chip`)

Sources : `src/theme/apple.css:399-406`, `src/theme/design.css:147-149`.

### `.sbadge` (états d’import / vérification)
- `padding: 2px 10px 2px 8px`, `gap: 6px`, `border-radius: 999px`, `font-size: 13px`, `font-weight: 600`.
- Couleur de fond : `color-mix(in srgb, var(--c) 14%, transparent)` ; texte : `var(--c)`.
- Variantes `data-s` :
  - `pending` : `color-mix(in srgb, var(--text) 60%, transparent)`
  - `running` / `retry` : `var(--accent-text)`
  - `ok` : `var(--success)` (`#1f8a3b` clair / `#30d158` sombre)
  - `suspect` : `var(--warn)` (`#a15c00` clair / `#ffb340` sombre)
  - `failed` : `var(--danger)` (`#d70015` clair / `#ff6961` sombre)

### `.chip` (métadonnées / badges compacts)
- `height: 24px`, `padding: 0 10px`, `gap: 5px`, `border-radius: 999px`, `font-size: 13px`, `font-weight: 500`.
- Défaut : fond `var(--tint)`, texte `var(--text)`.
- `data-k="ok"` : fond `color-mix(in srgb, var(--success) 15%, transparent)`, texte `var(--success)`, `font-weight: 600`.
- `data-k="accent"` : fond `color-mix(in srgb, var(--accent) 12%, transparent)`, texte `var(--accent-text)`.

---

## 6. Navigation principale (`.nav` / `.nav-indicator`)

Sources : `src/theme/apple.css:78-117`, `src/App.tsx`.

- Conteneur `.nav` : `height: 46px`, `padding: 5px`, `gap: 4px`, `border-radius: 999px`, fond `color-mix(in srgb, var(--card) 76%, transparent)`, `backdrop-filter: saturate(180%) blur(22px)`, bordure `1px solid color-mix(in srgb, var(--text) 12%, transparent)`.
- Pastille active `.nav-indicator` : `height: 34px`, `border-radius: 999px`, fond `#DD0033`, transition `240ms cubic-bezier(0.16, 1, 0.3, 1)`.
- Bouton onglet : `height: 34px`, `padding: 0 15px`, `font-size: 14px`, `font-weight: 500` (`600` quand actif sur la pastille rouge, texte `#FFFFFF`).
- Onglets actuels dans l’app : `Générer`, `Flashcards` (a remplacé `Relire` le 2026-12-27), `Khôlles & TD`, `Cours` + raccourcis droite (`⌘K`, `N docs` → `Bibliothèque`, `Réglages`).

---

## 7. Cartes Bibliothèque (`.libcard`)

Sources : `src/theme/design.css:137-146, 460-462`.

- Grille : `gap: 14px`, `grid-template-columns: repeat(auto-fill, minmax(260px, 1fr))`.
- Carte : `min-height: 76px`, `padding: 11px 14px`, `border-radius: 14px`, fond `color-mix(in srgb, var(--text) 3.5%, var(--card))`.
- Sombre : bordure `1px solid color-mix(in srgb, var(--text) 10%, transparent)`.
- Survol : bordure `color-mix(in srgb, var(--text) 24%, transparent)`, fond `color-mix(in srgb, var(--text) 6%, var(--card))`.
- Active (`aria-pressed="true"`) : bordure `#DD0033`, fond `color-mix(in srgb, #DD0033 8%, var(--card))`, contour `1px solid color-mix(in srgb, #DD0033 55%, transparent)`.
- Kicker matière : `12.5px`, `font-weight: 600`, `uppercase`, `letter-spacing: 0.05em`.
- Titre `b` : `15px`, `font-weight: 600`, `line-height: 1.28`.
- Ligne méta : `13.5px`, `var(--muted)`, `font-weight: 500` (`Validé` / `Validée` en `var(--success)` `600`).

---

## 8. Blocs de cours (`blockquote[data-callout]`)

Source : `src/theme/design.css:335-394` (voir hex exacts dans `references/charte.md` §5).

```css
.md-preview blockquote {
  margin: 18px 0;
  padding: 14px 18px;
  border: 1px solid color-mix(in srgb, var(--hair) 85%, transparent);
  border-left: 3.5px solid #DD0033; /* Définition par défaut */
  border-radius: 10px;
  background: color-mix(in srgb, #DD0033 5%, var(--card));
  line-height: 1.68;
}
```
- **Théorème** : `border-left-color: #0A66C2`
- **Propriété** : `border-left-color: #7B3FE4`
- **Démonstration** : sans fond ni cadre, filet gauche `2.5px`, `padding: 6px 2px 10px 18px`
