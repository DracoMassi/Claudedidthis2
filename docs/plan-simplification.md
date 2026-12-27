# Plan de simplification — Séquentia

> **Statut** : Proposition en attente de validation — **aucune suppression ni aucun découpage n’a été exécuté.**
> **Contraintes** : zéro perte de données (`IndexedDB`, `localStorage`, `Firestore`), zéro changement visuel, zéro nouvelle fonctionnalité.
> **Base vérifiée** : `npx knip` + inspection manuelle du code (`41 830` lignes dans `src/`, `16/16` fichiers de test / `162/162` tests verts).

---

## a) Inventaire des fonctionnalités avortées, à moitié branchées ou en double

### 1. Synchro GitHub & tâches distantes (`remoteJob`)
- **Fichiers** :
  - `src/lib/github/*` (utilisé dans `Cours.tsx`, `Generate.tsx`, `hooks.ts`, `KhollesTd.tsx`, `Library.tsx`, `Review.tsx`, `Settings.tsx`, `remoteJob.ts`)
  - `src/lib/remote/*` (`spec.ts`, `status.ts`, `upload.ts`)
  - `src/ui/remoteJob.ts` (`reconcile`, `sendRemote`, `cancelRemote`, `generateSpec`, `coursSpec`)
  - `remote/run-job.ts`, `remote/sequentia-job.yml`, `remote/README.md`
  - `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`
- **Preuve** :
  - Masqué par défaut derrière `settings.modeAvance && !!repo` (`src/ui/Generate.tsx:188`, `src/ui/Cours.tsx:175`).
  - Les exports `poll`, `stopPolling`, `startPolling` (`remoteJob.ts`) et `readStatus` (`remote/status.ts`) ne sont jamais appelés hors de leur module/tests.
  - Les tests de `tests/ui.test.tsx` vérifient explicitement que GitHub est caché hors mode avancé.
  - **Mais** `App.tsx:13` appelle `reconcile` au démarrage et `CorpusStore` conserve l’interface `GithubRepo` pour écrire en double si un token est présent.
- **Données utilisateur concernées** :
  - `localStorage` : `owner`, `repo`, `githubToken`, `modeAvance`.
  - `IndexedDB` : file d’attente `outbox` / tâches `remote` si utilisées un jour.
  - Dépôt GitHub externe (jamais supprimé automatiquement).
- **Avis** : **Supprimer** (si tu n’utilises pas GitHub Actions pour transcrire tes PDF en arrière-plan) **ou garder figé** hors mode avancé. La principale source de complexité est de maintenir en parallèle `IndexedDB` + `Firestore` + `GitHub`.

### 2. Coffre Google Drive chiffré (`vault.ts`)
- **Fichiers** :
  - `src/lib/drive/vault.ts`
  - `src/lib/drive/auth.ts`, `src/lib/drive/client.ts`, `src/lib/drive/sync.ts`
  - `src/ui/Settings.tsx` (lignes 27, 65–66, 94–100, 207–320, 640–690)
  - `tests/vault-ui.test.tsx`, `tests/storage-sync.test.ts`
- **Preuve** :
  - Branché et testé (demande un code secret + confirmation explicite avant écriture/suppression).
  - En revanche, `applyRestoredVaultSecrets` (`vault.ts:125`) et `DRIVE_FOLDER_NAME` (`drive/sync.ts`) sont signalés inutilisés en externe par `knip`, et `SCOPES` (`drive/auth.ts`) n’est utilisé qu’en interne.
  - La fonctionnalité fait partiellement double emploi avec la sauvegarde locale JSON et la synchro Firestore (sauf pour stocker la **clé Gemini chiffrée**, que Firestore ne stocke volontairement pas).
- **Données utilisateur concernées** :
  - Fichier chiffré `VAULT_FILE_NAME` dans le dossier Drive de l’utilisateur (non touché si on retire l’UI).
  - `localStorage` : `geminiKey`, préférences Drive.
- **Avis** : **Garder** si tu tiens à retrouver ta clé Gemini chiffrée entre ton iPad et ton PC ; **supprimer** si tu acceptes de coller ta clé une fois par appareil (gain net d’environ `400` lignes de code et de toute la surface OAuth Drive).

### 3. Flux RSS Cahier de Prépa & raccourci S2I Achard
- **Fichiers** :
  - `src/lib/cours/kholle.ts` (`471` l. — mélange flux RSS, appariement TD, liens statiques `S2I_ACHARD_MPSI_RESOURCES` et appels Gemini khôlles/TD)
  - `src/ui/KhollesTd.tsx` (`850` l.)
  - `src/App.tsx` (horloge RSS en barre haute : lignes 96–98, 139–151, 458, 484–488, 526–528)
  - `src/ui/Settings.tsx` (ligne 711 : URL RSS)
- **Preuve** :
  - **Flux RSS** : réellement branché (barre haute + recherche/appariement TD dans `KhollesTd.tsx`), mais souvent bloqué par CORS dans le navigateur pour télécharger les PDF directement.
  - **Raccourci S2I Achard** : **liste statique de 4 liens pointant tous exactement vers la même URL** `http://s2i.cpge.achard.free.fr/` (en HTTP non chiffré ! `src/lib/cours/kholle.ts:21–47`). Aucune synchronisation ni recherche réelle.
- **Données utilisateur concernées** :
  - `localStorage` : `cahierPrepaRssUrl`, `sequentia.rss.cache`, `sequentia.rss.cache.at`.
- **Avis** :
  - **Flux RSS & appariement TD** : **Garder** (maintenant corrigé pour les séries `A`/`B`, thèmes différents, `2026_2027`, `cor`/`énoncé`), mais **sortir l’horloge RSS de la barre haute** si tu veux une barre plus épurée (à trancher).
  - **Raccourci S2I Achard (`S2I_ACHARD_MPSI_RESOURCES`)** : **Supprimer ou réduire à un seul lien simple** (inutile d’avoir 4 cartes qui ouvrent la même page d’accueil HTTP).

### 4. Labo schéma (`SchemaLabModal.tsx`)
- **Fichiers** :
  - `src/ui/SchemaLabModal.tsx` (`506` l.)
  - Monté dans `src/ui/Cours.tsx` (lignes 46, 1557) et `src/ui/Settings.tsx` (lignes 16, 799)
- **Preuve** :
  - Outil autonome de mise au point (coller une capture, comparer Original / Nettoyé / SVG v1 / SVG v2 / Planche QA).
  - Double l’interface avec le bouton **Générer / Régénérer SVG** directement dans le cours (`Cours.tsx`), même s’il reste utile pour tester des prompts ou valider des exemples de référence.
- **Données utilisateur concernées** : aucune donnée persistée.
- **Avis** : **Garder** temporairement si tu veux nous fournir 1 à 2 SVG validés (few-shot) ; **supprimer** une fois la qualité des schémas stabilisée (`-506` lignes).

### 5. Doublons confirmés dans le code
| Fonctionnalité en double | Emplacements | Preuve | Données | Avis |
|---|---|---|---|---|
| Génération SVG Gemini | `generateFigureSvgWithGemini` (`figureBlocks.ts:301`) vs `runUniversalFigurePipeline` (`figureQuality.ts`) | Aucun appel UI de `generateFigureSvgWithGemini` ; utilisé uniquement dans `tests/cours.test.ts:580`. | Aucune | **Supprimer** `generateFigureSvgWithGemini` (migrer son test sur `runUniversalFigurePipeline` ou `extractCleanSvg`). |
| Téléchargement de texte | `downloadText` (`Generate.tsx:79`) vs `shareOrDownloadTextFile` / `triggerDownload` (`storage/share.ts`) | `downloadText` est une copie locale exportée inutilisée ailleurs. | Aucune | **Supprimer** l’export dupliqué et réutiliser `storage/share.ts`. |
| `slugify` | `src/lib/slug.ts:1` vs re-export `src/lib/relire/valider.ts` | `knip` confirme que le re-export dans `valider.ts` est inutilisé. | Aucune | **Supprimer** le re-export. |
| `dismissJob` | `src/lib/jobs/store.ts` vs re-export `src/ui/runCours.ts:264` | `knip` confirme que le re-export dans `runCours.ts` est inutilisé. | Aucune | **Supprimer** le re-export. |

---

## b) Code mort (résultat `npx knip` vérifié à la main)

- **Fichiers entièrement inutilisés** : **0** (`knip` n’a remonté aucun fichier orphelin).
- **Dépendance potentiellement inutile (`package.json`)** :
  - `@types/katex` (`devDependencies`) : à vérifier manuellement avant retrait (peut être utile selon `tsconfig` si `katex` n’embarque pas tous ses types — ne pas toucher sans `tsc -b`).
- **64 exports inutilisés en externe / 25 types inutilisés** — tri manuel :
  - **Vraiment supprimables (aucun appel hors fichier ni test requis)** :
    - `src/ui/fx.tsx` : `Magnetic`
    - `src/ui/kit.tsx` : `Stepper`
    - `src/ui/icons.tsx` : `Atom`, `Flask`, `Lightning`, `Translate` (après vérification visuelle qu’aucun composant dynamique ne les référence)
    - `src/ui/Generate.tsx` : `downloadText` (remplacé par `storage/share.ts`)
    - `src/ui/runCours.ts` : `dismissJob` (re-export inutile)
    - `src/lib/relire/valider.ts` : `slugify` (re-export inutile)
    - `src/ui/AppLogo.tsx` : `DEFAULT_BRAND_LOGO_SRC` (retirer seulement le mot-clé `export`)
    - `src/ui/OfflineIndicator.tsx` : `useOnlineStatus` (idem : usage interne ou retirer `export`)
  - **Faux positifs / API testée ou interne (NE PAS supprimer)** :
    - Exports utilisés par les tests ou destinés à la synchro/sécurité : `wordsOf`, `extractPdfPages`, `normalizeMathMacrosInExpr`, `detectMaskableLabel`, `renderRichMarkdown`, `saveCoursJson` (appelé dans `save.ts:46`), `bodeToSvg`, `circuitSpecToSvg`, `composeSideBySideBoard`, `UNIVERSAL_SVG_DRAWING_GUIDE`, `BACKUP_VERSION`, `isAllowedCorpusPath`, `shareOrDownloadTextFile`, `abbreviationIdFor`, `tombstoneIdFor`, `pushCloud*`, `deleteCloudCorpusItem`, `recordCloudTombstone`, `getActiveSyncUid`, `MAX_SYNC_ITEMS_QUERY`, `DRAFT_SYNC_PREFIX`, `ALLOWED_TASK_MODEL_KEYS`.
    - Beaucoup de ces `export` peuvent simplement redevenir privés (sans `export`), sans aucun risque fonctionnel ni perte de code.

---

## c) Découpage proposé des gros fichiers

> Les découpages ne commencent **qu’après** les suppressions validées en section (a).

| Fichier actuel | Lignes | Modules cibles & rôle |
|---|---|---|
| `src/theme/primitives.css` | `3 863` | `tokens.css` (variables couleurs/typo/rayons), `surfaces.css` (cartes/boutons/champs/menus), `nav-dock.css` (dock & capsule flottante + safe-area), `motion.css` (keyframes & reduced-motion). |
| `src/theme/design.css` | `3 759` | `layout.css` (grilles & responsive), `cours-editor.css` (split-screen & aperçu Markdown), `cours-pdf.css` (styles d’impression A4), `library-review.css` (bibliothèque, relecture, modales). |
| `src/ui/Cours.tsx` | `1 560` | `CoursImportPanel.tsx` (dépôt PDF/photos, fusion multi-PDF, options, `Imports en cours`), `CoursEditorHeader.tsx` (métadonnées matière/niveau/chapitre & actions), `CoursRepairBar.tsx` (réparation Gemini, doublons, `[illisible]`, `Plus d’outils`), `coursPdfCapture.ts` (`renderPdfPage` + `captureSourcePageForGemini` avec `loadingTask.destroy()`). |
| `src/ui/Library.tsx` | `1 510` | `LibrarySidebar.tsx` (filtres & liste), `LibraryFichePane.tsx` (aperçu/actions fiche), `LibraryCoursPane.tsx` (aperçu/actions cours & mode lecture), `useLibraryActions.ts` (suppression, reclassement, export). |
| `src/lib/cours/figureSvg.ts` | `1 319` | `circuitSvg.ts` (primitives IEC & `circuitSpecToSvg`), `bodeSvg.ts` (`bodeToSvg`), `eratostheneSvg.ts` (crible dynamique), `figureJson.ts` (`parseLenientJson`, détection `graphe`/`circuit`), `figureDom.ts` (`buildFigureEl`, `buildDualFigureEl`). |
| `src/lib/cours/preview.ts` | `1 024` | `pageBreaks.ts` (`mergePdfScanPageBreaks`, `extractCoursTitle`, `extractCoursToc`), `inlineMarkdown.ts` (`renderRichMarkdown`, `findInlineClose`), `htmlTableDom.ts` (convertisseur `<table>` HTML sûr), `preview.ts` (orchestrateur `renderMarkdownPreview`). |
| `src/lib/cours/figureQuality.ts` | `854` | `scanCleanup.ts` (nettoyage polycopié pixels/canvas), `svgGeometryQa.ts` (`getBBox` & auto-élargissement `viewBox`), `figurePrompts.ts` (`buildGenerationPrompt`, `buildVisualQaPrompt`), `figureQuality.ts` (pipeline borné). |
| `src/lib/cours/kholle.ts` | `471` | `rss.ts` (parseur RSS, cache, `matchRssItems`, `findPairedRssItem`), `kholleAi.ts` (appels Gemini khôlle/TD/fusion). |

---

## d) Étapes petites et ordonnées (suppressions avant découpages)

1. **Nettoyage du code mort trivial** (`Magnetic`, `Stepper`, re-exports `slugify`/`dismissJob`, `downloadText` dupliqué, icônes inutilisées).
   - *Vérification* : `npm run build` + `npx vitest run`.
2. **Retrait des doublons fonctionnels validés** (`generateFigureSvgWithGemini` → migré vers `runUniversalFigurePipeline`, simplification `S2I_ACHARD_MPSI_RESOURCES`).
   - *Vérification* : `npx vitest run tests/cours.test.ts tests/cpge-upgrade.test.ts tests/reconnaissance.test.ts`.
3. **Suppressions optionnelles selon ton choix** :
   - *(3a)* Synchro GitHub & `remoteJob` (si abandonnée) → `tests/ui.test.tsx`, `tests/gemini-generate.test.ts`, `tests/storage-sync.test.ts`.
   - *(3b)* Coffre Google Drive (si abandonné) → `tests/vault-ui.test.tsx`, `tests/storage-sync.test.ts`.
   - *(3c)* Labo schéma `SchemaLabModal` (si abandonné) → `tests/based-scanner-cours.test.tsx`, `npm run build`.
   - *(3d)* Horloge RSS en barre haute (gardée dans `Khôlles & TD` uniquement) → `tests/ui.test.tsx`, `tests/cpge-upgrade.test.ts`.
4. **Découpage des modules métier purs** (`figureSvg.ts` → `preview.ts` → `figureQuality.ts` → `kholle.ts`).
   - *Vérification* : `npx vitest run tests/cours.test.ts tests/cpge-upgrade.test.ts tests/reconnaissance.test.ts` + `npm run build` après chaque fichier.
5. **Découpage des composants UI** (`Cours.tsx` → `Library.tsx`).
   - *Vérification* : `npx vitest run tests/based-scanner-cours.test.tsx tests/anki-sync-editor.test.tsx tests/pdf-export-drafts.test.tsx` + `npm run build`.
6. **Découpage CSS** (`primitives.css` → `design.css`, strictement dans le même ordre de cascade `@import`).
   - *Vérification* : `npm run build` + vérification visuelle rapide (mode sombre/clair, éditeur split-screen, barre flottante, export PDF).

---

### Arbitrages attendus avant toute suppression (Phase 3)
1. **GitHub & `remoteJob`** : [ ] Supprimer · [ ] Garder tel quel
2. **Coffre Google Drive (`vault.ts`)** : [ ] Supprimer · [ ] Garder
3. **Raccourci S2I Achard (4 liens identiques)** : [ ] Supprimer · [ ] Réduire à 1 lien
4. **Horloge RSS en barre haute** : [ ] Retirer de la barre haute (garder dans `Khôlles & TD`) · [ ] Garder
5. **Labo schéma (`SchemaLabModal.tsx`)** : [ ] Supprimer · [ ] Garder
6. **Doublons & code mort trivial** (`generateFigureSvgWithGemini`, `downloadText`, `Magnetic`, `Stepper`, re-exports) : [ ] Supprimer · [ ] Garder
