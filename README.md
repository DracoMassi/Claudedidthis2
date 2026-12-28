# Séquentia

Application web **PWA** pour **CPGE** (`MPSI`, `PCSI`, `MP`, `PSI`) : génération et relecture de fiches, importation et édition de cours scannés en Markdown/LaTeX, khôlles & TD, flashcards couplées à Anki, graphes interactifs animés et export PDF A4 optimisé pour iPad et ordinateur.

- **Stack** : React 18, TypeScript, Vite 8, `vite-plugin-pwa`, KaTeX, `pdfjs-dist`, `pdf-lib`, `modern-screenshot`, Firebase Auth & Firestore, API Gemini multi-modèles.
- **Cartographie détaillée & journal des changements** : `CARTOGRAPHIE_FONCTIONNALITES.md`
- **Confidentialité & données** : `PRIVACY.md`
- **Guide motion design (Remotion)** : `sequentia-motion/SKILL.md`

---

## Écrans & fonctionnalités clés

- **Générer** : création de fiches structurées (schéma JSON 1.2, KaTeX, graphes, circuits), choix de modèle principal/secours, appui sur le programme officiel BO (85 modules `MPSI` / `PCSI` / `MP` / `PSI`), références extraites de la Bibliothèque et import `#cdp` multi-PDF.
- **Flashcards** *(remplace `Relire` dans la barre haute)* : relecture et édition de cartes Recto/Verso stylées (sans mode quiz/SRS), conversion LaTeX ↔ MathJax Anki (`\(...\)` / `\[...\]`), extraction **0 token** depuis Cours et Fiches, import/export **TSV/CSV compatible Anki**. L’écran de relecture de fiche (`Review.tsx`) reste accessible via la bascule **`Flashcards & Anki | Relecture de fiche`**.
- **Khôlles & TD** : préparation de khôlles, génération de TD et fusion énoncé/corrigé avec sélecteur de **filière** dynamique, injection du **BO**, et recherche/import `#cdp`.
- **Cours** :
  - import PDF, photos ou `.md`/`.tex`/`.txt`, **pré-tri local des pages blanches**, **fusion multi-PDF**, **estimation avant lancement** (appels, durée, alerte quota), reprise automatique par lot et mise en cache IndexedDB ;
  - **ajout progressif (`+ Ajouter des pages`)** pour compléter un chapitre au fil des séances ;
  - éditeur Markdown/LaTeX split-screen avec inserts rapides (`Théorème`, `Définition`, `Méthode`, `Schéma circuit`, `Graphe`, **`Graphe animé`**, etc.) ;
  - schémas adaptatifs (`:::figure` : bascule entre scan découpé et SVG généré via Gemini), audit visuel, déduplication automatique, détection **hors-BO / orphelins / renvois cassés** ;
  - **export PDF A4** (`PDF Wellnote` : pilule compacte repliée en lecture, modes `Standard`, `Marge 35%`, `Espaces`, `Double`, papier blanc/pointillé/quadrillé, mode vierge et éco-encre).
- **Bibliothèque** : mosaïque filtrable et triable (retour rapide par reclic sur la carte ouverte, barre sticky `← Mosaïque`, touche `Échap` ou reclic sur l’onglet actif), sélection multiple, partage `.md`/`.fiche.json`, ouverture dans `Cours` (`Ajouter des pages`) ou `Générer`.
- **Réglages** : clé Gemini et routage par tâche, thèmes (`D` obsidienne par défaut et `A+C` rose quadrillé, modes Clair / Sombre / Auto), polices & tailles (`Andaluz`, `Melbourne`, `IBM Plex Sans`, `Inter Variable`, chargement depuis **Google Drive** `Séquentia/fonts`), filière unifiée, **diagnostic & purge sélective IndexedDB** (cache OCR, manuels/BO, polices distantes).

### Graphes & schémas interactifs

- Les blocs **` ```graphe `** sont dessinés en **SVG pur** par un parseur d’expressions TypeScript dédié (`src/lib/graph/expr.ts`, jamais d’`eval`), avec multiplication explicite (`2*x`), découpe aux asymptotes, graduations rondes et format numérique français.
- Un tableau optionnel **`parametres`** (jusqu’à 6 paramètres) ajoute automatiquement une barre de **curseurs temps réel**, le bouton **▶ Animer / ⏸ Pause** (`requestAnimationFrame` arrêté dès que le bloc quitte l’écran), la sélection du paramètre animé et **↺ Réinitialiser** (ex. insert 1 clic **Graphe animé** : oscillateur harmonique amorti `Q` et `ω₀`).
- Les contrôles interactifs sont actifs dans **Cours** et **Bibliothèque**, et automatiquement **masqués** dans les exports PDF, l’impression et les **Flashcards**.
- En mode sombre, `svg.seq-graph`, les circuits et les SVG générés s’adaptent automatiquement au thème obsidienne tout en conservant un fond blanc papier pour les scans `<img>` et les PDF.

---

## Stockage & synchronisation

Les données restent sous ton contrôle (aucune synchro GitHub ni coffre chiffré Drive) :

1. **IndexedDB (local)** : fiches, cours, brouillons, decks Flashcards/Anki, file d’import OCR, caches (lots OCR, manuels/BO, polices distantes).
2. **Firebase Auth & Firestore** : synchronisation multi-appareils isolée par utilisateur (`/users/{userId}/`) incluant documents, brouillons, lexique d’abréviations et tombstones de suppression.
3. **Google Drive (optionnel)** : import de fichiers, sauvegarde/export JSON & PDF et chargement de polices depuis `Séquentia/fonts`.
4. **`localStorage`** : préférences d’interface, thème et filière active.

> **Polices locales** : `IBM Plex Sans`, `Inter Variable`, `Source Serif 4 Variable` et `JetBrains Mono Variable` sont embarquées via `@fontsource`. Les polices **`Andaluz`** et **`Melbourne`** (`Andaluz-Regular.otf`, `melbourne.ttf`, `melbournebold.ttf`) s’importent dans `Réglages` ou depuis Google Drive (`Séquentia/fonts`).

---

## Installation sur iPad (PWA)

1. Ouvre l’application dans Safari.
2. Appuie sur *Partager → Sur l’écran d’accueil*.
3. L’application dispose d’un **service worker** (`vite-plugin-pwa`), d’une icône Séquentia dédiée (`#DD0033`) et gère les marges de sécurité iPad (`safe-area-inset-top`).

---

## Développement & vérifications

```bash
npm ci               # installer les dépendances exactement depuis package-lock.json
npm run dev          # serveur local Vite sur le port 3000
npm run typecheck    # vérification TypeScript sans émission (tsc -b --noEmit)
npm run check:mpsi   # garde-fou anti-« MPSI » codé en dur dans les modules partagés
npm test             # suite Vitest + jsdom (19 suites, 178 tests)
npm run build        # build production (tsc -b && vite build → dist/)
npm run preview      # prévisualiser dist/
```

---

## Architecture rapide

```text
src/
├── lib/
│   ├── cours/        # import PDF, pré-tri, lots, cache, réparation, figures SVG, estimation
│   ├── export/       # pagination PDF A4, impression, PNG
│   ├── firebase/     # synchro Firestore & tombstones
│   ├── flashcards/   # decks Anki, extraction 0 token, export/import TSV MathJax
│   ├── gemini/       # routage multi-modèles, budget/quota, reprises
│   ├── generate/     # génération de fiches & programmes BO (MPSI, PCSI, MP, PSI)
│   ├── graph/        # parseur d'expressions pur TS & rendu SVG paramétré
│   └── storage/      # CorpusStore, IndexedDB, réglages, polices, partage
├── theme/            # themes.ts, tokens.css, apple.css, design.css, primitives.css
└── ui/
    ├── cours/        # useImportPipeline.ts, coursHelpers.ts
    ├── library/      # useLibrarySelection.ts, libraryUtils.ts
    └── *.tsx         # Generate, Flashcards, KhollesTd, Cours, Library, Settings, Review…
sequentia-motion/     # skill & références Remotion extraites du code source
scripts/              # check-no-hardcoded-mpsi.mjs
tests/                # 19 suites Vitest
```

---

## Notes & limites connues

- La transcription OCR et la génération nécessitent une **clé API Gemini** (configurée dans `Réglages`).
- Sur iPad, laisser Safari/PWA en arrière-plan peut interrompre une requête réseau longue : rester dans l’app pendant un import ou une génération.
- Certains flux RSS `#cdp` bloquent le téléchargement direct du PDF par CORS : l’app pré-remplit alors le texte et le lien source.
- Le fichier `sequentia-motion/` attend encore tes polices locales (`Andaluz`, `Melbourne`), ton futur logo final et tes bruitages/musique (voir `sequentia-motion/assets/README.md`).
