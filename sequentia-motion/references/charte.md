# Charte visuelle Séquentia (valeurs extraites du dépôt)

Toutes les valeurs ci-dessous proviennent directement du code source de `DracoMassi/Claudedidthis2`. Toute information absente du dépôt est signalée **« à confirmer »**.

---

## 1. Couleurs par thème (hexadécimal)

### Thème par défaut `D` : obsidienne architectural (sombre) / papier doux (clair)
Source : `src/theme/themes.ts` (lignes 26–35) et `src/theme/tokens.css` (lignes 1–120).

| Token | Clair (papier doux) | Sombre (obsidienne) | Rôle |
|---|---|---|---|
| `--page-bg` | `#F6F6F3` | `#07080A` | Fond principal de la page |
| `--grid-line` | `transparent` | `transparent` | Quadrillage de fond (inactif sur thème D) |
| `--card` | `#FFFFFF` | `#0D0F12` | Fond des cartes et panneaux |
| `--card-border` | `#E4E4DF` | `#1D2027` | Bordure des cartes |
| `--accent` | `#DD0033` | `#DD0033` | **Rouge principal vérifié** (boutons primaires, pastille active, accent) |
| `--accent-text` | `#DD0033` | `#FF6B85` | Texte d’accent lisible sur fond clair/sombre |
| `--accent-dark` | `#3A3A3C` | `#E5E7EB` | Titres `h2` de cours, badges secondaires |
| `--logo` | `#171719` | `#F5F6F8` | Couleur du mot-symbole texte |
| `--badge-bg` | `#EAEAE5` | `#1B1E24` | Fond des badges / marqueurs neutres |
| `--ok-bg` | `#E3F0DC` | `#172E1C` | Fond état validé |
| `--ok-text` | `#27500A` | `#8ED89E` | Texte état validé |
| `--text` | `#171719` | `#F5F6F8` | Encre principale |

### Thème alternatif `A+C` : quadrillé rose (signature historique)
Source : `src/theme/themes.ts` (lignes 14–23) et `src/theme/theme.css` (lignes 1–13).

| Token | Clair | Sombre | Rôle |
|---|---|---|---|
| `--page-bg` | `#F8E8EC` | `#1F1418` | Fond rose poudré |
| `--grid-line` | `#EFCDD5` | `#2B1C22` | Quadrillage `18px × 18px` (`src/theme/theme.css:25`) |
| `--card` | `#FFFFFF` | `#2A1B21` | Fond des cartes |
| `--card-border` | `#E4B9C2` | `#4A2F38` | Bordure des cartes |
| `--accent` | `#DD0033` | `#DD0033` | Rouge principal vérifié |
| `--accent-text` | `#DD0033` | `#FF6B85` | Texte d’accent |
| `--accent-dark` | `#7C011D` | `#F3B7C4` | Bordeaux / rose clair |
| `--logo` | `#A8586B` | `#CB8593` | Couleur du mot-symbole |
| `--badge-bg` | `#F3D9DF` | `#4A2230` | Fond des badges |
| `--ok-bg` | `#E3F0DC` | `#1F3A1A` | Fond état validé |
| `--ok-text` | `#27500A` | `#A8D890` | Texte état validé |
| `--text` | `#1B1B1B` | `#F3E6E9` | Encre principale |

Autres variantes définies dans `src/theme/themes.ts` (lignes 40–46) :
- `A` (quadrillé blanc) : identique à `A+C` clair sauf `--page-bg: #FFFFFF`, `--grid-line: #EBD2D8`, `--logo: #CB8593`.
- `B` (épuré) : identique à `A+C` clair sauf `--page-bg: #FFFFFF`, `--grid-line: transparent`, `--card-border: #E6E6E6`, `--logo: #CB8593`.
- `C` (rose poudré) : identique à `A+C` avec `--grid-line: transparent`.

### Couleurs d’état système
Sources : `src/theme/apple.css` (lignes 21–26, 397–398) et `src/theme/tokens.css` (lignes 23–28, 108–113).

| État | Clair (`apple.css`) | Sombre (`apple.css`) | Clair (`tokens.css`) | Sombre (`tokens.css`) |
|---|---|---|---|---|
| Succès | `#1f8a3b` (`--success`) | `#30d158` | `#2E6F40` (`--ui-ok`) | `#5EC27A` |
| Avertissement | `#a15c00` (`--warn`) | `#ffb340` | `#A16207` (`--ui-warn`) | `#E5B15A` |
| Erreur / Danger | `#d70015` (`--danger`) | `#ff6961` | `#B91C1C` (`--ui-err`) | `#F06D7E` |

Surfaces et bordures neutres (`src/theme/tokens.css:10-20, 96-106`) :
- Clair : `--ui-surface-1: #FFFFFF`, `--ui-surface-2: rgba(20, 20, 24, 0.035)`, `--ui-line-subtle: rgba(20, 20, 24, 0.07)`, `--ui-line: rgba(20, 20, 24, 0.12)`, `--ui-line-strong: rgba(20, 20, 24, 0.24)`.
- Sombre : `--ui-surface-0: #07080A`, `--ui-surface-1: #0D0F12`, `--ui-surface-2: rgba(255, 255, 255, 0.04)`, `--ui-field-bg: #0B0D10`, `--ui-surface-hover: rgba(255, 255, 255, 0.08)`, `--ui-line-subtle: rgba(255, 255, 255, 0.065)`, `--ui-line: rgba(255, 255, 255, 0.105)`, `--ui-line-strong: rgba(255, 255, 255, 0.24)`.

Couleurs d’export fiches (indépendantes du thème app) — source `src/theme/theme.css:33` :
- `--f-rouge: #DD0033`, `--f-rouge-fonce: #B10029`, `--f-rose: #CB8593`, `--f-fond: #FFFFFF`, `--f-texte: #000000`.

---

## 2. Polices et usage

Sources : `src/theme/theme.css:14-16`, `src/theme/tokens.css:31-37`, `package.json:15-18`, `src/ui/FicheTypoSettings.tsx:164`.

| Rôle | Pile déclarée dans le code | Embarquée dans le dépôt ? |
|---|---|---|
| Titres (`--font-titre`) | `"Andaluz", "Source Serif 4 Variable", "Source Serif 4", Georgia, serif` | `Source Serif 4 Variable` oui (`@fontsource-variable/source-serif-4`) ; **`Andaluz` non** (fichier `Andaluz-Regular.otf` chargé via Drive/import local — **à fournir dans `assets/`**) |
| Sections / boutons / labels graphes (`--font-section`) | `"Melbourne", "IBM Plex Sans", "Inter Variable", system-ui, sans-serif` | `IBM Plex Sans` & `Inter Variable` oui (`@fontsource/ibm-plex-sans`, `@fontsource-variable/inter`) ; **`Melbourne` non** (`melbourne.ttf`, `melbournebold.ttf` chargés via Drive/import local — **à fournir dans `assets/`**) |
| Corps / interface (`--font-corps` / `--ui-font`) | `"IBM Plex Sans", "Inter Variable", "Inter", system-ui, -apple-system, sans-serif` / `"Inter Variable", "Inter", "IBM Plex Sans", system-ui, -apple-system, sans-serif` | Oui (`@fontsource/ibm-plex-sans`, `@fontsource-variable/inter`) |
| Code / source brute | `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` | `JetBrains Mono Variable` installé (`@fontsource-variable/jetbrains-mono` dans `package.json:16`) |

Échelle typographique de l’interface (`src/theme/tokens.css:32-37`) :
- `--ui-fs-xs`: `11px`
- `--ui-fs-sm`: `12.5px`
- `--ui-fs-base`: `14px`
- `--ui-fs-md`: `16px`
- `--ui-fs-lg`: `22px`
- `--ui-fs-xl`: `32px`

Texte des boutons et saisies vidéo : **Melbourne Bold** demandée explicitement par l’utilisateur (fichier `melbournebold.ttf` **à confirmer / fournir** dans `assets/`).

---

## 3. Logos et marges

Sources : `public/icon.svg`, `src/ui/AppLogo.tsx`, `src/theme/design.css:446-457`.

- **Icône SVG actuelle** (`public/icon.svg`, copiée dans `assets/icon.svg`) : carré `512 × 512`, `rx="112"`, fond `#DD0033`, cadre interne `440 × 440` (`rx="88"`, trait `rgba(255,255,255,0.22)` épaisseur `6`), tracé « S » blanc `#FFFFFF` épaisseur `38` (`stroke-linecap="round"`).
- **Logo d’en-tête actuel** (`src/ui/AppLogo.tsx:11, 22-36`) : image `/assets/aistudio/Sequentia_167cd80c.png`, hauteur `Math.round(size * 1.55)px` (`max-width: 165px` dans `design.css:448`). En mode clair : `filter: invert(1) brightness(0.88)` (`design.css:449`).
- **Variantes texte/monogramme** (`src/ui/AppLogo.tsx:4-9, 44-70`, `design.css:455-457`) :
  - Modes : `texte`, `image`, `monogramme` (`sigma`, `etoile`, `cahier`, `infini`).
  - Styles texte : `italique` (`--font-titre`, `italic`, `500`), `editorial` (`--font-section`, `700`, `-0.035em`), `majuscule` (`--font-section`, `700`, `uppercase`, `0.08em`, `0.78em`).
- **Futur logo officiel de l’application** : **à confirmer** (annoncé pour plus tard dans le brief).
- **Fonds autorisés et zones de sécurité (marges minimales autour du logo)** : **à confirmer** (seul l’inverse CSS clair/sombre existe aujourd’hui).

---

## 4. Rayons, bordures, ombres et espacements

Sources : `src/theme/tokens.css:44-70, 84-92, 119` et `src/theme/apple.css:13-19, 38`.

| Propriété | `apple.css` (appliqué globalement) | `tokens.css` (système compact) | Densité `confort` (`tokens.css:84-92`) |
|---|---|---|---|
| Rayon carte | `--r-card: 18px` | `--ui-r-card: 18px` | — |
| Rayon champ | `--r-field: 12px` | `--ui-r-field: 14px` | — |
| Rayon contrôle / bouton | `--r-control: 999px` (pilule) | `--ui-r-control: 10px` | — |
| Rayon pastille | `--r-pill: 999px` | `--ui-r-pill: 999px` | — |
| Bordure carte | `1px solid var(--sep)` (`rgba(0,0,0,.10)` clair / `rgba(255,255,255,.14)` sombre) | `--ui-line` | — |
| Ombre repos carte | `--shadow-sm: none` | — | — |
| Ombre moyenne / flottante | `--shadow-md: 0 2px 10px rgba(0, 0, 0, .06)` (sombre : `none`) | `--ui-shadow-float: 0 14px 36px -12px rgba(0, 0, 0, 0.22)` (sombre : `0 18px 44px -14px rgba(0, 0, 0, 0.72)`) | — |
| Padding carte | `18px 22px` (`apple.css:38`) | — | — |
| Espacements | `--gap: 20px` (`design.css:6`) | `xs: 4px`, `sm: 6px`, `md: 10px`, `lg: 14px`, `xl: 20px` | `sm: 8px`, `md: 14px`, `lg: 20px`, `xl: 28px` |
| Hauteurs standards | — | input `44px`, control `34px`, chip `28px` | input `52px`, control `38px`, chip `32px` |

---

## 5. Couleurs des blocs de cours (`blockquote[data-callout]`)

Source : `src/theme/design.css` (lignes 335–394).

Base commune (dont **Définition**, aucun sélecteur `data-callout="definition"` séparé) : `padding: 14px 18px`, `border-radius: 10px`, `border: 1px solid color-mix(in srgb, var(--hair) 85%, transparent)`, `border-left: 3.5px solid <couleur>`, fond `color-mix(in srgb, <couleur> 5–7%, var(--card))`.

| Bloc | Couleur filet gauche | Fond | Particularités |
|---|---|---|---|
| **Définition** (style `blockquote` par défaut) | `var(--accent)` (`#DD0033`) | `color-mix(in srgb, #DD0033 5%, var(--card))` | `line-height: 1.68` |
| **Théorème** (`data-callout="theoreme"`) | `#0A66C2` | `color-mix(in srgb, #0A66C2 6%, var(--card))` | — |
| **Propriété** (`data-callout="propriete"`) | `#7B3FE4` | `color-mix(in srgb, #7B3FE4 6%, var(--card))` | — |
| **Démonstration** (`data-callout="demonstration"`) | `color-mix(in srgb, var(--muted) 65%, transparent)` (`2.5px`) | `transparent` | Pas de cadre, `border-radius: 0`, `padding: 6px 2px 10px 18px`, `line-height: 1.74` |
| **Méthode** (`data-callout="methode"`) | `var(--success)` (`#1f8a3b` / `#30d158`) | `color-mix(in srgb, var(--success) 6%, var(--card))` | — |
| **Exemple** (`data-callout="exemple"`) | `#0E7490` | `color-mix(in srgb, #0E7490 6%, var(--card))` | `line-height: 1.72` |
| **Piège** (`data-callout="piege"`) | `var(--danger)` (`#d70015` / `#ff6961`) | `color-mix(in srgb, var(--danger) 7%, var(--card))` | — |
| **Remarque** (`data-callout="remarque"`) | `var(--warn)` (`#a15c00` / `#ffb340`) | `color-mix(in srgb, var(--warn) 7%, var(--card))` | — |

---

## 6. Icônes et teintes par matière

Bibliothèque : **`@phosphor-icons/react` `^2.1.10`** (`package.json:19`, `src/ui/icons.tsx`).

Icônes de matières (`src/ui/icons.tsx:43-53`, `weight="fill"`) :
- **Maths** : `MathOperations` — `#DD0033`
- **Physique** : `Atom` — `#2563EB`
- **Chimie** : `Flask` — `#0D9488`
- **SI** : `GearSix` — `#D97706`
- **Informatique** : `TerminalWindow` — `#4F46E5`
- **Philosophie** : `BookOpenText` — `#9333EA`
- **Histoire** : `Scroll` — `#B45309`
- **Anglais** : `Translate` — `#0284C7`
- **Autre** : `SquaresFour` — `#64748B`

Autres icônes exportées (`src/ui/icons.tsx:81-110`) : `ArrowCounterClockwise`, `ArrowLeft`, `ArrowRight`, `BookOpenText`, `Books`, `Camera`, `CaretRight`, `Check`, `CheckCircle`, `Clock`, `CloudArrowUp`, `Desktop`, `DownloadSimple`, `FileText`, `FolderOpen`, `GearSix`, `Graph`, `MagnifyingGlass`, `MathOperations`, `Scroll`, `SlidersHorizontal`, `Sparkle`, `SquaresFour`, `Stack`, `TerminalWindow`, `Trash`, `UploadSimple`, `Warning`.
