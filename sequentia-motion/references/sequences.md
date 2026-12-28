# Storyboard détaillé des séquences — Séquentia Motion

Format cible : **1080 × 1920 px**, **30 images/s**, thème sombre **`D`** obsidienne (`#07080A` + halos `.ambient-orb`). Composants reconstruits **en code** (aucun diaporama de captures). Toujours prévoir une piste **bruitages seuls (SFX)**.

## Vue d’ensemble & statut

| Séquence | Déroulé résumé | Cartes `video-shotcraft` | État |
|---|---|---|---|
| **Générer** | Tracé du bouton `Générer`, clic sec (inversion rouge → blanc/bordure rouge), champ `Sujet de la fiche` saisi en **Melbourne Bold**, fiches qui s’empilent | `draw-svg-trace`, `card-stack` (à lire avant usage) | en cours |
| **Relire** | Saisie Markdown et LaTeX, bascule `Édition / Aperçu`, rendu mathématique & blocs de cours, checklist & pastilles de vérification, clic `Valider la fiche` | `font-weight-pump` (optionnel, à lire avant usage) | à valider |
| **Cours** | Écran `src/ui/Cours.tsx` : ajout progressif de pages, apparition des blocs de cours (`Définition`, `Théorème`, `Démonstration`), **graphe animé de l’oscillateur amorti (`Q`, `ω₀`)**, clic `Valider le cours` | `draw-svg-trace`, `basic-3d-scene` (optionnel, à lire avant usage) | à faire |
| **Fin** | **Futur logo officiel de l’application** (sans accolades autour du logo) | à confirmer | à faire |

---

## Point d’arbitrage obligatoire avant montage final

- **Ordre demandé initialement par l’utilisateur** : `Cours` → `Relire` → `Générer` (puis `Fin`).
- **Ordre de la version actuelle** : `Générer` → `Relire` (puis `Cours` / `Fin`).
- **Action requise** : faire confirmer l’ordre exact avant d’assembler la timeline complète.
- **Note dépôt (2026-12-27)** : l’onglet **`Relire`** a été remplacé par **`Flashcards`** dans la barre de navigation principale (`src/App.tsx`). L’écran de relecture de fiche (`src/ui/Review.tsx`) reste intact à l’intérieur via la bascule `Flashcards & Anki | Relecture de fiche`. À confirmer si la séquence **Relire** doit montrer l’écran `Review.tsx` tel quel ou intégrer aussi un plan rapide sur les cartes **Flashcards** (`.fc-card`, `references/composants.md` §10).

---

## Découpage indicatif plan par plan (pour faciliter l’implémentation Remotion)

> Les durées ci-dessous servent de **base concrète de départ** (à ajuster après le premier extrait rendu et le retour utilisateur). Tous les clics respectent la règle validée : **3 à 5 frames @ 30 fps**, inversion **#DD0033 → fond #FFFFFF / texte & bordure #DD0033**.

### Séquence « Générer » (en cours — env. 150–180 frames / 5–6 s)

| Plan | Frames | Visuel / composants (`references/composants.md`) | Animation & courbe | SFX seul |
|---|---|---|---|---|
| G1 | `0–28` | Contour du bouton `.btn.btn-lg` **`Générer`** sur fond `#07080A` + halos `.ambient-orb` | Tracé vectoriel (`draw-svg-trace`), puis remplissage net `#DD0033` + texte blanc | trait subtil / pop sec |
| G2 | `28–36` | Clic sur **`Générer`** (`.cta-reticle[data-armed="1"]`) | Inversion sèche **3–4 frames** : fond `#FFFFFF`, texte & bordure `2px solid #DD0033`, retour | clic souris sec |
| G3 | `36–105` | Champ **`Sujet de la fiche`** (§4) qui monte son label flottant (`140ms`) et se remplit | Frappe caractère par caractère en **Melbourne Bold** (exemple réel du code : `Oscillateur harmonique amorti` ou `Théorème des valeurs intermédiaires`) | frappe clavier nette |
| G4 | `105–165` | Pile de **3 fiches** / cartes `.libcard` (§7) qui arrivent et s’empilent | `card-stack`, décalage net (`cubic-bezier(0.16, 1, 0.3, 1)`), pastille `.sbadge[data-s="ok"]` verte | 3 slides secs rapprochés |

### Séquence « Relire » (à valider — env. 180–210 frames / 6–7 s)

| Plan | Frames | Visuel / composants (`references/composants.md`) | Animation & courbe | SFX seul |
|---|---|---|---|---|
| R1 | `0–55` | Zone d’édition Markdown/LaTeX avec texte réel en **Melbourne Bold** (ex. `> **Théorème.** ...`) | Frappe rapide, curseur droit sec | frappe clavier courte |
| R2 | `55–75` | Bascule `Édition / Aperçu` (`SlidingGroup`, §3) | Pastille rouge `#DD0033` glisse en `~7 frames` (`240ms cubic-bezier(0.16, 1, 0.3, 1)`) | switch sec |
| R3 | `75–125` | Rendu réel : bloc `Théorème` (`#0A66C2`) + formule KaTeX + `Démonstration` (filet gris, sans cadre) | Apparition rapide verticale (`180ms`, `opacity` + faible `translateY`) | soft whoosh court |
| R4 | `125–165` | Checklist réelle (§12 : 3 cases `Hypothèses explicites`, `Quantificateurs corrects`, `Notations et macros de la charte`) + pastille `ok` | Les 3 coches s’enchaînent en rythme (6–8 frames d’écart) | 3 ticks courts |
| R5 | `165–195` | Bouton **`Valider la fiche`** (§2) → clic sec → état **`Validée`** (`--success`) | Inversion rouge → blanc/bordure rouge (**3–4 frames**), puis badge `Validée` | clic sec + ding discret |

### Séquence « Cours » (à faire — env. 210–240 frames / 7–8 s)

Idée forte fidèle à l’écran réel `src/ui/Cours.tsx` : montrer en un enchaînement nerveux que **le cours vit** (on ajoute des pages au fil de la prépa, les blocs sont lisibles en thème sombre, et le graphe s’anime directement dans le cours).

| Plan | Frames | Visuel / composants (`references/composants.md`) | Animation & courbe | SFX seul |
|---|---|---|---|---|
| C1 | `0–45` | Barre `Cours` (§11) : clic rapide sur **`+ Ajouter des pages`** | Inversion courte du bouton + une nouvelle section/page glisse sous la précédente | clic sec + glide papier |
| C2 | `45–95` | Empilement net de 3 blocs réels (`references/charte.md` §5) : **Définition** (`#DD0033`), **Théorème** (`#0A66C2`), **Démonstration** (filet gris aéré) | Apparition échelonnée (`6–8 frames` d’écart), texte net | pops sourds discrets |
| C3 | `95–185` | **Graphe animé `svg.seq-graph`** (`references/composants.md` §9) : *Oscillateur harmonique amorti* (`exp(-w*t/(2*Q))*cos(w*t)`) + barre `.md-graph-anim-bar` | Clic sur **`▶ Animer`** → le curseur **`Q`** glisse de `0,5` à `4,2` (readout `tabular-nums`), la courbe **`#FF5C77`** et ses enveloppes en tirets s’allongent en direct | clic + souffle grave subtil |
| C4 | `185–225` | Bouton **`Valider le cours`** (§2) | Inversion sèche rouge → blanc/bordure rouge (**3–4 frames**), pastille `Validé` | clic sec + validation |

### Séquence « Fin » (à faire — env. 75–90 frames / 2.5–3 s)

- Attendre le **futur logo officiel de l’application** (`assets/README.md`).
- **Interdiction absolue** : pas d’accolades qui s’ouvrent autour du logo (`brace-expand` proscrite ici).
- Proposition sobre par défaut (à valider quand le logo arrive) : fond obsidienne `#07080A` + halo rouge très doux, logo net centré, signature courte (`Séquentia`), coupe nette.

---

## Rappel des interdictions

- Pas d’intro en texte étiré en contre-plongée.
- Pas de fin avec le logo qui s’ouvre entre des accolades.
- Valider chaque séquence sur un **extrait court vérifié image par image** avant de passer à la suivante.
