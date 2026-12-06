# Documentation complète de Séquentia

> [!NOTE]
> Ce document est le manuel de référence unifié de **Séquentia** (utilisateurs finaux et développeurs). Il décrit fidèlement le fonctionnement actuel de l'application, son architecture logicielle, son schéma JSON (`1.0` à `1.2`), son moteur de graphes SVG, sa couche de résilience Gemini/GitHub et son pipeline d'export.

---

## Table des matières

- [1. Présentation générale et philosophie](#1-présentation-générale-et-philosophie)
- [2. Guide d'installation et mise en route](#2-guide-dinstallation-et-mise-en-route)
  - [2.1 Installation locale et scripts disponibles](#21-installation-locale-et-scripts-disponibles)
  - [2.2 Préparation du dépôt privé `Fiches`](#22-préparation-du-dépôt-privé-fiches)
  - [2.3 Création du jeton GitHub et de la clé Gemini](#23-création-du-jeton-github-et-de-la-clé-gemini)
  - [2.4 Installation sur iPad (PWA)](#24-installation-sur-ipad-pwa)
- [3. Guide utilisateur complet par écran](#3-guide-utilisateur-complet-par-écran)
  - [3.1 Réglages](#31-réglages)
  - [3.2 Générer](#32-générer)
  - [3.3 Relire](#33-relire)
  - [3.4 Bibliothèque](#34-bibliothèque)
  - [3.5 Cours](#35-cours)
  - [3.6 Suivi global des tâches et mode hors ligne](#36-suivi-global-des-tâches-et-mode-hors-ligne)
- [4. Architecture technique et flux de données](#4-architecture-technique-et-flux-de-données)
  - [4.1 Vue d'ensemble du système](#41-vue-densemble-du-système)
  - [4.2 Organisation des couches applicatives](#42-organisation-des-couches-applicatives)
  - [4.3 Persistance locale (`localStorage` et `IndexedDB`)](#43-persistance-locale-localstorage-et-indexeddb)
  - [4.4 Gestion des tâches longues hors composants](#44-gestion-des-tâches-longues-hors-composants)
  - [4.5 Système de thèmes et contrôle de contraste WCAG](#45-système-de-thèmes-et-contraste-wcag)
- [5. Schéma JSON des fiches, règles LaTeX et graphes SVG](#5-schéma-json-des-fiches-règles-latex-et-graphes-svg)
  - [5.1 Structure racine et métadonnées](#51-structure-racine-et-métadonnées)
  - [5.2 Référence des 11 types de blocs](#52-référence-des-11-types-de-blocs)
  - [5.3 Règles de linting LaTeX et macros autorisées](#53-règles-de-linting-latex-et-macros-autorisées)
  - [5.4 Assainissement SVG (`figure`)](#54-assainissement-svg-figure)
  - [5.5 Moteur de graphes SVG (`graphe`) et parseur mathématique](#55-moteur-de-graphes-svg-graphe-et-parseur-mathématique)
- [6. Intégration Gemini, résilience et jobs GitHub Actions](#6-intégration-gemini-résilience-et-jobs-github-actions)
  - [6.1 Boucle de génération et d'auto-correction (4 tours)](#61-boucle-de-génération-et-dauto-correction-4-tours)
  - [6.2 Sélection du contexte et des références](#62-sélection-du-contexte-et-des-références)
  - [6.3 Résilience réseau, budget local et bascule de modèle](#63-résilience-réseau-budget-local-et-bascule-de-modèle)
  - [6.4 Import de cours : découpage, transcription et vérification lexicale](#64-import-de-cours--découpage-transcription-et-vérification-lexicale)
  - [6.5 Exécution distante sur GitHub Actions (branche `jobs`)](#65-exécution-distante-sur-github-actions-branche-jobs)
- [7. Rendu typographique et pipeline d'export PDF / PNG](#7-rendu-typographique-et-pipeline-dexport-pdf--png)
  - [7.1 Formats de page, palettes et typographie isolée](#71-formats-de-page-palettes-et-typographie-isolée)
  - [7.2 Rendu hors écran et contrôle de débordement](#72-rendu-hors-écran-et-contrôle-de-débordement)
  - [7.3 Export PNG, PDF vérifié et impression vectorielle](#73-export-png-pdf-vérifié-et-impression-vectorielle)
- [8. Sécurité, confidentialité et stratégie de tests](#8-sécurité-confidentialité-et-stratégie-de-tests)
  - [8.1 Modèle de sécurité et politique CSP](#81-modèle-de-sécurité-et-politique-csp)
  - [8.2 Tests automatisés et vérification de parité](#82-tests-automatisés-et-vérification-de-parité)

---

## 1. Présentation générale et philosophie

**Séquentia** est une application Web monopage (SPA) conçue pour **générer, relire, valider et exporter des fiches de révision** (niveau Terminale et MPSI) ainsi que pour **transcrire des cours** (PDF, photos ou texte) en Markdown structuré.

L'application repose sur trois principes structurants :

1. **Zéro serveur applicatif propriétaire** : le navigateur exécute directement toute la logique métier, le rendu typographique (KaTeX + SVG), la validation de schéma et la fabrication des exports PDF/PNG. Les appels réseau sortants partent vers l'API REST de **GitHub** (`api.github.com`), l'API **Gemini** (`generativelanguage.googleapis.com`) et, de manière optionnelle en mode hybride, vers **Firebase Auth / Google Drive** (`www.googleapis.com`), avec les identifiants fournis par l'utilisateur.
2. **Séparation stricte entre le code et le contenu** : le dépôt applicatif ne contient ni cours, ni fiches, ni polices propriétaires. Toutes les ressources pédagogiques vivent dans un dépôt GitHub **privé** dédié (généralement nommé `Fiches`), complété au besoin par Google Drive pour importer des cours ou archiver les PDF exportés.
3. **Fiabilité orientée terrain (mobile / iPad)** : persistance locale automatique des brouillons et des files d'import dans IndexedDB, tolérance aux coupures réseau, gestion des quotas gratuits Gemini et délégation optionnelle des tâches longues à GitHub Actions.

---

## 2. Guide d'installation et mise en route

### 2.1 Installation locale et scripts disponibles

#### Prérequis

- **Node.js 22+** et **npm** (l'environnement de build cible Node.js 22 ; aucune dépendance native C++ n'est requise).

#### Commandes principales

| Commande | Rôle |
| --- | --- |
| `npm install` | Installe les dépendances de l'application (`react`, `ajv`, `katex`, `pdf-lib`, `pdfjs-dist`, `modern-screenshot`, etc.). |
| `npm run dev` | Démarre le serveur de développement Vite sur `http://0.0.0.0:3000`. |
| `npm run build` | Exécute la vérification TypeScript (`tsc -b`) puis compile le bundle de production dans `dist/`. |
| `npm run preview` | Sert le build de production généré dans `dist/`. |
| `npm test` | Lance l'ensemble de la suite de tests Vitest + jsdom. |
| `npm run job` | Exécute localement le runner de tâches distantes (`remote/run-job.ts`) via `tsx`. |
| `node scripts/parity.mjs <dossier>` | Vérifie la conformité d'un corpus de fichiers `.json` vis-à-vis du schéma `src/lib/schema/schema.json`. |

#### Variables d'environnement

L'application Web n'utilise aucune variable d'environnement secrète côté serveur : les clés sont saisies par l'utilisateur dans **Réglages**. Seul l'exécuteur de jobs distants (`remote/run-job.ts`) attend la variable `GEMINI_API_KEY` (documentée dans `.env.example`), injectée côté GitHub Actions via les secrets du dépôt `Fiches`.

---

### 2.2 Préparation du dépôt privé `Fiches`

Le dépôt de contenu connecté à Séquentia doit respecter l'arborescence suivante sur sa branche par défaut (`main` ou `master`) :

```text
Fiches/
├── charte.md                          # Charte éditoriale + section optionnelle "## Checklist de relecture"
├── fonts/                             # Polices personnalisées (.otf, .ttf, .woff, .woff2)
│   ├── Andaluz-Regular.otf
│   ├── melbourne.ttf
│   └── melbournebold.ttf
├── corpus/
│   ├── json/
│   │   └── <matiere>/<slug>.json      # Fiches validées (statut: "verifie")
│   ├── cours/
│   │   └── <matiere>/<slug>.md        # Cours Markdown avec front matter YAML
│   └── cours-json/
│       └── <matiere>/<slug>.json      # Cours structurés par sections (générés automatiquement)
└── .github/
    └── workflows/
        └── sequentia-job.yml          # (Optionnel) Workflow d'exécution en arrière-plan sur branche `jobs`
```

> [!IMPORTANT]
> La présence d'un dossier `corpus/` à la racine du dépôt est vérifiée lors du diagnostic GitHub dans **Réglages**. Un dépôt complètement vide ou sans dossier `corpus/` provoquera un avertissement explicite.

#### Personnalisation de `charte.md`

Le fichier `charte.md` joue deux rôles :
1. **Contexte système pour Gemini** : son contenu intégral est injecté dans la section `CHARTE ÉDITORIALE` du prompt de génération.
2. **Checklist de relecture dynamique** : s'il contient un titre `## Checklist de relecture` suivi d'une liste à puces (`- ...` ou `* ...`), ces points deviennent les cases obligatoires à cocher avant validation dans **Relire**. À défaut, Séquentia applique 3 contrôles par défaut :
   - *Hypothèses explicites (intervalle, a ≤ b)*
   - *Quantificateurs corrects*
   - *Notations et macros de la charte*

#### Chargement automatique des polices (`fonts/`)

Au démarrage (si la connexion GitHub est configurée), Séquentia explore le dossier `fonts/` du dépôt et charge chaque fichier `.otf`, `.ttf`, `.woff`, `.woff2` via l'API `FontFace`. Le nom de famille et la graisse sont déduits du nom de fichier :
- `Andaluz-Regular.otf` → famille `Andaluz`, graisse `400`
- `melbourne.ttf` → famille `Melbourne`, graisse `400`
- `melbournebold.ttf` → famille `Melbourne`, graisse `700`

En l'absence de connexion ou si un fichier manque, l'application bascule silencieusement sur la police embarquée **Inter** (ou les polices système Apple configurées).

---

### 2.3 Création du jeton GitHub et de la clé Gemini

1. **Jeton GitHub (Fine-grained Personal Access Token)** :
   - Dans GitHub : *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*.
   - **Repository access** : *Only select repositories* → sélectionner uniquement le dépôt `Fiches`.
   - **Repository permissions → Contents** : **Read and write** (requis pour lire le corpus/les polices, valider des fiches, enregistrer des cours et envoyer des tâches sur la branche `jobs`).
2. **Clé API Gemini** :
   - Générer une clé depuis Google AI Studio.
   - Si vous utilisez uniquement la génération distante sur GitHub Actions, la clé doit également être ajoutée comme secret `GEMINI_API_KEY` dans *Settings → Secrets and variables → Actions* du dépôt `Fiches`.

---

### 2.4 Installation sur iPad (PWA)

Sur iOS / iPadOS, Safari peut purger le stockage local (`localStorage` / `IndexedDB`) d'un site web peu visité. Pour fiabiliser les brouillons et réglages :
1. Ouvrir l'application dans **Safari**.
2. Toucher **Partager → Sur l'écran d'accueil**.
3. Lancer Séquentia depuis l'icône d'accueil (mode `standalone` déclaré dans `public/manifest.webmanifest`).

> [!NOTE]
> Séquentia ne embarque pas de Service Worker hors ligne : la page initiale nécessite une connexion pour être chargée la première fois, mais une fois ouverte, la rédaction, la relecture de brouillons et l'édition fonctionnent sans réseau.

---

## 3. Guide utilisateur complet par écran

L'interface s'articule autour de cinq onglets principaux : **Générer**, **Relire**, **Bibliothèque**, **Cours** et **Réglages**.

### 3.1 Réglages

- **Connexions** : saisie de la clé Gemini, du jeton GitHub, du propriétaire et du nom du dépôt.
  - **Tester GitHub** vérifie successivement l'accès aux métadonnées du dépôt *puis* la lecture de l'arborescence (`Contents`), ce qui permet de diagnostiquer un jeton fine-grained mal configuré (`403`) ou l'absence de `corpus/`.
  - **Tester Gemini** interroge la liste des modèles pour confirmer la validité de la clé.
  - **Effacer mes clés** supprime immédiatement `geminiKey` et `githubToken` du stockage local.
- **Google Drive (optionnel · mode hybride)** : connexion via le bouton officiel Google (`Se connecter avec Google`) avec jeton OAuth conservé **uniquement en mémoire vive** (jamais dans `localStorage` ni `sessionStorage`) et déconnexion en un clic.
- **Modèle** :
  - **Modèle Gemini** (défaut : `gemini-3.8-flash`) et **Modèle de secours** (optionnel).
  - Un sélecteur **Principal / Secours** (également accessible directement depuis **Générer** et **Cours**) permet d'inverser à chaud le modèle utilisé en premier dès la requête suivante.
- **Limites** :
  - **Requêtes par minute** (défaut : `5`), **Requêtes par jour** (défaut : `100`) et **Pages par lot (cours)** (défaut : `5`).
- **Apparence et style des fiches** :
  - **Thème de l'interface** : 5 préréglages (`D : minimal`, `A+C (quadrillé rose)`, `A : quadrillé blanc`, `B : épuré`, `C : rose poudré`), mode `Auto` / `Clair` / `Sombre`, personnalisation des couleurs par token avec alertes de contraste WCAG automatiques et bouton *Réinitialiser*.
  - **Couleurs des fiches** : 6 palettes prédéfinies (*Séquentia*, *Océan*, *Forêt*, *Violet*, *Orange*, *Encre*) ou mode *Personnalisé* (titre, sous-titres/pièges, logo) avec alerte si le contraste sur fond blanc passe sous `3:1`.
  - **Polices et tailles des fiches** : choix indépendant de la police pour les *titres*, les *titres de section* et le *texte* (polices du dépôt + polices système Apple), préréglages de taille (*Compact* `90 %`, *Normal* `100 %`, *Confort* `115 %`) et curseurs fins de `70 %` à `150 %`.

---

### 3.2 Générer

1. **Remplir ou importer un brief** :
   - Déposer un fichier `.json` : s'il s'agit d'un brief, il préremplit le formulaire ; s'il s'agit d'une fiche ou d'une liste de blocs, ses blocs sont ajoutés aux **Références**.
   - Champs obligatoires : **Chapitre** et **Sujet de la fiche**.
   - Champs complémentaires : *Matière* (`maths`, `physique`, `chimie`, `si`, `philosophie`, `histoire`), *Niveau* (`mpsi`, `terminale`), *Format* (`Fiche A4` ou `Post 4:5`), *Points obligatoires*, *Pièges à signaler*, *Exemples à inclure*, *Nombre de QCM*.
2. **Références de la bibliothèque** :
   - Sélectionner des blocs depuis la **Bibliothèque**, déposer un `.json` ou coller du JSON brut.
   - Choisir le mode d'utilisation : **S'en inspirer** (style et niveau de détail) ou **Les reprendre dans la fiche** (intégration directe avec conservation du LaTeX).
   - Chaque bloc individuel ou fiche entière peut être retiré indépendamment.
3. **Options avancées** :
   - **À exclure** : notions à ne pas aborder.
   - **Schémas et graphes** : `Automatique` (défaut), `Au moins un graphe si le sujet s'y prête` (`oui`), ou `Aucun` (`non`).
   - **Consignes de style** : instructions libres complémentaires.
4. **Exécution et brouillons** :
   - Choisir **Où générer** : *Sur cet appareil* ou *Sur GitHub (arrière-plan)*.
   - Suivre l'avancement tour par tour et consulter **Détails des appels** (historique des modèles, tentatives, statuts et durées).
   - Le résultat arrive dans la liste **Brouillons** (stockée localement dans `IndexedDB`). Il est également possible d'importer un JSON externe directement comme brouillon via *Importer un JSON de fiche* ou *Ouvrir comme brouillon* (même si ce JSON comporte des erreurs de syntaxe à corriger plus tard).

---

### 3.3 Relire

- **Contrôles en temps réel** : dès l'ouverture d'un brouillon ou d'une fiche de la bibliothèque (*Modifier*), quatre indicateurs s'évaluent hors écran :
  1. **Schéma** (conformité stricte au JSON Schema)
  2. **LaTeX** (absence de commandes interdites + validité des expressions de graphes)
  3. **Formules** (compilation KaTeX sans erreur)
  4. **Mise en page** (détection de débordement vertical page par page)
- **Double mode d'édition** :
  - Édition structurée champ par champ pour chaque page et chaque bloc (`FieldEditor`), ou édition directe via **Modifier le JSON brut**.
  - Si un brouillon provient d'un essai incomplet ou d'un JSON cassé, un éditeur brut s'affiche avec la liste des erreurs et le bouton **Appliquer le JSON**.
  - Sur brouillon local, toute modification déclenche un **auto-enregistrement après 700 ms** dans IndexedDB (ou manuel via *Enregistrer le brouillon*).
- **Aperçu et personnalisation rapide** :
  - Sélecteur rapide de palette et d'échelle typographique à côté de l'aperçu, avec ajustement automatique à la largeur de l'écran (*Ajuster à l'écran* / *100 %*).
- **Correction assistée et réutilisation** :
  - **Corriger avec Gemini** : envoie la fiche courante et une instruction libre (ex. *« découpe la page 3 en deux »*) dans la boucle de vérification.
  - **Utiliser dans Générer** : bascule vers **Générer** avec les blocs de la fiche en mode *reprendre* et son brief prérempli.
- **Validation et gestion de conflits** :
  - Le bouton **Valider la fiche** n'est actif que si : aucun contrôle bloquant (`Schéma`, `LaTeX`, `Formules`) n'échoue, le dépôt GitHub est configuré et **toutes les cases de la checklist** sont cochées.
  - La validation passe `meta.statut` à `"verifie"`, commit le fichier dans `corpus/json/<matiere>/<slug>.json` et supprime le brouillon local.
  - En cas de conflit GitHub (`409`/`422`), une vue de comparaison côte à côte (*Version sur GitHub* vs *Ma version*) propose d'**Écraser avec ma version** ou d'**Annuler**.

---

### 3.4 Bibliothèque

- **Indexation et filtres** : liste toutes les fiches (`corpus/json/`) et cours (`corpus/cours/`) du dépôt en un seul appel d'arbre Git (`listTree`), mis en cache dans IndexedDB pour consultation hors connexion. Filtrage par **matière** et recherche textuelle insensible aux accents.
- **Actions sur une fiche** :
  - **Exporter en PDF** (PDF vérifié page par page).
  - **Enregistrer sur Drive (PDF)** : fabrique le PDF vérifié, prépare le dossier `Séquentia` sur Google Drive et demande une confirmation explicite avant de créer ou remplacer le fichier.
  - **Exporter en PNG** (une image par page).
  - **Imprimer** (boîte d'impression vectorielle aux dimensions exactes du format).
  - **Modifier** (ouvre la fiche dans **Relire** avec son `sha` d'origine).
  - **Envoyer vers Générer** (toute la fiche) ou sélection granulaire via le sélecteur de blocs (`BlockPicker`).
  - **Refaire à partir du brief** (si `meta.brief` est présent dans la fiche).
  - **Utiliser comme exemple de style** / *Retirer des exemples de style* (bascule `meta.exemple` dans le dépôt).
- **Actions sur un cours** :
  - Affichage enrichi par défaut (**Rendu** Markdown + KaTeX + encadrés + tableaux + marqueurs de pages) avec bascule **Rendu / Source brute**, et bouton **Fiche à partir de ce cours** qui préremplit **Générer** avec la matière, le niveau, le chapitre et un brief initialisé.

---

### 3.5 Cours

- **Sources acceptées** :
  - **PDF** (découpés automatiquement en lots de *N* pages selon le réglage `lotPages`), **images / appareil photo iPad** (un lot par image), ou **fichiers texte** (`.md`, `.tex`, `.txt` et texte collé, ouverts directement en relecture sans appel Gemini).
  - **Importer depuis Google Drive** : panneau de recherche et sélection multiple (PDF, images, `.md`, `.tex`, `.txt`) depuis Google Drive pour alimenter la file d'import locale.
  - **Transcrire des PDF sur GitHub** : envoie les PDF en un commit sur la branche `jobs` pour traitement asynchrone (optionnel).
- **File d'import reprenable** :
  - Chaque lot dispose d'un statut (`En attente`, `Vérifié`, `À contrôler`, `Échec`) représenté dans une barre segmentée.
  - En cas d'erreur réseau ou de quota court (`≤ 120 s`), l'import se met en pause et programme jusqu'à **3 reprises automatiques** (avec boutons *Reprendre maintenant* et *Annuler la reprise*).
  - Chaque lot marqué *À contrôler* ou *Échec* peut être relancé individuellement (**Relancer ce lot**).
- **Relecture côte à côte et double enregistrement** :
  - Affiche la **Page source** (rendue via `pdfjs-dist` ou balise `<img>`) à gauche et le **Rendu** Markdown enrichi/KaTeX à droite, avec éditeur Markdown en dessous.
  - Contrôles automatiques (`checkMarkdown`) : syntaxe KaTeX, présence d'un titre `#`, détection de pages vides (`< 10` caractères), comptage des marqueurs `[illisible]` et `[lot non transcrit]`.
  - L'enregistrement écrit simultanément deux fichiers dans le dépôt (`saveCours`) :
    1. `corpus/cours/<matiere>/<slug>.md` (Markdown avec front matter YAML `matiere`, `niveau`, `chapitre`, `source`, `statut`).
    2. `corpus/cours-json/<matiere>/<slug>.json` (découpage déterministe par titres `#`–`####` avec numéros de pages et liste des formules extraites, utilisé prioritairement lors de la génération de fiches).

---

### 3.6 Suivi global des tâches et mode hors ligne

- Lorsqu'une génération locale, une transcription de cours ou une tâche distante GitHub est active :
  - Un **bandeau persistant** (`JobBar`) reste visible en haut de tous les onglets avec la progression, le temps écoulé et un lien direct vers l'onglet concerné.
  - Un indicateur visuel s'affiche sur le bouton de navigation de l'onglet actif.
  - Le titre de l'onglet du navigateur indique l'état (`⏳ Tour 2/4 · Relire · Séquentia`).
  - Une confirmation `beforeunload` empêche de fermer ou recharger accidentellement la page pendant une tâche locale bloquante (désactivée dès qu'une tâche distante est déjà transmise à GitHub).

---

## 4. Architecture technique et flux de données

### 4.1 Vue d'ensemble du système

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                     NAVIGATEUR (SPA React + Vite)                       │
│                                                                         │
│  ┌───────────┐  ┌──────────┐  ┌──────────────┐  ┌───────────┐  ┌──────┐ │
│  │  Générer  │  │  Relire  │  │ Bibliothèque │  │   Cours   │  │Régl. │ │
│  └─────┬─────┘  └────┬─────┘  └──────┬───────┘  └─────┬─────┘  └──┬───┘ │
│        │             │               │                │           │     │
│        ▼             ▼               ▼                ▼           ▼     │
│  ┌────────────────────────────────────────────────────────────────────┐ │
│  │           Moteur métier & Validation (Boucle <= 4 tours)           │ │
│  │  JSON Schema (Ajv) ─► Lint LaTeX ─► Rendu DOM/KaTeX ─► Débordement │ │
│  │                                 └─► Parseur expr + Graphe SVG      │ │
│  └────────┬──────────────────┬───────────────────────┬────────────────┘ │
│           │                  │                       │                  │
│           ▼                  ▼                       ▼                  │
│  ┌─────────────────┐ ┌───────────────┐      ┌─────────────────────────┐ │
│  │ Persistance loc.│ │ Export Vérifié│      │  Couche Réseau Résil.   │ │
│  │ - localStorage  │ │ - Offscreen   │      │  - Budget local/min/jr  │ │
│  │ - IndexedDB     │ │ - PNG/Canvas  │      │  - Retry exp. + Bascule │ │
│  │   (brouillons,  │ │ - PDF-lib     │      │  - Journal des appels   │ │
│  │   lots, refs)   │ │ - Impression  │      │                         │ │
│  └─────────────────┘ └───────────────┘      └───────┬─────────┬───────┘ │
└─────────────────────────────────────────────────────┼─────────┼─────────┘
                                                      │         │
                     HTTPS (API REST)                 │         │ HTTPS (API REST)
                                                      ▼         ▼
                                        ┌──────────────────┐ ┌─────────────────────┐
                                        │   Gemini API     │ │    Dépôt GitHub     │
                                        │  (génération &   │ │  (branche main :    │
                                        │  transcription)  │ │   corpus, polices)  │
                                        └────────▲─────────┘ └──────────▲──────────┘
                                                 │                      │
                                                 │     Branche jobs     │
                                        ┌────────┴──────────────────────┴──┐
                                        │   GitHub Actions (Exécuteur)     │
                                        │   Lit job.json + PDF, écrit      │
                                        │   status.json et result.json/.md │
                                        └──────────────────────────────────┘
```

### 4.2 Organisation des couches applicatives

| Couche | Emplacement logique | Responsabilités principales |
| --- | --- | --- |
| **Interface utilisateur** | `src/ui/`, `src/App.tsx` | Cinq écrans principaux, composants de formulaires (`Field`, `AsyncButton`, `FitPreview`, `LiveProgress`, `BlockPicker`), traduction des erreurs en messages français (`messages.ts`). |
| **Thèmes** | `src/theme/` | 5 thèmes d'interface, modes clair/sombre/auto, calcul de luminance et ratios WCAG (`contrast.ts`), application dynamique des variables CSS sur `:root`. |
| **Client & résilience Gemini** | `src/lib/gemini/` | Appels `generateContent` (`client.ts`), retries et bascule de modèle (`retry.ts`, `robust.ts`), budget de requêtes (`budget.ts`), journal circulaire des appels (`journal.ts`), extraction JSON tolérante (`json.ts`). |
| **Génération** | `src/lib/generate/` | Chargement des sources depuis GitHub (`sources.ts`), sélection de contexte et construction du prompt (`context.ts`), gestion des blocs de référence (`refs.ts`), boucle corrective en 4 tours (`loop.ts`). |
| **Schéma & Linting** | `src/lib/schema/` | Schéma JSON Draft 2020-12 (`schema.json`), validation globale + bloc par bloc via Ajv (`validate.ts`), détection des commandes LaTeX interdites et anomalies de graphes (`lint.ts`). |
| **Rendu & Graphes** | `src/lib/render/`, `src/lib/graph/` | Construction DOM sécurisée (`renderFiche.ts`), rendu KaTeX + macros (`rich.ts`, `macros.ts`), assainissement SVG (`sanitizeSvg.ts`), parseur mathématique sans `eval` (`expr.ts`) et générateur SVG (`plot.ts`). |
| **Cours** | `src/lib/cours/` | Découpage PDF par `pdf-lib` (`chunk.ts`), prompt et appels Gemini (`transcribe.ts`), file d'import reprenable (`queue.ts`), vérification lexicale contre `pdfjs-dist` (`verify.ts`), structuration JSON (`json.ts`) et double commit GitHub (`save.ts`). |
| **GitHub & Jobs distants** | `src/lib/github/`, `src/lib/remote/`, `remote/` | Client REST GitHub (`repo.ts`), diagnostic fine-grained (`diagnose.ts`), chargeur de polices (`fonts.ts`), boîte d'envoi hors ligne (`upload.ts`), suivi/annulation (`status.ts`) et runner CLI (`remote/run-job.ts`). |
| **Google Drive (hybride)** | `src/lib/drive/`, `src/ui/GoogleSignInButton.tsx`, `src/ui/DrivePickerPanel.tsx`, `src/ui/DriveConfirmModal.tsx` | Authentification OAuth via Firebase Auth avec jeton conservé uniquement en mémoire (`auth.ts`), client REST Drive v3 (`client.ts`), navigateur d'import et modale de confirmation avant écriture. |
| **Exports** | `src/lib/export/` | Rendu hors écran à taille réelle (`offscreen.ts`), capture PNG adaptée à Safari (`png.ts`), assemblage et vérification PDF (`pdfBuild.ts`), impression `@page` (`pdf.ts`). |
| **Stockage & État** | `src/lib/storage/`, `src/lib/jobs/` | Couche IndexedDB/mémoire (`db.ts`), préférences `localStorage` (`settings.ts`), store réactif des tâches (`store.ts`). |

---

### 4.3 Persistance locale (`localStorage` et `IndexedDB`)

Séquentia répartit ses données locales selon leur nature :

- **`localStorage`** (petits réglages synchrones, avec repli en mémoire si inaccessible) :
  - `sequentia.settings` : clés API, dépôt cible, modèles (`model`, `modelSecours`, `modeleActif`), limites (`maxPerMinute`, `maxPerDay`, `lotPages`), thème d'interface, palette, polices, tailles et préférence `generationDistante`.
  - `sequentia.budget` : horodatages glissants sur 24 heures des requêtes Gemini envoyées.
  - `sequentia.journal` : journal des appels Gemini récents (affiché dans *Détails des appels*).
- **`IndexedDB`** (base `sequentia`, version `1`, avec repli automatique transparent vers une `Map` en mémoire en navigation privée ou environnement sans IndexedDB) :
  - Object store **`drafts`** (clé `id`) : brouillons de fiches (`Draft` contenant `fiche`, texte `raw`, `brief`, `problems`, `updatedAt`), triés du plus récent au plus ancien.
  - Object store **`kv`** (clé/valeur générique) :
    - `library-index` : cache de l'index du dépôt pour consultation hors ligne.
    - `generate-refs` : blocs mis de côté et mode actif (`inspire` / `reprendre`).
    - `import:index`, `import:<id>`, `import-meta:<id>` : files d'imports de cours (lots en base64, progression, statuts par lot, Markdown transcrit).
    - `remote-outbox`, `remote-outbox:<id>`, `remote-pending` : boîte d'envoi hors ligne et suivi des tâches GitHub en cours.

---

### 4.4 Gestion des tâches longues hors composants

Le module `src/lib/jobs/store.ts` maintient un état global hors de l'arbre React (souscrit via `useSyncExternalStore` dans `useJobs.ts`) pour trois canaux indépendants : `generate`, `cours` et `remote`.

Les fonctions `runGenerate`, `startCoursRun` et `sendRemote`/`poll` s'exécutent en dehors des composants UI. Ainsi, naviguer entre *Générer*, *Relire* et *Bibliothèque* ne démonte ni n'interrompt les appels réseau en cours.

---

### 4.5 Système de thèmes et contrôle de contraste WCAG

L'application définit 12 variables CSS d'interface (`--page-bg`, `--grid-line`, `--card`, `--card-border`, `--accent`, `--accent-text`, `--accent-dark`, `--logo`, `--badge-bg`, `--ok-bg`, `--ok-text`, `--text`) réparties sur 5 préréglages (`d` par défaut, `ac`, `a`, `b`, `c`) avec déclinaisons `light` et `dark`.

Lorsqu'un utilisateur personnalise un token dans **Réglages**, `contrastWarnings()` (`src/theme/contrast.ts`) calcule en temps réel le rapport de contraste WCAG 2.x et avertit si :
- `--text` sur `--page-bg` ou `--card` < `4.5:1`
- `--accent-text` sur `--page-bg` < `3:1`
- `#FFFFFF` sur `--accent` (boutons principaux) < `4.5:1`
- `--accent-dark` sur `--badge-bg` < `4.5:1`
- `--ok-text` sur `--ok-bg` < `4.5:1`

---

## 5. Schéma JSON des fiches, règles LaTeX et graphes SVG

Le contrat de données des fiches est défini en **JSON Schema Draft 2020-12** dans `src/lib/schema/schema.json` (`$id: "https://sequentia.local/fiche.schema.json"`). Toute propriété inconnue (`additionalProperties: false`) est rejetée.

### 5.1 Structure racine et métadonnées

```json
{
  "schema_version": "1.2",
  "meta": {
    "titre": "Continuité et théorème des valeurs intermédiaires",
    "matiere": "maths",
    "niveau": "mpsi",
    "chapitre": "Continuité",
    "statut": "a_verifier",
    "format": "fiche",
    "exemple": false,
    "tags": ["TVI", "bijection"],
    "sources": ["cours-continuite.md"],
    "brief": { "id": "continuite-tvi", "matiere": "maths", "niveau": "mpsi", "chapitre": "Continuité", "sujet": "TVI" }
  },
  "pages": [
    {
      "titre_page": "Théorèmes fondamentaux",
      "blocks": [ /* 1 ou plusieurs blocs */ ]
    }
  ]
}
```

| Champ | Contraintes |
| --- | --- |
| `schema_version` | Requis. `"1.0"`, `"1.1"` ou `"1.2"` (utiliser `"1.2"` dès qu'un bloc `graphe` est présent). |
| `meta.titre` | Requis. Chaîne d'au plus **80 caractères**. |
| `meta.matiere` | Requis. Enum : `"maths"`, `"physique"`, `"chimie"`, `"si"`, `"philosophie"`, `"histoire"`. |
| `meta.niveau` | Requis. Enum : `"terminale"`, `"mpsi"`. |
| `meta.chapitre` | Requis. Chaîne. |
| `meta.statut` | Requis. Enum : `"a_verifier"` (brouillon / généré) ou `"verifie"` (assigné automatiquement lors de la validation). |
| `meta.format` | Optionnel. `"fiche"` (défaut, A4) ou `"post"` (`1080×1350`). |
| `meta.exemple` | Optionnel. Booléen indiquant si la fiche sert d'exemple de style prioritaire. |
| `meta.tags`, `meta.sources` | Optionnels. Tableaux de chaînes. |
| `meta.brief` | Optionnel. Objet brief d'origine permettant de relancer la génération. |
| `pages` | Requis. Tableau de **1 à 8 pages** maximum ; chaque page exige `blocks` (au moins 1 bloc) et accepte un `titre_page` optionnel. |

---

### 5.2 Référence des 11 types de blocs

Chaque bloc possède un champ discriminant `type` et n'accepte aucune propriété supplémentaire :

| `type` | Champs requis | Champs optionnels | Contraintes et rendu |
| --- | --- | --- | --- |
| `definition` | `terme`, `enonce` | — | Chaînes non vides (`minLength: 1`). |
| `theoreme` | `nom`, `enonce` | `hypotheses` | `hypotheses` : tableau non vide de chaînes (affiché en liste `<ul>`). |
| `demonstration` | `titre`, `etapes` | — | `etapes` : tableau non vide de chaînes (liste numérotée `<ol>`). |
| `methode` | `titre`, `etapes` | — | `etapes` : tableau non vide de chaînes (liste numérotée `<ol>`). |
| `formule` | `latex` | `legende` | `latex` : **aucun `$` autorisé** (`pattern: "^[^$]+$"`), rendu automatiquement en mode display `$$...$$`. |
| `piege` | `texte`, `correction` | — | Affiché avec préfixes `✗` (erreur fréquente) et `✓` (correction). |
| `exemple` | `enonce`, `solution` | — | Affiché avec `→` devant la solution. |
| `qcm` | `question`, `choix`, `reponse`, `explication` | — | `choix` : **2 à 5** chaînes ; `reponse` : entier `≥ 0` (index base 0 traduit en `A`, `B`, `C`…). |
| `proprietes` | `titre`, `items` | — | `items` : tableau non vide d'objets `{ nom, enonce }` (tous deux requis). |
| `figure` | `svg` | `legende` | SVG inline libre, nettoyé par `sanitizeSvg()`. |
| `graphe` | `axes` | `legende`, `courbes`, `points`, `droites`, `zones` | Décrit un repère cartésien dessiné en SVG par l'application (voir § 5.5). |

> [!TIP]
> Lors de la validation (`validateFiche` dans `src/lib/schema/validate.ts`), Ajv vérifie d'abord la fiche globale, puis valide chaque bloc individuellement contre son sous-schéma `#/$defs/b_<type>` afin de produire des chemins d'erreur précis (`/pages/0/blocks/2/latex`).

---

### 5.3 Règles de linting LaTeX et macros autorisées

Le linter (`lintLatex` dans `src/lib/schema/lint.ts`) parcourt récursivement toutes les chaînes du JSON et rejette les syntaxes incompatibles avec KaTeX ou contraires à la charte :

- **Commandes interdites** : `\usepackage`, `\begin{align}` / `\begin{equation}` / `\begin{eqnarray}` (avec ou sans `*`), `\[` ou `\(`, `\tikz`, `\textbf`.
- **Syntaxes recommandées** : `$...$` (inline) ou `$$...$$` (bloc) dans les champs textuels ; environnement `aligned` uniquement pour les équations multilignes ; LaTeX brut sans `$` dans `formule.latex`.

#### Macros disponibles automatiquement dans KaTeX (`src/lib/render/macros.ts`)

| Macro | Développement KaTeX | Macro | Développement KaTeX |
| --- | --- | --- | --- |
| `\R`, `\N`, `\Z`, `\Q`, `\C`, `\K` | `\mathbb{R}`, `\mathbb{N}`, `\mathbb{Z}`, `\mathbb{Q}`, `\mathbb{C}`, `\mathbb{K}` | `\abs{x}` | `\left\|x\right\|` |
| `\dd` | `\,\mathrm{d}` | `\norm{x}` | `\left\lVert x\right\rVert` |
| `\e` | `\mathrm{e}` | `\ps{u}{v}` | `\left\langle u,v\right\rangle` |
| `\i` | `\mathrm{i}` | `\ent{x}` | `\left\lfloor x\right\rfloor` |
| `\eps` | `\varepsilon` | `\inte{a}{b}` | `\llbracket a,b\rrbracket` |
| `\card` | `\operatorname{Card}` | | |

---

### 5.4 Assainissement SVG (`figure`)

Les blocs `figure` contiennent du SVG généré et sont injectés dans le DOM après un filtrage strict (`sanitizeSvg.ts` via `DOMParser` en mode `image/svg+xml`) :
- La racine doit obligatoirement être `<svg>` sans `<parsererror>`.
- Suppression de toute balise dangereuse ou active : `script`, `foreignobject`, `iframe`, `object`, `embed`, `link`, `style`, `audio`, `video`.
- Suppression de tout attribut commençant par `on` (`onload`, `onclick`…) et de tout attribut `href` / `xlink:href` pointant vers `javascript:` ou `data:`.

---

### 5.5 Moteur de graphes SVG (`graphe`) et parseur mathématique

Pour éviter les dessins imprécis des modèles de langage, le bloc `graphe` adopte une approche déclarative : **Gemini fournit les données mathématiques, Séquentia trace le SVG**.

#### Structure d'un bloc `graphe`

```json
{
  "type": "graphe",
  "legende": "Courbe de f(x) = x² - 1 et sa tangente en 1",
  "axes": {
    "x": { "min": -3, "max": 3, "pas": 1, "label": "x" },
    "y": { "min": -2, "max": 8, "label": "y" },
    "grille": true
  },
  "courbes": [
    { "expr": "x^2-1", "domaine": [-3, 3], "label": "f", "style": "plein" },
    { "expr": "2*x-2", "label": "tangente", "style": "tirets" }
  ],
  "points": [
    { "x": 1, "y": 0, "label": "A", "marque": "croix" }
  ],
  "droites": [
    { "x": 0, "label": "x = 0", "style": "pointilles" }
  ],
  "zones": [
    { "haut": "x^2-1", "bas": "0", "de": 1, "a": 2, "label": "Aire" }
  ]
}
```

#### Limites structurelles du schéma `b_graphe`

- `axes.x` et `axes.y` : `min < max` obligatoire ; `pas > 0` optionnel (au plus 30 graduations ; sinon `niceStep()` choisit automatiquement un pas rond `1`, `2` ou `5 × 10ⁿ` donnant environ 8 graduations) ; `label` ≤ 20 caractères ; `grille` booléen (activée par défaut si omis).
- `courbes` : max 6 éléments (`expr` ≤ 80 car., `domaine` `[min, max]`, `label` ≤ 30 car., `style`: `plein` | `tirets` | `pointilles`).
- `points` : max 20 éléments (`marque`: `rond` | `croix` | `carre`, `label` ≤ 20 car.).
- `droites` : max 6 éléments (exactement `x` **ou** `y` pour tracer une droite verticale ou horizontale, `style` par défaut `tirets`).
- `zones` : max 3 éléments (`haut`, `bas`, `de`, `a` pour remplir l'aire entre deux courbes sur `[de, a]`).

#### Parseur d'expressions sécurisé (`src/lib/graph/expr.ts`)

Les expressions (`expr`, `haut`, `bas`) sont compilées en fonctions JavaScript par un parseur récursif dédié — **jamais via `eval` ou `new Function`** :
- **Variable unique** : `x`.
- **Opérateurs** : `+`, `-`, `*`, `/`, `^` (associatif à droite via puissance unaire) et parenthèses `(...)`.
- **Multiplication explicite obligatoire** : `2*x` est valide ; `2x` lève une `ExprError` explicite.
- **Constantes** : `pi` ($\pi$), `e` ($\mathrm{e}$).
- **Fonctions supportées** : `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `sinh`, `cosh`, `tanh`, `exp`, `ln` ($\ln$), `log` ($\log_{10}$), `sqrt`, `abs`.

#### Algorithme de tracé (`src/lib/graph/plot.ts`)

1. Canevas SVG fixe `1096 × 650` (adapté à la largeur utile d'une page A4).
2. Échantillonnage de chaque courbe sur **800 points**.
3. **Coupure automatique** aux valeurs non finies, aux **asymptotes** (changement de signe avec saut supérieur à `70 %` de la hauteur de fenêtre) et aux bords verticaux via `clipSegment`.
4. Couleurs cohérentes avec la fiche : la première courbe et les zones utilisent la couleur `titre` de la palette active, les suivantes utilisent des teintes contrastées (`#1A1A1A`, `#0A66C2`, `#555555`, `#8A8A8A`).
5. Validation préalable dans `graphProblems()` : vérifie `min < max`, le nombre de graduations (≤ 30), qu'au moins un élément est tracé, et que chaque courbe possède des valeurs finies visibles dans la fenêtre `[y.min, y.max]`.

---

## 6. Intégration Gemini, résilience et jobs GitHub Actions

### 6.1 Boucle de génération et d'auto-correction (4 tours)

La fonction `generateFiche` (`src/lib/generate/loop.ts`) encadre chaque génération dans une boucle conversationnelle d'au plus **`MAX_TOURS = 4`** itérations :

```text
  [Prompt initial: charte + schéma + exemples + cours + brief + refs]
                               │
                               ▼
                     ┌───► Appel Gemini
                     │         │
                     │         ▼
                     │   extractJson() ──(JsonError)──────────┐
                     │         │                              │
                     │         ▼                              │
                     │   validateFiche() ──(Erreurs Ajv)──────┤
                     │         │                              │
                     │         ▼                              │
                     │   lintLatex() + renderFiche()          │
                     │   (LaTeX + KaTeX + overflow) ──(Err.)──┤
                     │         │                              │
                     │      [0 erreur]                        │
                     │         │                              ▼
                     │         ▼                     Tour < 4 ?
                     │   Succès (ok: true)           ├─ Oui ─► Réinjection des erreurs
                     └───────────────────────────────┘          précises dans le tour suivant
                                                     └─ Non ─► Brouillon conservé (ok: false)
```

À chaque tour, si une erreur fatale survient (clé refusée, réseau coupé, quota épuisé), la boucle s'interrompt immédiatement tout en préservant la dernière réponse brute (`last`) dans un brouillon pour ne pas perdre le travail déjà produit.

---

### 6.2 Sélection du contexte et des références

Avant d'appeler Gemini, `loadSources()` (`src/lib/generate/sources.ts`) et `buildPrompt()` (`src/lib/generate/context.ts`) assemblent automatiquement le contexte optimal :
1. **Charte** : lecture de `charte.md`.
2. **Exemples de style** (`pickExamples`, max `2` fiches) : filtre les fiches de la même matière, priorise celles marquées `meta.exemple === true`, puis classe par proximité lexicale avec le chapitre et le sujet.
3. **Extraits de cours** (`pickCourseSections`, max `3` sections) : lit en priorité `corpus/cours-json/<matiere>/<slug>.json` (ou découpe le `.md` à la volée), privilégie les cours au statut `verifie` avant `a_verifier`, et ne conserve que les sections dont les mots-clés (≥ 4 caractères) recoupent le brief.
4. **Références utilisateur** (`refsToPrompt`) : injecte les blocs sélectionnés manuellement dans **Générer** (plafonnés à `16 000` caractères, les blocs excédentaires étant ignorés proprement et signalés).

---

### 6.3 Résilience réseau, budget local et bascule de modèle

Toutes les requêtes passent par `robustPost()` (`src/lib/gemini/robust.ts`) et `withRetry()` (`src/lib/gemini/retry.ts`) :

- **Budget local (`RequestBudget`)** : avant chaque envoi, vérifie les plafonds configurés (`maxPerMinute`, `maxPerDay`) sur l'historique glissant stocké dans `localStorage`. Si le serveur répond par une surcharge (`500`, `502`, `503`, `504`, `529` — `ServerBusyError`), **la requête est remboursée** dans le compteur local via `budget.refund()`.
- **Stratégie de reprise par type d'erreur** :
  - **Surcharge (`5xx` / `529`)** : jusqu'à **4 essais** sur le modèle actif avec backoff exponentiel (`1 s`, `2 s`, `4 s`… plafonné à `16 s` + aléa jusqu'à `500 ms`), puis bascule sur le modèle suivant.
  - **Quota HTTP `429`** : extrait le délai depuis l'en-tête `Retry-After` ou le corps JSON (`retryDelay`). Si le délai est **≤ `20 s`** (`maxQuotaWaitSec`), attend puis réessaie ; s'il dépasse `20 s` (quota serveur), bascule immédiatement sur le modèle de secours. Si le blocage provient du budget local (`local: true`), remonte l'erreur sans basculer.
  - **Clé refusée (`401` / `403` / `400 API key`)** : arrêt immédiat (`AuthError`).
  - **Réseau coupé / CORS** : 1 nouvelle tentative après `1 s`, puis remontée de `NetworkError` (les erreurs du modèle de secours ne masquent jamais l'erreur d'origine du modèle principal).
- **Journal des appels** : chaque tentative (`ok`, `busy`, `quota`, `network`, `auth`, `other`) avec son modèle, numéro d'essai et latence en ms est consignée et visible dans l'interface.

---

### 6.4 Import de cours : découpage, transcription et vérification lexicale

Le pipeline d'import de cours (`src/lib/cours/`) suit quatre étapes :

1. **Découpage (`splitPdf`)** : les PDF sont scindés en lots de `lotPages` pages (défaut `5`) grâce à `pdf-lib`. Les images individuelles forment chacune un lot d'une page.
2. **Transcription (`transcribeRobust`)** : envoie le binaire en base64 inline (plafonné à `18 Mo` via `MAX_INLINE_BYTES`) avec `temperature: 0.1` et consigne d'insérer `<!-- page N -->` devant chaque page et `[illisible]` en cas de doute.
   - Si Gemini s'arrête pour longueur maximale (`finishReason === 'MAX_TOKENS'`), `ImportQueue` détecte `TruncatedError` et **redécoupe automatiquement ce lot page par page** (`splitPdf(buf, 1)`) avant de concaténer les résultats.
3. **Vérification lexicale sans IA (`verifyLot`)** :
   - Contrôle la présence, l'ordre et l'unicité des balises `<!-- page N -->`.
   - Si le PDF possède une couche texte extractible via `pdfjs-dist` (au moins 40 caractères non blancs par page en moyenne), calcule la couverture des mots distincts de 5 lettres ou plus (insensible aux accents et à la casse) :
     - Si la couverture globale du lot est **< 70 %** (`minCoverage = 0.7`) ou si une page donnée tombe **< 50 %** (`minPageCoverage = 0.5`), le lot est marqué **`suspect` (« À contrôler »)** avec le détail des pages faibles.
     - Pour les scans/photos sans texte, seuls les repères de pages sont contrôlés.
4. **Enregistrement (`saveCours` + `coursToJson`)** : produit le `.md` dans `corpus/cours/` et son pendant structuré `.json` dans `corpus/cours-json/`.

---

### 6.5 Exécution distante sur GitHub Actions (branche `jobs`)

Pour les générations ou transcriptions longues sans garder le navigateur ouvert :

1. **Envoi (`queueJob` + `flushOutbox`)** :
   - L'application place la tâche (`job.json` + éventuels PDF dans `cours/`) dans `IndexedDB` (`remote-outbox`). Si le réseau est coupé, la tâche attend sur l'appareil et repart automatiquement dès la reconnexion (`reconcile`).
   - `GithubRepo.commitFiles()` utilise la **Git Data API** (création de blobs → tree → commit → mise à jour de ref) pour créer ou mettre à jour la branche `jobs` en **un seul commit atomique** (un seul déclenchement du workflow).
2. **Exécution (`remote/sequentia-job.yml` → `remote/run-job.ts`)** :
   - Le workflow s'exécute sur `ubuntu-latest` (Node 22), extrait la branche `jobs`, la branche de contenu et le code de l'application.
   - `run-job.ts` simule un DOM minimal avec `JSDOM` pour réutiliser exactement les mêmes modules (`loadSources`, `buildPrompt`, `generateFiche`, `validateFiche`, `lintLatex`, `renderFiche` pour KaTeX, `splitPdf`, `transcribeRobust`, `verifyLot`).
   - À chaque étape, le runner met à jour `jobs/<id>/status.json` et le pousse sur la branche `jobs`.
   - En fin de tâche, il écrit `jobs/<id>/result.json` (et `result.md` pour un cours).
3. **Récupération et annulation (`poll` / `checkPending`)** :
   - Tant que l'application est ouverte, elle interroge `status.json` toutes les **15 secondes** (et au démarrage).
   - Dès que `etat === 'termine'`, le résultat est importé localement dans `drafts` (fiche) ou dans `ImportQueue` (cours).
   - Cliquer sur **Annuler sur GitHub** écrit `jobs/<id>/cancel`, que le runner vérifie avant chaque appel Gemini ou lot suivant.

> [!WARNING]
> **Limites du runner distant** :
> 1. `JSDOM` ne calcule pas de géométrie CSS réelle : le contrôle de débordement de page (`overflow: []`) est différé à l'ouverture du brouillon dans **Relire**.
> 2. Le dépôt `Fiches` **doit rester privé** lorsque des PDF de cours sous droits d'auteur transitent par la branche `jobs`.
> 3. La branche `jobs` conserve les PDF dans son historique Git ; il est recommandé de la supprimer ponctuellement (l'application la recrée automatiquement au prochain envoi).

---

## 7. Rendu typographique et pipeline d'export PDF / PNG

### 7.1 Formats de page, palettes et typographie isolée

Les dimensions cibles (`src/lib/render/formats.ts`) sont fixes en pixels CSS :
- **`fiche`** : `1240 × 1754 px` (A4 portrait à 150 DPI, converti en `595.28 × 841.89 pt` à l'export PDF).
- **`post`** : `1080 × 1350 px` (format 4:5, converti à `0.75 pt/px` soit `810 × 1012.5 pt` en PDF).

Les couleurs (`--f-rouge`, `--f-rouge-fonce`, `--f-rose`) et paramètres typographiques (`--f-font-titre`, `--f-font-section`, `--f-font-corps`, `--f-k`, `--f-k-titre`, `--f-k-section`, `--f-k-corps`) sont appliqués uniquement sur le conteneur racine `[data-fiche]` de la fiche : l'interface de l'application et les fiches restent stylistiquement indépendantes.

---

### 7.2 Rendu hors écran et contrôle de débordement

Dans l'interface, `FitPreview` réduit visuellement les pages via une transformation CSS afin qu'elles tiennent dans l'écran d'un iPad ou d'un téléphone. Cependant :
- **Mesure du débordement (`renderOffscreen` + `checkOverflow`)** : effectuée dans un conteneur hors écran (`left: -99999px`) à échelle `1:1` et après `document.fonts?.ready`, car un onglet masqué (`display: none`) n'a pas de hauteur mesurable (`clientHeight === 0`). Une page déborde dès que `scrollHeight > clientHeight + 1`.
- **Fabrication des exports (`withOffscreenPages`)** : reconstruit également la fiche hors écran à taille réelle (`1240 × 1754` ou `1080 × 1350`) pour que le niveau de zoom d'aperçu n'altère jamais la netteté des exports.

---

### 7.3 Export PNG, PDF vérifié et impression vectorielle

Séquentia propose trois modes de sortie depuis **Bibliothèque** :

1. **Export PNG (`src/lib/export/png.ts`)** :
   - Capture chaque `.fiche-page` via `modern-screenshot` (`domToBlob`).
   - **Protection Safari iOS** : `pickScale()` ajuste dynamiquement le facteur d'échelle (cible `2×`) pour ne jamais dépasser le plafond connu de canevas Safari de **`16 777 216` pixels** (`4096 × 4096`).
   - `isLikelyBlank()` rejette toute image inférieure à `4 Ko` (symptôme fréquent d'un échec silencieux de rendu canevas).
2. **Export PDF vérifié (`src/lib/export/pdfBuild.ts`)** :
   - Génère les PNG haute résolution de chaque page, vérifie chaque blob à la fois par taille (`< 4 Ko`) et par **analyse statistique des pixels** (`blobIsBlank` réduit l'image à 80 px de large et vérifie que l'écart-type des niveaux de gris atteint au moins `minStd = 3`).
   - Assemble le PDF multi-pages avec `pdf-lib` aux dimensions exactes du format.
   - Relit le binaire final via `verifyPdf()` : présence de l'en-tête `%PDF-`, relecture valide par `PDFDocument.load()`, correspondance exacte du nombre de pages et taille minimale (`≥ 2000` octets). Affiche ensuite un rapport détaillé (*nb de pages, poids en Ko, aucune page vide*).
3. **Impression vectorielle (`src/lib/export/pdf.ts`)** :
   - Injecte une règle `@page { size: <width>px <height>px; margin: 0 }` et appelle `window.print()`. Produit un PDF purement vectoriel avec polices et formules sélectionnables via Safari (*Enregistrer dans Fichiers*).

---

## 8. Sécurité, confidentialité et stratégie de tests

### 8.1 Modèle de sécurité et politique CSP

- **Content-Security-Policy (`index.html`)** : restreint explicitement `connect-src` aux origines autorisées (`https://api.github.com`, `https://generativelanguage.googleapis.com`, `https://www.googleapis.com`, `https://identitytoolkit.googleapis.com`, `https://securetoken.googleapis.com` et le domaine d'authentification Firebase du projet).
- **Aucune télémétrie ni backend tiers** : aucune donnée d'usage, aucun cookie analytique, aucun stockage distant hors du dépôt GitHub et (sur action explicite) du Google Drive de l'utilisateur.
- **Protection des jetons et mutations Drive** : le jeton OAuth Google Drive est conservé uniquement en mémoire vive (jamais dans `localStorage` ou `sessionStorage`) avec scopes minimaux (`drive.readonly` et `drive.file`), et toute écriture ou remplacement de fichier sur Google Drive exige une confirmation explicite via modale.
- **Protection contre l'injection** :
  - Tout texte de fiche ou de cours Markdown est inséré via des nœuds texte DOM (jamais `innerHTML`), à l'exception des formules KaTeX et des SVG filtrés par `sanitizeSvg()`. Les liens Markdown n'acceptent que les schémas `http://` et `https://`.
  - Le parseur d'expressions de graphes (`expr.ts`) n'exécute aucune chaîne arbitraire (`eval` proscrit).
  - Le runner distant (`remote/run-job.ts`) lit `job.json` exclusivement comme structure de données sans jamais l'interpoler dans une commande shell (`execFileSync('git', [...])` avec arguments séparés).

---

### 8.2 Tests automatisés et vérification de parité

Le projet dispose d'une suite complète exécutée via **Vitest** dans un environnement **jsdom** avec simulation d'IndexedDB (`fake-indexeddb`) :

- **Validation et schéma** : conformité Draft 2020-12 (`schema.test.ts`), règles de linting LaTeX (`lint.test.ts`), validation des exemples v1.0 et v1.1 (`tests/fixtures/`).
- **Moteur de graphes et rendu** : parseur `expr.ts`, détection d'asymptotes, clipping et tracé SVG (`graph.test.ts`), rendu DOM, macros KaTeX et assainissement SVG (`render.test.ts`), palettes et typographie (`palette.test.ts`, `style.test.ts`), thèmes et contraste WCAG (`themes.test.ts`, `theme.test.ts`).
- **Gemini, génération et résilience** : retries, backoff, remboursement du budget local, bascule de modèle (`retry.test.ts`, `gemini.test.ts`, `gemini2.test.ts`), boucle de génération en 4 tours (`generate.test.ts`), sélection de contexte et références (`sources.test.ts`, `refs.test.ts`).
- **Cours, GitHub et tâches distantes** : découpage, vérification lexicale par lot, file reprenable et cours JSON (`cours.test.ts`, `cours2.test.ts`, `queue2.test.ts`, `verify.test.ts`, `coursjson.test.ts`), client GitHub, diagnostic et polices (`repo.test.ts`, `diagnose.test.ts`, `fonts.test.ts`), outbox, polling et exécution simulée de jobs (`remote.test.ts`).
- **Exports, stockage et UI** : vérification PDF/PNG et détection de pages blanches (`pdfbuild.test.ts`, `png.test.ts`), IndexedDB/mémoire (`db.test.ts`), préférences (`settings.test.ts`), gestion des brouillons (`brouillons.test.tsx`), store de tâches et tests fumée des écrans (`jobs.test.ts`, `runners.test.ts`, `ui-smoke.test.tsx`).
- **Script de parité (`scripts/parity.mjs`)** : permet de contrôler en local tout un dossier de fiches `.json` contre `schema.json` avec le même verdict `OK` / `ERREUR` que l'ancien validateur Python du corpus.
