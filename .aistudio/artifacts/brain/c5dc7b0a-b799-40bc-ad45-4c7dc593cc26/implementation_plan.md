# Documentation complète de Séquentia

Ce plan décrit la création d'une documentation exhaustive en français, réunie dans un unique document de référence sous le dossier `docs/`, à destination des utilisateurs finaux (étudiants) et des développeurs souhaitant comprendre, configurer, maintenir ou étendre Séquentia.

## User Review & Critical Decisions

> [!IMPORTANT]
> Les choix suivants ont été confirmés lors de l'entretien initial et guident la structure du document. Une option par défaut est proposée pour le nom du document unique.

- **Public cible confirmé** : Documentation complète à double entrée — guide pratique pour les utilisateurs et référence d'architecture pour les développeurs.
- **Format confirmé** : Un seul fichier Markdown détaillé dans le dossier `docs/`.
- **Sujets prioritaires confirmés** : Architecture et flux de données, schéma JSON des fiches (blocs et graphes SVG), intégration Gemini / résilience / jobs GitHub Actions, guide d'installation, réglages et exports PDF/PNG.
- **Langue confirmée** : Français, aligné avec l'interface et la terminologie de l'application.
- **Choix proposé (défaut recommandé)** : Nommer ce document unique `docs/DOCUMENTATION.md` et laisser le guide de démarrage existant à la racine intact, ou y ajouter ultérieurement un simple lien si souhaité.

---

## 1. Overview & Core Concept

- **Ce que fournit la documentation** : Un manuel unifié structuré en grande table des matières cliquable qui couvre l'ensemble du cycle de vie de Séquentia — de l'installation locale ou en ligne jusqu'au rendu vectoriel, l'export vérifié et l'exécution distante sur GitHub Actions.
- **Public cible** :
  - *Utilisateurs / Étudiants* : Prise en main sur iPad et navigateur, connexion au dépôt de fiches, configuration de la clé Gemini, génération de fiches, relecture, import de cours PDF/images et export PDF/PNG.
  - *Développeurs / Mainteneurs* : Architecture client-only, contrats de données, pipeline de validation multi-couches, parseur mathématique sécurisé pour les graphes, stratégie de reprise sur pannes réseau/quota et exécuteur distant.
- **Valeur apportée** : Éliminer la fragmentation entre les spécifications historiques, le guide d'installation et le détail réel de l'implémentation (schéma v1.2, graphes SVG, brouillons locaux, cours structurés en JSON, jobs en arrière-plan).

---

## 2. User Experience & Visual Design (Structure éditoriale)

La documentation adopte une hiérarchie éditoriale claire, conçue pour être lue aussi bien de façon linéaire que par consultation ciblée :

- **Sommaire structuré et parcours de lecture** : Une table des matières en tête du document distingue clairement le parcours « Utilisateur » (Premiers pas, Écrans, Réglages, Exports) et le parcours « Développeur » (Architecture, Schéma, Pipeline IA, Jobs distants, Tests).
- **Diagrammes ASCII et tableaux synthétiques** : Des schémas en boîtes Unicode illustrent l'architecture globale, la boucle de génération en 4 tours, la machine à états des brouillons et des jobs distants, ainsi que le pipeline d'export vérifié.
- **Blocs d'avertissement et encadrés** : Utilisation d'alertes Markdown (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`) pour mettre en avant les limites connues (contraintes Safari/iOS sur les canevas, sécurité de la clé API, contrôle de débordement navigateur vs serveur).
- **Exemples JSON complets et annotés** : Fourniture d'exemples concrets de briefs, de fiches conformes au schéma 1.2 et de définitions de blocs `graphe` avec expressions mathématiques valides.

---

## 3. Key Product Decisions & Trade-Offs

- **Document unique auto-portant vs multiple fichiers thématiques**
  - *Approche choisie* : Regrouper toute la documentation dans un seul fichier Markdown bien segmenté avec ancres internes et table des matières détaillée.
  - *Pourquoi* : Conforme au choix utilisateur ; facilite la recherche plein texte (`Ctrl+F`), la lecture hors ligne et le partage en un seul lien.
  - *Alternative écartée* : Découper en 5–6 sous-documents séparés, ce qui fragmenterait la navigation sans outil de site de doc dédié (VitePress/Docusaurus).

- **Documentation fidèle au code réel vs reprise des specs initiales**
  - *Approche choisie* : Documenter exclusivement les comportements, constantes, modèles par défaut, formats et mécanismes effectivement présents dans l'application aujourd'hui (schéma `1.0`/`1.1`/`1.2`, 11 types de blocs, 5 thèmes d'interface, 6 palettes de fiches, parseur d'expressions mathématiques).
  - *Pourquoi* : Les anciennes specs de conception ne reflètent plus les évolutions ultérieures (brouillons sans validation, graphes SVG, cours JSON, bascule de modèle principal/secours, jobs GitHub).

- **Périmètre des modifications**
  - *Approche choisie* : Création du seul document cible dans `docs/`, sans altérer le code applicatif ni les tests existants.
  - *Pourquoi* : Garantit zéro régression fonctionnelle et respecte la demande de documentation pure.

---

## 4. Technical Architecture & Data Strategy (Plan du contenu technique)

La documentation modélisera et détaillera l'ensemble du système Séquentia autour du flux suivant :

```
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

### Cartographie des grandes parties du document à rédiger

1. **Présentation générale et philosophie du projet** : Objectifs de Séquentia (application Web statique sans serveur applicatif propre), séparation stricte entre le code public et le dépôt privé de contenu (`Fiches`), fonctionnement sur poste et iPad (PWA).
2. **Guide d'installation, déploiement et prise en main** :
   - Prérequis Node.js, installation des dépendances, lancement en local (`npm run dev`), compilation (`npm run build`), exécution des tests (`npm test`) et vérification de parité.
   - Structure attendue du dépôt privé `Fiches` (`charte.md` avec checklist optionnelle, dossier des polices, arborescence `corpus/json`, `corpus/cours`, `corpus/cours-json`).
   - Création et permissions minimales du jeton GitHub (*Contents: Read & Write*) et de la clé Gemini.
3. **Guide utilisateur complet par écran** :
   - **Réglages** : Connexions et diagnostics GitHub/Gemini, modèle principal et modèle de secours, bascule active, plafonds locaux (requêtes par minute / par jour), taille des lots PDF, choix du thème d'interface (5 thèmes, modes Auto/Clair/Sombre avec contrôle de contraste WCAG), palettes de fiches (6 préréglages + personnalisé), polices et curseurs de taille (70 % à 150 %).
   - **Générer** : Rédaction ou import de brief, sélection de références (fiches ou blocs ciblés, mode inspiration ou reprise), réglage des schémas (`auto`, `oui`, `non`), suivi des tours en direct, journal des appels, génération locale vs envoi sur GitHub.
   - **Relire** : Éditeur par blocs ou JSON brut, auto-enregistrement des brouillons locaux (y compris JSON invalides à corriger), liste des contrôles bloquants (schéma, LaTeX, KaTeX, débordement), correction assistée par Gemini, checklist manuelle et résolution de conflits GitHub lors de la validation.
   - **Bibliothèque** : Consultation et filtrage des fiches et cours, marquage comme exemple de style, envoi complet ou partiel de blocs vers Générer, création de fiche depuis un cours, exports.
   - **Cours** : Import PDF, images ou texte ; découpage en lots ; transcription page par page avec repères `<!-- page N -->` ; vérification automatique de couverture lexicale par rapport au PDF ; relance ciblée d'un lot suspect ; enregistrement double (Markdown + JSON structuré par sections).
4. **Architecture technique et flux de données** :
   - Couche présentation (vues React, bandeau de tâches persistant, mise à l'échelle adaptative de l'aperçu).
   - Persistance locale hybride (`localStorage` pour les préférences et le budget/journal, `IndexedDB` avec repli automatique en mémoire pour les brouillons, références, files d'import de cours et boîte d'envoi de jobs distants).
   - Gestionnaire de tâches en arrière-plan navigateur (survit aux changements d'onglet, alerte de fermeture, titre d'onglet dynamique).
5. **Schéma JSON des fiches, règles de linting et graphes SVG** :
   - Structure racine (`schema_version` `1.0`/`1.1`/`1.2`, `meta`, `pages` de 1 à 8 pages).
   - Référence complète des 11 types de blocs (`definition`, `theoreme`, `demonstration`, `methode`, `formule`, `piege`, `exemple`, `qcm`, `proprietes`, `figure`, `graphe`) avec champs obligatoires, optionnels et contraintes.
   - Règles de linting LaTeX (commandes interdites, délimiteurs) et assainissement SVG (`DOMParser`, suppression des balises actives et attributs événementiels).
   - Moteur de graphes SVG : syntaxe du parseur récursif sécurisé (opérateurs, constantes, fonctions autorisées, multiplication explicite obligatoire), calcul automatique des graduations rondes, détection des asymptotes, clipping sur la fenêtre, rendu multi-courbes, zones, droites et points.
6. **Intégration Gemini, résilience et jobs GitHub Actions** :
   - Pipeline de génération en 4 tours maximum avec réinjection des erreurs exactes (`json`, `schema`, `lint`, `katex`, `overflow`).
   - Stratégie de résilience (`withRetry`, comptage et remboursement du budget local sur erreur serveur 5xx/529, backoff exponentiel avec aléa, attente de quota court vs bascule sur modèle de secours, gestion des réponses tronquées `MAX_TOKENS` en redécoupant page par page).
   - Architecture des jobs distants sur la branche `jobs` : commit atomique via Git Data API, réconciliation hors-ligne, exécution via GitHub Actions en environnement Node/JSDOM, limites connues (contrôle de débordement différé à la relecture dans le navigateur), sécurité et annulation.
7. **Rendu typographique et pipeline d'export PDF / PNG** :
   - Formats de sortie (`fiche` A4 portrait `1240×1754` à 150 DPI et `post` `1080×1350`).
   - Rendu hors écran à échelle 1:1 indépendant du zoom d'aperçu, chargement dynamique des polices du dépôt, variables CSS isolées (`--f-*`).
   - Export PNG adaptatif (plafond canevas Safari 16,7 MP et détection de pages blanches), assemblage PDF vectorisé/rasterisé avec vérification d'intégrité (`%PDF-`, relecture du nombre de pages, détection de rendu vide) et impression navigateur vectorielle.
8. **Sécurité, confidentialité et stratégie de tests** :
   - Politique de sécurité (CSP, exécution purement client, absence de télémétrie, évaluation sans `eval` des expressions mathématiques).
   - Couverture des tests automatisés (suites unitaires et composants avec Vitest + jsdom + fake-indexeddb) et script de parité avec le validateur externe.
