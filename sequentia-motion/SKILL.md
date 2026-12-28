---
name: sequentia-motion
description: Créer des vidéos et animations motion design pour l’application Séquentia avec Remotion. À utiliser dès qu’on parle de vidéo, Reel, TikTok, présentation animée ou transition pour Séquentia.
---

# Séquentia Motion — Règles d’animation (Remotion)

Ce skill rassemble toutes les règles artistiques, techniques et valeurs réelles extraites de **`DracoMassi/Claudedidthis2`** pour produire des vidéos verticales de **Séquentia** en Remotion sans devoir deviner quoi que ce soit.

## Références obligatoires

Lire le fichier correspondant avant d’écrire une scène :

- `references/charte.md` — palettes clair/sombre (`D` obsidienne par défaut et `A+C` rose quadrillé), fond ambiant `.ambient-orb`, couleurs exactes des graphes `svg.seq-graph`, polices (`Andaluz`, `Melbourne`, `IBM Plex Sans`, `Inter Variable`), logos, rayons, ombres, blocs de cours, cartes `Flashcards`, typographie Markdown et icônes.
- `references/composants.md` — dimensions, états (`repos`, `survol`, `appui`, `désactivé`), extraits CSS/React fidèles et fichiers sources : boutons (`Générer`, `Valider la fiche`, `Valider le cours`), bascule `Édition / Aperçu`, champ `Sujet de la fiche`, pastilles `.sbadge`/`.chip`, navigation `.nav`, cartes `.libcard`, blocs de cours, **graphe animé `.md-graph-anim-bar`**, **cartes `Flashcards`**, barre d’inserts `Cours` et checklist `Review`.
- `references/sequences.md` — découpage plan par plan (frames @ 30 fps, composants, textes exacts, courbes, SFX), états de validation et questions à faire confirmer par l’utilisateur.
- `assets/` — icône vectorielle actuelle (`icon.svg`) et liste des polices / logo / sons à fournir (`assets/README.md`).

## Format technique & cadrage vertical

- **Résolution** : **1080 × 1920 px** (ratio 9:16), **30 images/s**.
- **Thème vidéo par défaut** : sombre obsidienne **`D`** (`#07080A` fond, `#0D0F12` cartes, `#1D2027` bordures, `#F5F6F8` encre, **`#DD0033`** accent rouge) avec les deux halos très discrets `.ambient-orb` (`references/charte.md` §7).
- **Zones de sécurité Reels / TikTok (recommandation de cadrage, à confirmer si besoin)** : éviter le texte critique dans le tiers tout en bas (interface plateforme) et près des bords latéraux ; centrer la zone d’action principale autour du milieu vertical.
- **Fidélité absolue** : reconstruire les boutons, champs, cartes, bascules, blocs, courbes SVG et sliders **en code** (React / SVG / CSS dans Remotion). **Interdiction** d’enchaîner des captures d’écran zoomées.

## Direction artistique validée

1. **Bouton principal** (`Générer`, `Valider la fiche`, `Valider le cours`) :
   - Repos : **fond `#DD0033` plein, texte `#FFFFFF` gras**.
   - **Clic (état d’appui vidéo)** : **fond `#FFFFFF`, texte `#DD0033` et bordure `2px solid #DD0033`** — inversion sèche imposée pour la vidéo (sur le site CSS, `:active` applique seulement `scale(.99)` et `opacity: .9` dans `src/theme/apple.css`).
2. **Transitions au clic** : **sèches et très rapides** (`3 à 5 frames @ 30 fps`, inspirées de `--dur-instant: 90ms` et `--dur-fast: 140ms`). Pas de fondu mou ni de rebond caoutchouc.
3. **Texte saisi à l’écran** : **Melbourne Bold** (lisible et grasse). Prévoir repli `IBM Plex Sans` / `Inter Variable` tant que `melbournebold.ttf` n’est pas déposé dans `assets/`.
4. **Rendu audio** : la musique finale est choisie par l’utilisateur. Toujours produire **deux exports** ou **deux pistes** :
   - rendu complet (si musique fournie) ;
   - **rendu bruitages seuls** (clic sec, frappe clavier, glissement de pastille, validation, apparition de carte, souffle court sur le balayage de courbe).
5. **Interdictions explicites** :
   - **Pas d’intro** en texte étiré en contre-plongée.
   - **Pas de fin** avec le logo qui s’ouvre entre des accolades.

## Cartes `video-shotcraft` autorisées

- `basic-3d-scene`
- `brace-expand` (**interdite** sur le logo de fin)
- `card-stack`
- `draw-svg-trace`
- `font-weight-pump`

Lire la fiche exacte d’une carte `video-shotcraft` **avant** de l’utiliser dans une scène.

## Méthode de travail obligatoire (pas à pas)

1. **Proposer le plan** d’une seule séquence (durée en frames/secondes, composants reconstruits, textes exacts, carte `video-shotcraft`, repères SFX).
2. **Rendre un extrait court** (MP4 ou séquence test).
3. **Inspecter des images clés** du rendu (lisibilité mobile, contraste, typo, alignements, aucun texte rogné).
4. **Attendre le retour utilisateur** avant de modifier quoi que ce soit d’autre.
5. **Ne passer à la séquence suivante** qu’après validation explicite.

## Règle de vérité

Ne jamais inventer une couleur, une taille, une durée, un texte d’interface ou un asset. Toute valeur présente dans `references/` cite son fichier source dans `DracoMassi/Claudedidthis2` ; tout ce qui manque reste marqué **« à confirmer »**.
