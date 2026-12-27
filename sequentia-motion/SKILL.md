---
name: sequentia-motion
description: Créer des vidéos et animations motion design pour l’application Séquentia avec Remotion. À utiliser dès qu’on parle de vidéo, Reel, TikTok, présentation animée ou transition pour Séquentia.
---

# Séquentia Motion — Règles d’animation (Remotion)

Ce skill rassemble les contraintes artistiques et techniques pour produire les vidéos verticales de **Séquentia** avec Remotion, en restant strictement fidèle au code réel du dépôt (`DracoMassi/Claudedidthis2`).

## Références obligatoires

Avant de concevoir ou modifier une séquence, lire selon le besoin :

- `references/charte.md` — couleurs (clair/sombre), polices, logos, rayons, bordures, ombres, espacements, couleurs des blocs de cours et icônes.
- `references/composants.md` — dimensions, états (`repos`, `survol`, `appui`, `désactivé`), extraits CSS/React et fichiers sources des boutons, champs, cartes, bascules, pastilles et courbes du site.
- `references/sequences.md` — storyboard par séquence, statut et point d’arbitrage sur l’ordre final.
- `assets/` — icône vectorielle actuelle (`icon.svg`) et inventaire des fichiers fournis / manquants (`assets/README.md`).

## Format technique

- **Résolution** : vertical **1080 × 1920 px** (ratio 9:16).
- **Cadence** : **30 images/s**.
- **Fidélité** : reconstruire les boutons, champs, cartes, bascules et blocs **en code** (React / SVG / CSS). **Interdiction** de faire un simple diaporama de captures d’écran avec des zooms.
- **Rendu audio** : la musique est choisie par l’utilisateur. Toujours prévoir **un rendu avec les bruitages seuls** (clicks, frappe, transitions) pour permettre le montage musical ensuite.

## Direction artistique validée

1. **Rester proche du site** : utiliser les vrais tokens de `src/theme/themes.ts`, `src/theme/tokens.css`, `src/theme/apple.css` et `src/theme/design.css`. Rouge principal vérifié : **`#DD0033`**.
2. **Bouton principal (ex. `Générer`, `Valider la fiche`, `Valider le cours`)** :
   - Au repos : **fond rouge plein (`#DD0033`), texte blanc gras (`#FFFFFF`)**.
   - **Au clic (état d’appui en vidéo)** : **fond blanc (`#FFFFFF`), texte rouge (`#DD0033`) et bordure rouge (`#DD0033`)** — choix explicite pour l’impact motion design (sur le site CSS, `:active` applique seulement `scale(.99)` et `opacity: .9` dans `src/theme/apple.css`).
3. **Transitions au clic** : **sèches et très rapides** (s’inspirer de `--dur-instant: 90ms` et `--dur-fast: 140ms` dans `src/theme/apple.css`, soit **3 à 5 images à 30 fps**). Pas de fondu mou ni de rebond exagéré.
4. **Texte saisi à l’écran** : police lisible et grasse — **Melbourne Bold** (référencée comme `Melbourne` dans `src/theme/theme.css` ; fichier `.ttf` non embarqué dans le dépôt, voir `assets/README.md`).
5. **Interdictions explicites** :
   - **Pas d’intro** en texte étiré en contre-plongée.
   - **Pas de fin** avec le logo qui s’ouvre entre des accolades.

## Cartes `video-shotcraft` retenues

Cartes sélectionnées par l’utilisateur :

- `basic-3d-scene`
- `brace-expand`
- `card-stack`
- `draw-svg-trace`
- `font-weight-pump`

**Règle :** lire la fiche exacte d’une carte `video-shotcraft` **avant** de l’utiliser. Ne pas utiliser `brace-expand` pour la séquence de fin sur le logo (refus explicite ci-dessus).

## Méthode de travail obligatoire

1. **Proposer le plan** (séquence ciblée, durée en secondes/images, composants reconstruits, carte `video-shotcraft` éventuelle, son).
2. **Rendre un extrait court** de la séquence (1 seul plan ou enchaînement bref).
3. **Vérifier des images du rendu** (alignement, lisibilité sur mobile vertical, contraste, typo, absence de texte rogné ou d’artefact).
4. **Attendre le retour utilisateur** avant toute refonte large.
5. **Passer à la séquence suivante** uniquement après validation.

## Règle de vérité

Ne jamais inventer une couleur, une taille, une durée ou une ressource. Toute valeur présente dans `references/` est lue dans le code source et accompagnée de son fichier source ; ce qui manque est marqué **« à confirmer »**.
