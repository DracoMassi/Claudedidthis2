# Cartographie complète des fonctionnalités — Séquentia

> **Objectif du fichier** : voir **toutes** les fonctionnalités réellement présentes dans le code aujourd’hui, comprendre **comment elles sont reliées entre elles**, et décider clairement ce qu’on **garde**, **connecte**, **change** ou **simplifie**.
>
> **Légende des statuts recommandés**
> - **GARDER** : utile, sain, au cœur de l’usage quotidien.
> - **CONNECTER** : existe déjà mais mal relié au reste (ou coupé d’un autre écran / de la synchro).
> - **CHANGER** : utile sur le papier, mais friction réelle ou comportement à revoir.
> - **SIMPLIFIER** : doublon, niche ou trop lourd par rapport au gain (à fusionner ou replier).
> - **TRANCHER** : dépend de ton usage réel (CPGE, iPad, Drive, GitHub…).

---

## 1. Vue d’ensemble : comment tout est relié

```text
                       ┌──────────────────────────┐
                       │   Barre haute & ⌘K       │
                       │  Logo · Hors-ligne · PWA │
                       │  Horloge RSS · Biblio    │
                       └────────────┬─────────────┘
                                    │
   ┌────────────┬───────────┬───────┴───────┬───────────────┬────────────┐
   ▼            ▼           ▼               ▼               ▼            ▼
GÉNÉRER      RELIRE    BIBLIOTHÈQUE    KHÔLLES & TD       COURS      RÉGLAGES
(Fiches)   (Éditeur)   (Stock & lect.) (Révision/TD)   (Scan → MD)   (Compte)
   │            ▲           ▲  │  │         ▲               │            │
   │ brouillon  │           │  │  │         │  « Créer Anki »            │
   └────────────┘           │  │  └─────────┼───────────────┘            │
        ▲                   │  │ « Réviser »│                            │
        │  références /     │  └────────────┘                            │
        │  « Refaire »      │                                            │
        └───────────────────┘                                            │
                                                                         │
          ┌──────────────────────────────┬───────────────────────────────┤
          ▼                              ▼                               ▼
   MOTEUR IA (Gemini)           RENDU & EXPORT                  STOCKAGE & SYNCHRO
   • Routeur 8 tâches           • KaTeX + SVG + Graphes         • IndexedDB local (fiches,
   • Flash-Lite par défaut      • PdfExportModal (A4 paginé,      cours, brouillons, lots)
   • Budget req/min & jour        qualité 1,5×/2×/3×, éco-encre,• localStorage (réglages)
   • Circuit breaker + retry      impression vectorielle)       • Firebase Firestore (auto :
   • Cache de lots OCR          • Export PNG / JSON / MD          profil, clé, textes, brouillons)
   • Journal local des appels   • Coffre & export Google Drive  • Google Drive (export + coffre)
                                • Partage ami (lien / fichier)  • GitHub (héritage optionnel)
```

---

## 2. Inventaire complet par écran et liens exacts

### A. Navigation globale, coquille & accès rapides (`App.tsx`, `CommandPalette`, `JobBar`, `OnboardingCard`)

| Fonctionnalité | Ce qu’elle fait | Liens avec le reste | Recommandation |
|---|---|---|---|
| **6 onglets principaux** (`Générer`, `Relire`, `Bibliothèque`, `Khôlles & TD`, `Cours`, `Réglages`) | Navigation principale avec pastille animée, conservation du scroll et de l’état entre onglets, raccourcis clavier `1`–`6`. | Pilote tous les modules ; badges de **brouillons** (sur Générer) et **imports en attente** (sur Cours) + point d’activité si un job tourne. | **GARDER** — fluide et clair. |
| **Dock flottant au scroll + barre mobile** | Navigation rapide compacte quand on descend dans une longue page ; barre basse 5 onglets sur mobile (`Relire` accessible via brouillon / Bibliothèque). | Réutilise `navOrder` des réglages et les mêmes compteurs live. | **GARDER** — vérifier si `Relire` manque parfois sur mobile. |
| **Logo Séquentia en barre haute (`AppLogo`)** | Affiche le nouveau logo PNG fourni (`Sequentia_167cd80c.png`, blanc + signature sur fond sombre, inversion automatique propre en mode clair). | Lié à `appLogo` dans Réglages (`ThemeSettings`) : les personnalisations (monogramme, texte custom ou autre image) continuent de fonctionner. | **GARDER**. |
| **Palette de commandes (`⌘K` / `Ctrl+K`)** | Recherche instantanée dans les onglets, fiches, cours et éléments du flux RSS. | Ouvre `Relire` (si fiche), `Bibliothèque` (si cours), `Khôlles & TD` (si doc RSS), ou déclenche la maj RSS. | **CONNECTER** — aujourd’hui un cours trouvé dans `⌘K` ouvre seulement l’onglet `Bibliothèque` sans ouvrir directement le cours ciblé. |
| **Horloge RSS en barre haute** | Affiche l’âge du cache RSS Cahier de Prépa et permet de rafraîchir en un clic. | Liée à `cahierPrepaRssUrl` (Réglages) et au cache consommé par `Générer` et `Khôlles & TD`. | **SIMPLIFIER** — pratique mais doublon visuel si tu n’utilises pas le RSS tous les jours (à garder discret ou repliable). |
| **Barre de tâches en arrière-plan (`JobBar`)** | Montre l’avancement d’une génération de fiche, d’un import de cours ou d’un envoi GitHub ; protège la fermeture d’onglet (`beforeunload`). | Lit `jobs/store.ts`, alimenté par `runGenerate.ts`, `runCours.ts`, `remoteJob.ts`. | **GARDER** — indispensable sur les scans longs. |
| **Indicateur hors-ligne + bouton d’install PWA** | Signale la perte réseau et propose d’installer l’app (iPad / desktop). | Lié au Service Worker PWA (`vite-plugin-pwa`, désactivé en dev). | **GARDER**. |
| **Carte d’accueil (`OnboardingCard`)** | Parcours en 2 étapes : connexion Google + filière / clé Gemini / modèle (Flash-Lite par défaut). | S’affiche tant que la clé ou la synchro manque et que l’utilisateur n’a pas fermé l’accueil. | **GARDER** — désormais simple et propre. |
| **Rappel de sauvegarde locale** | Alerte si aucun compte cloud/GitHub n’est branché et que la dernière sauvegarde JSON est ancienne. | Génère un `.sequentia.json` via `storage/backup.ts`. | **GARDER** — sécurité utile en mode 100 % local. |

---

### B. Onglet `Générer` (`Generate.tsx`, `runGenerate.ts`, `ProgramAndRefsPanel.tsx`)

| Fonctionnalité | Ce qu’elle fait | Liens avec le reste | Recommandation |
|---|---|---|---|
| **Formulaire de brief (matière, niveau, chapitre, sujet, format fiche/post)** | Décrit la fiche à créer (avec sélecteur radial de matière). | Envoie le brief à `runGenerate.ts` (boucle Gemini multi-tours) ; pré-remplissable par « Refaire » depuis `Bibliothèque` ou `Relire`. | **GARDER**. |
| **Boucle de génération & vérification (jusqu’à 4 tours)** | Gemini génère le JSON de la fiche, valide le schéma + KaTeX + débordement, puis corrige. | Utilise `gemini/router.ts` (`fiche_stem`, puis `deep_proof` si besoin), `schema/validate.ts`, `schema/lint.ts`, `render/renderFiche.ts`. Dépose un **brouillon** dans IndexedDB. | **CHANGER** — vérifier que le prompt et le budget restent légers avec Flash-Lite et mieux montrer **ce qui a été corrigé** entre chaque tour. |
| **Panneau Programme officiel & Manuels de référence (`ProgramAndRefsPanel`)** | Charge un programme (ex. MPSI) et des fichiers de référence pour cadrer la fiche et vérifier la couverture. | Alimente `generate/programmes.ts`, `generate/referenceDocs.ts`, `generate/coverage.ts` ; partagé aussi avec `Cours`. | **CONNECTER** — clarifier la persistance des manuels de référence entre `Générer` et `Cours` pour ne pas les ré-importer deux fois. |
| **Panier de références (`refs`)** | Récupère des blocs précis d’autres fiches (« Reprendre » / « Envoyer en référence ») pour bâtir une nouvelle fiche cohérente. | Alimenté par `Bibliothèque` et `Relire`, stocké en IndexedDB, injecté dans `runGenerate.ts`. | **GARDER** — vrai atout différenciant. |
| **Injection depuis flux RSS Cahier de Prépa** | Recherche un document récent du prof pour amorcer le sujet. | Lit le cache RSS partagé avec `Khôlles & TD`. | **SIMPLIFIER** — vérifier si utile ici ou à laisser uniquement dans `Khôlles & TD` / `Cours`. |
| **Liste des brouillons** | Affiche les fiches générées non validées, ouvre dans `Relire`, permet suppression groupée. | Stockée dans IndexedDB + **désormais synchronisée via Firebase** entre ordinateur et iPad. | **CONNECTER** — ajouter la **suppression synchronisée** (tombstones) pour qu’un brouillon supprimé sur l’iPad ne revienne pas depuis le PC. |
| **Tiroir HUD de progression en direct** | Montre le flux texte / étapes pendant la génération (`LiveProgress`, `streamPreview.ts`). | Connecté au job `generate` de `JobBar`. | **GARDER**. |

---

### C. Onglet `Relire` (`Review.tsx`, `src/lib/relire/*`, `src/lib/render/*`)

| Fonctionnalité | Ce qu’elle fait | Liens avec le reste | Recommandation |
|---|---|---|---|
| **Éditeur visuel de blocs (type Notion)** | Ajouter, dupliquer, monter/descendre, supprimer des blocs (`définition`, `théorème`, `démonstration`, `méthode`, `formule`, `exemple`, `propriétés`, `graphe`, `figure`, `question_cours`, `contre_exemple`, `formulaire`, `algorithme`). | Re-rend en direct via `renderFiche.ts` ; templates dans `relire/blockTemplates.ts`. | **GARDER** — cœur du confort de relecture. |
| **Aperçu fiche à l’échelle (`FitPreview`) & mode lecture desktop** | Bascule édition / côte-à-côte / aperçu seul, zoom et navigation de pages. | Utilise `renderFiche.ts`, `useFicheStyle.ts` (palette, polices, tailles, layout). | **GARDER**. |
| **Contrôles automatiques & liste de contrôle** | Valide le JSON, KaTeX, le débordement de page, et propose des cases de relecture humaine avant enregistrement. | `relire/valider.ts`, `relire/checklist.ts`, `schema/validate.ts`. | **CHANGER** — en cas de débordement d’une page, proposer un **bouton d’action rapide** (ajuster la taille / couper en 2 pages) au lieu d’un simple avertissement. |
| **Personnalisation rapide du style** | Palette, typo, expert, layout (via `PaletteQuick`, `FichePaletteSettings`, etc.). | Modifie `localStorage` (`ficheCouleurs`, `fichePolices`, `ficheTailles`, `ficheLayout`) et émet `sequentia-settings-changed`. | **CONNECTER** — ces réglages d’apparence ne sont **pas encore synchronisés** dans Firebase entre PC et iPad. |
| **Enregistrement dans Bibliothèque / Refaire / Générer à partir de** | Sauve la fiche finale dans le corpus local (+ push cloud auto si connecté) ou renvoie vers `Générer`. | Écrit via `storage/corpus.ts` → déclenche `firebase/sync.ts` si connecté. | **GARDER**. |
| **Bouton `Exporter en PDF`** | Ouvre `PdfExportModal` avec aperçu A4 paginé, qualité 1,5× / 2× / 3×, éco-encre N&B, impression vectorielle. | Partagé avec `Cours` et `Bibliothèque`. | **GARDER** (bugs d’impression et de scroll déjà corrigés). |
| **Import direct de JSON externe** | Importer une fiche `.json` dans `Relire`. | `relire/importer.ts` + présent aussi dans `Bibliothèque`. | **SIMPLIFIER** — un seul point d’entrée d’import (Bibliothèque) suffit souvent. |

---

### D. Onglet `Bibliothèque` (`Library.tsx`, `CoursReader.tsx`, `src/lib/library/*`)

| Fonctionnalité | Ce qu’elle fait | Liens avec le reste | Recommandation |
|---|---|---|---|
| **Catalogue local unifié (Fiches + Cours)** | Recherche, filtres (matière, type, niveau), compteurs et ouverture des documents. | Lit `storage/corpus.ts` (IndexedDB) + réagit à la synchro Firebase et (en option) GitHub. | **GARDER**. |
| **Lecteur de cours intégré (`CoursReader`)** | Lecture propre avec KaTeX, sommaire auto, schémas SVG, mode lecture confortable. | Alimenté par le Markdown des cours sauvés depuis `Cours`. | **GARDER**. |
| **Actions groupées (sélection multiple)** | Suppression multiple avec confirmation, reclassement, actions par lot. | Met à jour le corpus local (+ synchro si connecté). | **CONNECTER** — propager les suppressions dans Firebase (tombstones). |
| **Reclassification rapide** | Change matière / niveau / chapitre d’une fiche ou d’un cours existant. | Réécrit le chemin dans `corpus`. | **GARDER**. |
| **Passerelles vers les autres onglets** | `Modifier` (→ `Relire` ou `Cours`), `Réviser` (→ `Khôlles & TD`), `Refaire` / `Envoyer en réf.` (→ `Générer`). | Orchestré par les callbacks de `App.tsx`. | **GARDER** — c’est ce qui rend l’app cohérente. |
| **Exports & partage** | `Exporter en PDF` (`PdfExportModal`), export **PNG**, **Drive PDF** (`DriveConfirmModal` + `drive/client.ts`), **Imprimer**, **partage ami** (`storage/share.ts`). | Utilise `export/*`, `drive/*`, `storage/share.ts`. | **SIMPLIFIER** — regrouper PNG / PDF / Drive PDF / Imprimer / Partage autour de la même fenêtre d’export pour éviter 4 boutons concurrents. |
| **Import de fichiers `.md` / `.json`** | Ajoute un cours ou une fiche partagée sans écraser les fichiers existants. | Aligne sur `storage/corpus.ts`. | **GARDER**. |
| **Taille du fichier (`Library.tsx` : ~1 500 lignes)** | Contient liste, filtres, lecteur, modals, imports, exports, actions groupées, menus PDF. | Tout en un seul composant. | **CHANGER** — découper en 4 sous-composants (`LibraryList`, `LibraryReader`, `LibraryBulkBar`, `LibraryItemMenu`) pour faciliter la maintenance. |

---

### E. Onglet `Cours` (`Cours.tsx`, `DocumentScanner.tsx`, `AbbreviationBanner.tsx`, `runCours.ts`)

| Fonctionnalité | Ce qu’elle fait | Liens avec le reste | Recommandation |
|---|---|---|---|
| **Scanner caméra / PDF / photos (`DocumentScanner`)** | Importe PDF ou photos, recadrage en perspective 4 coins, filtre document (contraste/N&B), réordonnancement de pages, compression PDF. | Utilise `scan/enhance.ts` et `pdfjs.ts` ; envoie les lots à `ImportQueue`. | **GARDER** — très fort pour les polycopiés / notes papier. |
| **File d’import par lots avec cache & reprise auto** | Découpe le document en lots de N pages, transcrit via Gemini (`ocr_scan`), met en cache chaque lot (0 token si relancé), vérifie (`verifyLot`), reprend auto jusqu’à 3 fois. | `cours/queue.ts`, `cours/lotCache.ts`, `cours/transcribe.ts`, `cours/verify.ts`. | **CHANGER** — ajouter une **action par lot** (relancer uniquement un lot « À contrôler » sans tout retraiter) et rendre plus lisible la progression. |
| **Détection d’abréviations & lexique (`AbbreviationBanner`)** | Repère les abréviations ambiguës du prof/élève et permet de les valider/compléter dans un glossaire réutilisé. | `cours/abbreviations.ts` + tâche Gemini `abbreviations`. | **CONNECTER** — synchroniser le glossaire personnel dans Firebase pour le partager entre PC et iPad. |
| **Audit & auto-correction du rendu final** | Après scan complet, Gemini (`layout`) contrôle les pages/Markdown/KaTeX et auto-corrige (`auditAndRepairFinalCours`, `renderSnapshot.ts`). | `runCours.ts` → `cours/repair.ts`. | **CHANGER** — **priorité haute** : aujourd’hui si l’audit échoue il retombe en silence sur un nettoyage basique. Ajouter un **diff Avant / Après** + bouton « Relancer l’audit visuel ». |
| **Éditeur Split-Screen Markdown + aperçu KaTeX** | Édition directe du cours avec barre d’inserts rapides (définition, théorème, `+ Schéma circuit`, `+ Graphe SVG`, notes de marge). | `cours/preview.ts`, `cours/figureSvg.ts`, `graph/plot.ts`. | **GARDER**. |
| **Barre de réparation assistée & appui programme / Wikipedia** | Consigne libre de réécriture/mise en page, comparaison avec programme/références, enrichissement Wikipedia. | `cours/repair.ts`, `cours/wikipedia.ts`, `generate/programmes.ts`. | **GARDER** — mais replier les options rares (Wikipedia) pour alléger la barre. |
| **Bouton `Exporter le rendu en PDF` & `Créer Anki`** | Ouvre `PdfExportModal` (avec Wellnote : marge 35 %, espaces, double, papier blanc/pointillé/quadrillé, entraînement vierge) ou envoie vers `Khôlles & TD`. | `PdfExportModal.tsx`, `export/coursPdf.ts`, `App.tsx` → `KhollesTd.tsx`. | **GARDER**. |
| **Taille du fichier (`Cours.tsx` : ~1 140 lignes)** | Mélange formulaire d’import, file de lots, éditeur split-screen, barre de réparation et modales. | Monolithe. | **CHANGER** — découper en sous-composants (`CoursImportForm`, `CoursLotQueue`, `CoursEditor`). |

---

### F. Onglet `Khôlles & TD` (`KhollesTd.tsx`, `src/lib/cours/kholle.ts`)

| Fonctionnalité | Ce qu’elle fait | Liens avec le reste | Recommandation |
|---|---|---|---|
| **Génération de programmes de khôlle & fiches de TD** | À partir d’un cours/fiche ou de fichiers joints, structure questions de cours, preuves masquables et corrections d’exercices. | Tâche Gemini `td_kholle` ; reçoit un seed depuis `Bibliothèque` (`Réviser`) ou `Cours` (`Créer Anki`). | **GARDER**. |
| **Fusion poly officiel + notes manuscrites** | Aligne un polycopié et tes notes personnelles pour produire une version consolidée. | Tâche Gemini `fusion` + zones de dépôt de fichiers. | **GARDER**. |
| **Révélation par tapotement (active recall)** | Masque/démasque preuves et réponses pour réviser en autonomie (ou export Anki). | Lié aux cours/fiches générés. | **GARDER** — très adapté à l’iPad. |
| **Flux RSS Cahier de Prépa + raccourci S2I Achard** | Liste et filtre les documents publiés par les profs. | Partagé avec l’horloge de la barre haute et `Générer`. | **TRANCHER** — très spécifique à une classe/prof (S2I Achard). À garder uniquement si tu t’en sers vraiment chaque semaine, sinon à rendre optionnel/configurable. |
| **Sauvegarde de l’historique / cartes** | Vérifier que chaque khôlle/TD généré est bien retrouvable ensuite. | Vérifier la persistance entre sessions et la synchro cloud. | **CONNECTER** — aujourd’hui la plupart des résultats partent ou restent dans l’écran sans bibliothèque dédiée « Mes khôlles ». |

---

### G. Onglet `Réglages` (`Settings.tsx` + panneaux de thème / layout / compte)

| Fonctionnalité | Ce qu’elle fait | Liens avec le reste | Recommandation |
|---|---|---|---|
| **Compte Google & synchro cloud auto (Firebase)** | Connexion Google, synchro profil + clé Gemini privée + fiches/cours texte + brouillons + qualité PDF / éco-encre. | `useAccount.ts`, `firebase/client.ts`, `firebase/sync.ts`, `firestore.rules`. | **GARDER** — cœur du multi-appareils. |
| **Choix du modèle Gemini (visible) + routage 8 tâches** | Modèle principal (`Flash-Lite` par défaut), secours, mode auto/manuel, choix fin par tâche. | `gemini/router.ts`, consommé par `runGenerate`, `runCours`, `KhollesTd`. | **GARDER** — conforme à ta préférence Flash-Lite. |
| **Limites de quota & journal d’appels** | Plafonds req/min, req/jour, taille de lot (`lotPages`), journal de consommation local. | `gemini/budget.ts`, `gemini/circuit.ts`, `gemini/journal.ts`. | **GARDER** — rassurant sur le tier gratuit. |
| **Apparence de l’app & des fiches** | Thème UI, densité, ordre de navigation, palette/polices/tailles/layout des fiches. | `ThemeSettings`, `LayoutSettings`, `FichePaletteSettings`, `FicheTypoSettings`, `FicheExpertSettings`. | **CONNECTER** (optionnel) — synchroniser si tu veux les mêmes réglages sur iPad. |
| **Google Drive (export & coffre chiffré)** | Auth OAuth client, explorateur `DrivePickerPanel`, export PDF, coffre chiffré `appDataFolder`. | `drive/auth.ts`, `drive/client.ts`, `drive/sync.ts`, `drive/vault.ts`. | **TRANCHER** — utile si tu veux vraiment ranger tes PDF sur Drive ; sinon ça fait **double emploi** avec la synchro Firebase (sauf pour l’export PDF visible dans ton Drive). |
| **Sauvegarde locale manuelle (`.sequentia.json`)** | Export / import complet local. | `storage/backup.ts`. | **GARDER** (déjà replié dans « Options avancées »). |
| **Synchronisation GitHub (héritage)** | Dépôt GitHub, diagnostic, chargement de polices distantes (`Andaluz`, `Melbourne`), `remoteJob`. | `github/*`, `remote/*`, `storage/fontSync.ts`. | **SIMPLIFIER / TRANCHER** — si tu utilises désormais Firebase + Drive, GitHub est une **4e couche de stockage** qui complexifie tout le code (à supprimer ou isoler strictement pour les polices). |

---

## 3. Diagnostic global des 4 couches de stockage / synchro

C’est le point architectural le plus important à clarifier aujourd’hui :

| Couche | Ce qu’elle stocke | Utilisée par | Verdict |
|---|---|---|---|
| **1. Local (`IndexedDB` + `localStorage`)** | Tout (fiches, cours, brouillons, lots OCR, cache, réglages, polices) | Toute l’app (hors-ligne inclus) | **GARDER** (source de vérité rapide). |
| **2. Firebase Firestore** | Profil, clé Gemini privée, fiches/cours texte, **brouillons**, qualité PDF, éco-encre | Multi-appareils PC ↔ iPad auto | **GARDER + FINIR** (ajouter suppressions multi-appareils + glossaire + styles de fiche si voulu). |
| **3. Google Drive** | Export PDF dans tes dossiers + coffre chiffré optionnel | `Bibliothèque`, `Réglages` | **TRANCHER** : garder pour **export PDF dans Drive**, mais **abandonner le coffre chiffré** si Firebase te suffit. |
| **4. GitHub** | Ancien backend de corpus + polices custom | `Réglages` (avancé), `App.tsx`, `remoteJob.ts` | **SIMPLIFIER** : à garder uniquement si tu tiens à versionner ton corpus sur GitHub, sinon à retirer pour alléger toute l’app. |

---

## 4. Points techniques & UX concrets à traiter en priorité

1. **Audit visuel Avant/Après dans `Cours`** *(priorité 1 — ton point de friction quotidien)* :
   - Remplacer le fallback silencieux d’`auditAndRepairFinalCours` par un état clair (`Corrigé` / `Partiel` / `Échec`), un **diff Avant / Après**, un bouton **Relancer l’audit**, et la possibilité de **relancer uniquement un lot douteux**.
2. **Suppressions synchronisées (tombstones) dans Firebase** *(priorité 2)* :
   - Aujourd’hui, supprimer une fiche, un cours ou un brouillon hors ligne sur l’iPad peut le faire réapparaître au prochain pull depuis le PC.
3. **Unifier encore mieux l’export dans `Bibliothèque`** *(priorité 3)* :
   - Mettre PDF (aperçu A4), PNG, Drive PDF et Partage dans le même flux cohérent au lieu de boutons éparpillés.
4. **Corriger le lien `⌘K` → ouverture directe du cours** *(gain rapide)* :
   - Ouvrir directement le cours choisi dans `CoursReader` au lieu d’afficher juste l’onglet `Bibliothèque`.
5. **Nettoyage & découpage progressif** :
   - Découper `Library.tsx` (~1 500 l.), `Cours.tsx` (~1 140 l.), `KhollesTd.tsx` (~850 l.).
   - Archiver ou supprimer les anciens fichiers `.patch` présents à la racine (`0002-*.patch` … `0006-*.patch`, `sequentia-ux-refonte.patch`) s’ils ne servent plus.
6. **Synchroniser (si souhaité) les données secondaires** :
   - Glossaire d’abréviations (`abbreviations.ts`), préférences visuelles des fiches (`fichePalette`, `fichePolices`, `ficheTailles`, `ficheLayout`), et historique de `Khôlles & TD`.

---

## 5. Décisions rapides à cocher avant de coder

- [ ] **GitHub** : [ ] Garder (avancé) · [ ] Retirer complètement (sauf polices éventuelles)
- [ ] **Google Drive** : [ ] Garder uniquement l’export PDF · [ ] Garder aussi le coffre chiffré · [ ] Retirer
- [ ] **RSS Cahier de Prépa & S2I Achard** : [ ] Garder tel quel · [ ] Rendre optionnel (hors barre haute par défaut)
- [ ] **Synchro Firebase à ajouter** : [ ] Suppressions (tombstones) · [ ] Glossaire d’abréviations · [ ] Styles de fiches
- [ ] **Prochain gros chantier** : [ ] Avant/Après + relance par lot dans `Cours` · [ ] Refonte visuelle de `Relire` · [ ] Unifier les exports PNG/Drive dans la modale PDF · [ ] Découpage des gros fichiers

---

## 6. Journal des mises à jour (à tenir à jour à chaque chantier)

> **Règle de suivi** : à chaque ajout, fusion, suppression ou changement de lien entre fonctionnalités, mettre à jour le tableau concerné ci-dessus et ajouter une ligne ici.

| Date | Changement | Impact sur les liens |
|---|---|---|
| **2026-12-23** | Création de la cartographie complète des fonctionnalités et des 4 couches de stockage. | Base de référence. |
| **2026-12-23** | Nouveau logo Séquentia en haut à gauche (`public/assets/aistudio/Sequentia_167cd80c.png`), adapté automatiquement au mode sombre et au mode clair. | `AppLogo.tsx` → barre haute `App.tsx` ; surcharge possible dans `ThemeSettings.tsx`. |
| **2026-12-24** | Prise en compte de l’audit web / sécurité : favicon PNG (`icon-192.png`) au lieu de SVG, coquille HTML sémantique dans `index.html` (`header`, `nav`, `main`, `h1`, `section`, `footer`), en-têtes HTTP de sécurité dans `vercel.json` (CSP, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), retrait de `JetBrains Mono` des styles UI ordinaires (conservé en option pour les fiches) et remplacement des points médians `·` par des séparateurs français naturels (`—`, `,`). | `index.html`, `vercel.json`, `design.css`, `primitives.css`, `App.tsx` et composants UI principaux. |
| **2026-12-24** | Diagnostic et fiabilisation de la connexion Google : messages d’erreur Firebase précis en français (notamment `auth/unauthorized-domain` avec le nom exact du domaine, pop-up bloquée, réseau, cookies), sélecteur de compte (`select_account`), `Cross-Origin-Opener-Policy: same-origin-allow-popups` dans `vercel.json`, et `https://www.gstatic.com` dans `script-src`. | `src/lib/drive/auth.ts` → `useAccount.ts` et `useDriveAuth.ts`, `vercel.json`, `index.html`. |
| **2026-12-24** | Nouvelle icône d’application Séquentia (`#DD0033`, `S` blanc) régénérée pour tous les formats web et PWA (`icon-192.png`, `icon-512.png`, `apple-touch-icon.png` fond plein, `pwa-maskable-512x512.png` avec marge de sécurité). | `public/*`, `index.html`, manifeste PWA (`vite.config.ts`). |
| **2026-12-24** | Titre d’onglet et nom PWA simplifiés en `Séquentia` uniquement. | `App.tsx`, `vite.config.ts` (déjà `Séquentia` dans `index.html`). |
| **2026-12-24** | Ajout du générateur SVG exact **Crible d’Ératosthène** (dynamique pour toute borne 10–120, sans appel IA) à la place de l’encart générique `SCHÉMA DU COURS`. | `src/lib/cours/figureSvg.ts` → `preview.ts`, `tests/cours.test.ts`. |
| **2026-12-24** | Schémas adaptatifs complets (3 niveaux + choix utilisateur) : (1) consignes d’import/réparation demandant des blocs ` ```svg ` pour tout schéma structuré ; (2) bouton **Générer le schéma** / **Régénérer** à la demande via Gemini (avec image de la page source) sur les encarts de secours et SVG ; (3) modale de découpe/import (`FigureCropModal`) et bloc Markdown `:::figure` permettant de basculer librement entre **Mon schéma** et **Schéma généré** (choix respecté à l’export PDF, boutons masqués à l’impression). | `src/lib/cours/figureBlocks.ts`, `figureSvg.ts`, `preview.ts`, `checks.ts`, `transcribe.ts`, `repair.ts`, `FigureCropModal.tsx`, `Cours.tsx`, `design.css`, `tests/cours.test.ts`. |
| **2026-12-24** | Refonte typographique & impression des cours PDF : police compacte façon polycopié CPGE (`11 px`, marges A4 réduites `10×11 mm`), `Démonstration` séparée en style aéré à filet gauche (sans encadré lourd), `break-inside: avoid` pour ne plus couper les encadrés, `overflow: visible` à l’impression pour éviter de tronquer les équations larges, et nettoyage des `$1$` / `$50$` dans le crible d’Ératosthène et les légendes. | `src/theme/design.css`, `src/lib/export/coursPdf.ts`, `src/lib/cours/preview.ts`, `src/lib/cours/figureSvg.ts`, `tests/cours.test.ts`. |
| **2026-12-24** | Intégration du **kit typographique PDF Maths (4 passes verrouillées)** : normalisation auto des macros (`\R`, `\N`, `\Z`, `\card`, `\eps`), micro-typographie française (`$276$ av. J.-C.` → `276 av. J.-C.`, `de $1$ à $50$` → `de 1 à 50`, espaces insécables), détection auto des **sections dupliquées** (`checkMarkdown`) et des **équations `$$` trop larges**, styles SVG verrouillés (`MATH_SVG_STYLE_RULES`), guide `MATH_PDF_KIT.md`, et alignement de `COURS_PAD_X = 44` dans `renderSnapshot.ts`. | `src/lib/cours/mathPdfKit.ts`, `MATH_PDF_KIT.md`, `checks.ts`, `repair.ts`, `figureBlocks.ts`, `coursPdf.ts`, `renderSnapshot.ts`, `tests/cours.test.ts`. |
| **2026-12-24** | Correction de l’amplification des **doublons** en réparation Gemini + déduplication déterministe : ajout de `deduplicateCoursMarkdown` et `nonEmptyPageMarkers` (0 token IA, supprime titres répétés, blocs dupliqués et pages vides consécutives tout en conservant la version la plus riche comme les tableaux de divisions), adaptation de `shouldAcceptRepairedMarkdown` (compare à la version dédupliquée et n’exige que les repères de page non vides), déduplication *avant* et *après* découpage dans `repairCoursWithGemini`/`optimizeCoursLayoutForPdf`, consigne explicite anti-complétion en double dans les prompts, et bouton **Supprimer les doublons (N)** en 1 clic avec annulation dans `Cours`. | `src/lib/cours/mathPdfKit.ts`, `src/lib/cours/repair.ts`, `src/ui/Cours.tsx`, `tests/cours.test.ts`. |
| **2026-12-24** | Correction des **pages 6–10 sautées / décalées** sur les gros PDF manuscrits (ex. `Polyno_mes_a502517e.pdf`) : (1) correspondance explicite `page 1 du fichier = <!-- page N -->` dans `transcriptionPrompt` et normalisation déterministe `normalizeSinglePageMarker` ; (2) détection des **pages vides** dans `verifyLot` (`findEmptyPages`) même sans couche texte ; (3) **reprise automatique page par page** dans `ImportQueue` dès qu’une page est manquante, vide, décalée ou tronquée (avec isolation des échecs par page pour ne plus perdre tout un lot) ; (4) validation `hasValidPages` + bump de version `v: 2` dans `lotCache` pour ne plus rejouer un lot corrompu ; (5) plafond adaptatif **8 Mo/lot** dans `splitPdf` lors de l’import. | `src/lib/cours/chunk.ts`, `transcribe.ts`, `verify.ts`, `queue.ts`, `src/ui/runCours.ts`, `src/ui/Cours.tsx`, `tests/cours.test.ts`. |
| **2026-12-25** | Pipeline **schémas universel** (sans catalogue rigide) + **nettoyage polycopié** + **Labo schéma** : (1) module `figureQuality.ts` avec nettoyage papier déterministe (`cleanScanPixels`/`cleanScanCanvas` Brut / Fond blanc / N&B net), guide graphique universel (`<defs>`, `<marker>`, `<pattern>`, `<radialGradient>`, calques, pointillés, marges), contrôle géométrique local (`getBBox` + auto-élargissement du `viewBox` sans appel IA), planche côte à côte `[Original | SVG rendu]` et boucle QA visuelle bornée (1 appel normal, 2 max avec garde-fou anti-régression) ; (2) `FigureCropModal` enrichie du sélecteur **Brut / Fond blanc / N&B net** ; (3) `Cours.tsx` réutilise automatiquement le `Mon schéma` recadré lors de la génération SVG ; (4) modale **Labo schéma** (`SchemaLabModal`, accessible depuis `Cours` et `Réglages`) pour tester une capture seule par dépôt ou `Ctrl+V` (Original / Nettoyé / SVG v1 / SVG v2 / Planche QA / comparaison de modèles). | `src/lib/cours/figureQuality.ts`, `figureBlocks.ts`, `src/ui/FigureCropModal.tsx`, `src/ui/SchemaLabModal.tsx`, `src/ui/Cours.tsx`, `src/ui/Settings.tsx`, `src/theme/design.css`, `tests/cours.test.ts`. |
| **2026-12-25** | **Aération des démonstrations/encadrés** & **bouton explicite Fermer l’éditeur** : (1) découpage automatique non destructif (`splitDenseCalloutParagraph`) des longues démonstrations, exemples et méthodes en paragraphes courts (respecte `$...$`, `$$...$$`, `` `...` `` et parenthèses) avec intitulé isolé `.md-callout-label` ; (2) marges, interlignes et contours plus calmes dans `.md-preview blockquote` / `demonstration` (lisibles en mode sombre et clair) + échelle de police lecteur abaissée (`13–19 px`, `15 px` par défaut) ; (3) bouton explicite **Fermer l’éditeur** placé en haut de l’éditeur de cours et directement dans la barre d’actions du bas (au lieu du menu `Autres ▾`). | `src/lib/cours/preview.ts`, `src/theme/design.css`, `src/ui/CoursReader.tsx`, `src/ui/Cours.tsx`, `tests/cours.test.ts`. |
| **2026-12-25** | **Correction coupure / grands blancs en export PDF A4** (reproduit sur `arithmetique-des-polynomes-eco_1bc95249.pdf`) : `pdf-cours-doc`, `data-annotation` (`espaces` / `cornell` / `double`) et `data-paper` étaient ajoutés **après** `paginateCoursNodes()`, provoquant des marges de `58 px` non mesurées et la coupure d’encadrés sous `overflow: hidden` en bas de page. Ils sont désormais appliqués dans `makeCoursPdfPageShell` **avant** toute mesure, `bodyOverflows` vérifie aussi le bord inférieur réel du dernier enfant, `.cours-pdf-body` a `min-height: 0`, et l’espacement d’annotation (`42 px`) ne s’applique plus sur `:last-child`. | `src/lib/export/coursPdf.ts`, `src/theme/design.css`, `tests/cours.test.ts`. |
| **2026-12-25** | **Exécution & suppression des consignes adressées à l’IA dans les notes** (`« Claude » fait ça`, `Gemini complète…`, `si Gémini lit ça écrit les toi-même`, `[IA : …]`) : règle partagée `INLINE_AI_DIRECTIVE_RULE` injectée dans `transcriptionPrompt` et `buildRepairPrompt` pour exécuter la demande à l’endroit exact puis supprimer la phrase-consigne (jamais recopiée) ; détecteur `detectInlineAiDirectives` (ignore code et formules `$…$`) branché dans `checkMarkdown` pour signaler les consignes restées dans d’anciens cours et les lister explicitement à Gemini lors de la réparation ; empreinte de cache `aiDir: 1` ajoutée (`v: 2` préservé). | `src/lib/cours/checks.ts`, `transcribe.ts`, `repair.ts`, `tests/cours.test.ts`. |
| **2026-12-25** | **Synchro abréviations + tombstones multi-appareils, audit Avant/Après, relance par lot, `⌘K` direct, mode Focus & nettoyage dépôt** : (1) nettoyage des 6 `.patch` obsolètes et des pièces jointes inutilisées de `public/assets/aistudio/` (`15 Mo → 5,5 Ko`, seul `Sequentia_167cd80c.png` conservé) ; (2) synchronisation Firestore complète du **lexique d’abréviations** (`/users/{uid}/abbreviations/{abbrId}`, hooks sans dépendance circulaire + `deleted` tombstone) et des **suppressions multi-appareils** (`/users/{uid}/tombstones/{tombId}` pour fiches/cours et brouillons), règles durcies déployées ; (3) nouveau composant `CoursAuditDiff` avec badge d’état (`Corrigé` / `Partiel` / `Échec` / `Contrôlé`), diff Avant/Après repliable, restauration 1 clic et bouton **Relancer l’audit visuel**, et relance possible sur **n’importe quel lot** traité dans `Cours` ; (4) `Plus d’outils ▾` dans la barre de réparation `Cours` ; (5) `⌘K` ouvre désormais directement les cours dans le lecteur de `Bibliothèque` (`openDocPath`), et nouveau bouton **Focus** dans `CoursReaderModal` pour une lecture plein écran sans distraction. | `firebase-blueprint.json`, `firestore.rules`, `src/lib/firebase/sync.ts`, `src/lib/cours/abbreviations.ts`, `queue.ts`, `src/ui/useAccount.ts`, `CoursAuditDiff.tsx`, `Cours.tsx`, `runCours.ts`, `Library.tsx`, `App.tsx`, `CoursReader.tsx`, `design.css`, `tests/cours.test.ts`. |
| **2026-12-25** | **3 correctifs iPad (`IMG_0537`–`IMG_0539`) — largeur split-screen, barre flottante rognée et blocs `graphe` en JSON brut** : (1) `grid-template-columns: minmax(0, 1fr)` et `min-width: 0` sur `.cours-shell`, `.cours-editor-shell`, `.cours-edit-pane`, `.cours-live-pane` et `.cours-rendered-wrap` + `max-width: 100%` et retour à la ligne sur `.md-preview pre`, pour supprimer le rognage gauche/droite du rendu en direct ; (2) respect de `env(safe-area-inset-top)` (et garde-fou `display-mode: standalone` à `34 px` min) sur `.nav-dock`, `.nav-dock.nav-island` et les panneaux collants afin que la capsule `Cours` ne soit plus coupée par la barre de statut iPad ; (3) analyse tolérante des blocs ` ```graphe { `, ` ```json `, sans étiquette, inline sur une seule ligne, virgules finales et commentaires JS dans `preview.ts` / `figureSvg.ts` + consigne `SVG_SCHEMA_PROMPT_RULE` précisant de mettre ` ```graphe ` et ` ```circuit ` seuls sur la ligne d’ouverture. | `src/theme/design.css`, `apple.css`, `primitives.css`, `src/lib/cours/preview.ts`, `figureSvg.ts`, `figureBlocks.ts`, `tests/cours.test.ts`. |
| **2026-12-25** | **Refonte des 4 consignes Gemini & fusion multi-PDF en un seul cours** : (1) `MATH_SVG_STYLE_RULES` + `SVG_XML_SAFETY_RULES` (palette sobre par défaut + palette fonctionnelle étendue autorisée, `viewBox` proportionnel `420–680 × 240–560`, interdiction `&nbsp;` / `url(...)` / `font-size < 11` / `id` orphelins) ; (2) `SVG_SCHEMA_PROMPT_RULE` documente exactement les clés de ` ```circuit `, la grammaire `expr.ts` de ` ```graphe ` et le JSON strict ; (3) `buildGenerationPrompt` et `generateFigureSvgWithGemini` alignés (cadrage géométrique préalable) + `buildVisualQaPrompt` avec checklist binaire 5 points, diagnostic obligatoire et préservation `<defs>`/`id` ; (4) `transcriptionPrompt` réorganisé en 4 blocs prioritaires + interdiction explicite de reformuler définitions/théorèmes/quantificateurs ; (5) nouvelle fonction `mergePdfs()` (`pdf-lib`) + option **Fusionner plusieurs PDF en un seul cours** activée par défaut dans `Cours`. | `src/lib/cours/mathPdfKit.ts`, `figureBlocks.ts`, `figureQuality.ts`, `transcribe.ts`, `chunk.ts`, `src/ui/Cours.tsx`, `tests/cours.test.ts`. |
