# Évolutions, architecture hybride et pistes de personnalisation — Séquentia

Ce document regroupe à la fois :
1. **Les fonctionnalités implémentées dans cette version** (architecture hybride GitHub + Google Drive, rendu Markdown enrichi dans **Bibliothèque** et **Cours**, rôle optionnel des jobs GitHub Actions).
2. **Les spécifications techniques détaillées** pour personnaliser le prompt Gemini, le logo des fiches, le rendu des formules mathématiques, la densité des pages A4 et les palettes en dégradés.

---

## 1. Consignes envoyées à Gemini (`buildPrompt`, `graphRules`, boucle 4 tours)

### 1.1 Génération de fiches (`src/lib/generate/context.ts` & `loop.ts`)

Lors de chaque génération, `buildPrompt()` assemble un prompt **système** et un prompt **utilisateur** :

- **Prompt système (`system`)** :
  - Rôle éditorial : auteur de fiches Séquentia pour le niveau `brief.niveau` (`terminale` ou `mpsi`), répondant **uniquement** par un JSON valide (aucun texte autour).
  - **Rigueur** : hypothèses explicites, quantificateurs corrects, aucune affirmation non justifiée, interdiction de contredire les extraits de cours fournis.
  - **Règles LaTeX** : `$...$` / `$$...$$` dans les champs textuels avec double échappement JSON (`\\frac{a}{b}`), LaTeX brut sans `$` dans `formule.latex`, macros de la charte (`\R`, `\dd`, `\e`, `\i`, `\abs{}`, `\inte{a}{b}`, `\card`…), interdiction de `\usepackage`, TikZ, `\textbf` dans les formules, et `aligned` uniquement pour le multiligne.
  - **Règles sur les schémas (`graphRules`)** : si activé (`auto` ou `oui`), demande à Gemini de **décrire mathématiquement** un bloc `graphe` (bornes `axes`, expressions `expr` avec multiplication explicite `2*x`, `points`, `droites`, `zones`) que Séquentia trace ensuite en SVG déterministe.
  - **Densité et format** : *« Format « fiche » (A4) : une page dense par idée directrice. Format « post » : pages courtes de 1080×1350. »*
  - **Charte éditoriale (`charte.md`)** et **JSON Schema complet (`src/lib/schema/schema.json`)** injectés in extenso.
- **Prompt utilisateur (`user`)** :
  - Jusqu'à **2 fiches d'exemple** de la même matière (`pickExamples`, priorité aux fiches marquées `meta.exemple === true`).
  - Les **références manuelles** (`refsToPrompt`, plafonnées à `16 000` caractères, en mode *inspiration* ou *reprise exacte*).
  - Jusqu'à **3 extraits de cours** les plus pertinents (`pickCourseSections`, priorité aux cours `verifie`).
  - L'objet **Brief** complet (`matiere`, `niveau`, `chapitre`, `sujet`, `points`, `pieges`, `exemples`, `exclusions`, `qcm`, `consignes`…).
- **Boucle d'auto-correction (`generateFiche`, `MAX_TOURS = 4`)** :
  - À chaque tour, l'application vérifie `extractJson()` → `validateFiche()` (Ajv) → `lintLatex()` → `renderFiche()` (KaTeX + débordement de page hors écran).
  - Toute erreur précise (`code`, `path`, `message`) est réinjectée dans un message utilisateur pour le tour suivant jusqu'à obtenir 0 erreur.

### 1.2 Transcription de cours (`src/lib/cours/transcribe.ts`)

Pour chaque lot de `lotPages` pages PDF ou d'images (`temperature: 0.1`) :
- Consigne d'insérer `<!-- page N -->` devant chaque page, de retranscrire fidèlement sans inventer (`[illisible]` en cas de doute), d'utiliser `$...$` / `$$...$$`, et de décrire schémas/figures entre crochets.
- En cas de coupure `MAX_TOKENS`, `ImportQueue` redécoupe automatiquement le lot page par page.

---

## 2. Personnaliser le logo sur les fiches

Actuellement, le logo de l'en-tête de fiche est généré en dur dans `src/lib/render/renderFiche.ts` (ligne 92) :

```ts
head.append(el('span', 'fiche-logo', 'sequentia'));
```

Et stylé dans `src/theme/theme.css` :

```css
[data-fiche] .fiche-logo {
  font-family: var(--f-font-titre, var(--font-titre));
  font-style: italic;
  font-size: calc(44px * var(--f-k, 1));
  color: var(--f-rose);
}
```

### Pistes d'implémentation pour un logo sur mesure
1. **Logo textuel configurable** : ajouter un champ `ficheLogoTexte` dans `Settings` (`src/lib/storage/settings.ts`) et remplacer `'sequentia'` dans `renderFiche.ts` par le texte configuré (avec `'sequentia'` par défaut).
2. **Logo image / SVG personnalisé** :
   - Stocker un Data URL PNG/JPEG ou un SVG nettoyé par `sanitizeSvg()` dans `Settings` (ou dans un fichier `logo.svg` / `logo.png` du dépôt `Fiches`).
   - Dans `renderFiche.ts`, afficher un `<img class="fiche-logo-img" />` (ou un `<span class="fiche-logo-svg">` assaini) à la place ou à côté du texte, contraint en hauteur (`max-height: 52px; width: auto; object-fit: contain`) pour garantir un export PNG/PDF fiable dans `modern-screenshot` (les Data URL locales évitent tout blocage CORS lors de la capture canevas).

---

## 3. « Petits traits » sous les grandes formules mathématiques (diagnostic & suppression)

### Causes fréquentes dans KaTeX + CSS
Lorsque des petits traits ou filets apparaissent sous ou dans de grandes formules (`$$...$$` / `.formule` / `.katex-display`), quatre causes précises sont à vérifier :

1. **Filets internes KaTeX (`\frac`, `\overline`, `\underline`, `\sqrt`) sous zoom / scaling** :
   - KaTeX dessine les barres de fraction (`.frac-line`) et les surlignages avec `border-bottom-width` ou `height` très fin (`0.04em`). Lorsque `.fit-inner` applique une mise à l'échelle CSS (`transform: scale(...)`) sur un écran Retina/iPad, un arrondi sous-pixel peut rendre une barre fantôme ou décalée, ou au contraire faire déborder la boîte englobante.
2. **Soulignement ou bordure héritée du thème / d'un conteneur** :
   - Un `border-bottom` sur un titre ou lien parent, ou un `text-decoration: underline` qui traverse un `<span>` KaTeX.
3. **Ascenseur horizontal ou trait de coupe `overflow` sur `.katex-display`** :
   - Si une formule est très large et qu'un conteneur a `overflow-x: auto`, certains navigateurs (macOS/WebKit ou CSS `scrollbar`) affichent une fine ligne de défilement sous la formule.
4. **Décalage de ligne de base / `line-height` hérité** :
   - `theme.css` annule partiellement l'interligne via `[data-fiche] { line-height: normal; }`, mais si un style global modifie `span` ou `border`, KaTeX utilise de nombreux `<span>` imbriqués.

### Correctif CSS ciblé recommandé
Dans `src/theme/theme.css`, verrouiller explicitement les formules des fiches et des aperçus Markdown :

```css
[data-fiche] .formule .katex-display,
.md-preview .katex-display {
  margin: 0.4em 0;
  overflow-x: auto;
  overflow-y: hidden;
  text-decoration: none;
}

[data-fiche] .formule .katex,
.md-preview .katex {
  text-decoration: none;
  border-bottom: 0;
}

/* Si le trait provient d'une barre de défilement résiduelle sur WebKit : */
[data-fiche] .formule .katex-display::-webkit-scrollbar {
  display: none;
}
```

Si le trait provient d'un bloc spécifique (ex. `\underline` généré par Gemini ou une bordure sur `.bloc`), il est également possible d'interdire `\underline` dans `src/lib/schema/lint.ts` ou d'inspecter le DOM exact dans les DevTools sur `.katex-html`.

---

## 4. Remplir davantage les pages et utiliser l'espace plus intelligemment

Aujourd'hui, chaque page de fiche (`1240 × 1754 px` en A4) empile tous ses blocs sur **une seule colonne verticale** (`[data-fiche] .fiche-corps { display: flex; flex-direction: column; gap: 22px; }`) avec de grandes marges (`padding: 64px 72px`) et des corps de texte à `30px` (`bloc-titre` à `54px`).

### Comment densifier intelligemment la mise en page
1. **Grille adaptative à 2 colonnes sur `.fiche-corps`** :
   - Passer `.fiche-corps` en `display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 24px; align-content: start;`.
   - Attribuer `grid-column: 1 / -1` (pleine largeur) aux blocs naturellement longs ou graphiques : `theoreme`, `demonstration`, `methode`, `formule` large, `graphe`, `figure`.
   - Laisser les blocs compacts (`definition`, `piege`, `exemple`, `proprietes`, `qcm`) se placer automatiquement par paires côte à côte sur 2 colonnes !
2. **Marges et échelles typographiques plus serrées** :
   - Réduire `.fiche-page` de `padding: 64px 72px` à `padding: 44px 52px` et `gap: 14px`.
   - Utiliser `ficheTailles` (déjà existant dans Réglages) ou abaisser légèrement la base (`bloc`: `25px–27px`, `bloc-titre`: `40px–44px`) tout en gardant la séparation en encarts discrets (`border-left` ou fond très léger `#FAFAFB` sur `.bloc-piege` / `.bloc-exemple`).
3. **Ajuster le prompt Gemini (`buildPrompt`)** :
   - Préciser dans `src/lib/generate/context.ts` que les blocs courts (`definition`, `piege`, `exemple`) peuvent être regroupés sur une même page (6 à 9 blocs denses par page A4 au lieu de 3 à 4).
   - Comme `checkOverflow()` mesure le vrai rendu DOM (`scrollHeight > clientHeight + 1`), la boucle à 4 tours s'adaptera automatiquement à la nouvelle densité !

---

## 5. Couleurs en dégradés sur les fiches et l'interface

Actuellement, `FichePalette` (`src/lib/render/palette.ts`) applique trois couleurs unies (`--f-rouge`, `--f-rouge-fonce`, `--f-rose`).

### Comment supporter de vrais dégradés
1. **Étendre `FichePalette`** :
   - Ajouter deux champs optionnels : `titreFin?: string` (couleur de fin du dégradé) et `gradientAngle?: number` (ex. `135` degrés), avec variable CSS `--f-titre-grad: linear-gradient(135deg, var(--f-rouge), var(--f-rouge-2))`.
2. **Rendu texte en dégradé (`.fiche-titre`, `.bloc-titre`, `.fiche-logo`)** :
   ```css
   [data-fiche] .fiche-titre,
   [data-fiche] .bloc-titre {
     background-image: var(--f-titre-grad, none);
     -webkit-background-clip: text;
     background-clip: text;
     color: var(--f-rouge); /* repli si pas de dégradé */
   }
   [data-fiche][data-gradient="1"] .fiche-titre,
   [data-fiche][data-gradient="1"] .bloc-titre {
     -webkit-text-fill-color: transparent;
   }
   ```
3. **Compatibilité export PDF/PNG (`modern-screenshot`) et SVG (`graphe`)** :
   - Tester impérativement la capture `domToBlob` sur Safari/WebKit (certains moteurs Safari rendent mal `background-clip: text` avec `-webkit-text-fill-color: transparent` dans les SVG/foreignObject de capture ; en cas de perte à l'export PNG/PDF, privilégier le dégradé sur les **bordures, badges, fonds d'encadrés et courbes SVG** via `<linearGradient id="seq-grad">` dans `src/lib/graph/plot.ts`).
4. **Contrôle de contraste WCAG** :
   - Dans `paletteWarnings()`, vérifier le contraste sur fond blanc (`>= 3:1`) pour **les deux extrémités** du dégradé (`titre` et `titreFin`).

---

## 6. Architecture hybride (GitHub + Google Drive) et jobs GitHub Actions

### 6.1 Pourquoi conserver GitHub Actions en mode personnel ?
Les jobs GitHub Actions (`remote/sequentia-job.yml` + `remote/run-job.ts`) ne sont **pas obligatoires** pour utiliser Séquentia :
- Toute génération de fiche et toute transcription de cours peuvent s'exécuter **100 % en local dans le navigateur**.
- Les workflows sur la branche `jobs` servent uniquement d'**accélérateur asynchrone** (lancer un gros PDF de cours et fermer l'iPad pendant que GitHub exécute Node 22 en arrière-plan).
- Vous pouvez donc les garder **uniquement pour votre dépôt personnel privé `Fiches`** tout en utilisant Séquentia normalement pour tout le reste.

### 6.2 Ce qu'apporte le mode hybride Google Drive (implémenté)
- **GitHub (`Fiches`) reste la source de vérité du corpus** : index unique, versioning des `.json` et `.md`, `charte.md`, polices `fonts/` et exécution optionnelle des jobs.
- **Google Drive s'ajoute comme espace personnel pratique** :
  - **Réglages** : connexion OAuth via bouton officiel Google (`gsi-material-button`). Le jeton OAuth reste **strictement en mémoire vive** (jamais écrit dans `localStorage` ni `sessionStorage`).
  - **Cours** : panneau **Importer depuis Google Drive** permettant de parcourir et rechercher des PDF, images ou fichiers `.md`/`.tex`/`.txt` dans votre Drive, puis de les injecter dans la file de transcription.
  - **Bibliothèque** : bouton **Enregistrer sur Drive (PDF)** qui génère un PDF vérifié page par page, crée ou retrouve le dossier `Séquentia` dans Mon Drive, et affiche une **boîte de confirmation explicite** avant de créer ou remplacer le fichier.

---

## 7. Rendu Markdown enrichi dans Bibliothèque et Cours (implémenté)

- `renderMarkdownPreview()` (`src/lib/cours/preview.ts`) prend désormais en charge :
  - Titres `#` à `####`, paragraphes, filets horizontaux `---`.
  - Gras `**...**`, italique `*...*`, code inline `` `...` ``, liens sécurisés `https://...`, sans jamais altérer le contenu mathématique `$...$` / `$$...$$` ni utiliser `innerHTML` sur du texte non fiable.
  - Blocs de code `` ``` ``, blocs mathématiques multilignes `$$ ... $$`, tableaux Markdown `| ... |`, listes à puces et ordonnées.
  - Citations multi-lignes avec coloration sémantique (`data-callout` pour `Définition`, `Théorème`/`Proposition`, `Propriété`, `Méthode`/`Démonstration`, `Exemple`, `Piège`/`Attention`, `Remarque`/`Note`), et badges `<!-- page N -->`.
- Dans **Bibliothèque**, les fichiers de cours `.md` s'affichent par défaut en **Rendu** avec un sélecteur **Rendu / Source brute**.
