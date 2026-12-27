# Storyboard des séquences — Séquentia Motion

Format cible : **1080 × 1920 px**, **30 images/s**. Composants reconstruits en code (pas de diaporama de captures). Rendu **bruitages seuls** prévu en parallèle du rendu musical.

| Séquence | Déroulé | Cartes `video-shotcraft` pressenties | État |
|---|---|---|---|
| **Générer** | Tracé du bouton `Générer`, clic sec (inversion rouge → blanc/bordure rouge), champ `Sujet de la fiche` qui se remplit en **Melbourne Bold**, fiches qui s’empilent | `draw-svg-trace`, `card-stack` (à lire avant usage) | en cours |
| **Relire** | Saisie Markdown et LaTeX, bascule `Édition / Aperçu`, rendu mathématique & blocs de cours, pastilles de vérification, clic `Valider la fiche` | à confirmer | à valider |
| **Cours** | À concevoir à partir de l’écran réel `src/ui/Cours.tsx` (import PDF/photos, ajout progressif de pages, blocs de cours, graphes & SVG adaptés au thème sombre, `Valider le cours`) | à confirmer | à faire |
| **Fin** | Avec le **futur logo officiel de l’application** (**pas** d’accolades qui s’ouvrent autour du logo) | à confirmer | à faire |

## Point à confirmer avant le montage complet

- **Ordre demandé initialement par l’utilisateur** : `Cours` → `Relire` → `Générer` (puis `Fin`).
- **Ordre de la version actuelle** : `Générer` → `Relire` (puis `Cours` / `Fin`).
- **Action requise** : faire **confirmer explicitement l’ordre** (`Cours → Relire → Générer` ou `Générer → Relire → Cours`) avant d’assembler la timeline finale.

> **Note dépôt** : dans l’application, l’onglet de navigation principal **`Relire`** a été renommé **`Flashcards`** (2026-12-27), mais l’écran de relecture de fiche (`src/ui/Review.tsx`) reste intact et accessible à l’intérieur via la bascule `Flashcards & Anki | Relecture de fiche`. À confirmer si la séquence doit conserver le libellé **« Relire »** ou présenter **« Flashcards »**.

## Contraintes rappelées

- Pas d’intro en texte étiré en contre-plongée.
- Pas de fin avec le logo qui s’ouvre entre des accolades.
- Valider chaque séquence sur un **extrait court vérifié image par image** avant de passer à la suivante.
