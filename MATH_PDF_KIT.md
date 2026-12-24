# Kit typographique PDF Maths (CPGE) — Séquentia

Ce guide verrouille la façon dont Séquentia (et les IA associées) produisent des polycopiés de mathématiques propres, compacts et rigoureux — adaptés au moteur réel **Markdown + KaTeX + SVG + Export A4** de l’application.

## 1. Fichiers de référence verrouillés

| Rôle | Fichier |
|---|---|
| Macros mathématiques officielles (`\R`, `\N`, `\Z`, `\dd`, `\card`, `\inte{a}{b}`, …) | `src/lib/render/macros.ts` |
| Normalisation, micro-typo, doublons, équations larges & règles 4 passes | `src/lib/cours/mathPdfKit.ts` |
| Rendu des schémas structurés, `:::figure` & choix **Mon schéma ↔ Schéma généré** | `src/lib/cours/figureBlocks.ts` & `src/lib/cours/figureSvg.ts` |
| Mise en page A4, styles d’encadrés & preuves aérées (`Démonstration`) | `src/theme/design.css` & `src/lib/export/coursPdf.ts` |
| Capture visuelle A4 / QA avant export | `src/lib/cours/renderSnapshot.ts` |

## 2. Les 4 passes obligatoires

1. **Passe 1 — Fidélité mathématique** : transcrire en Markdown sémantique (`#`, `##`, `###`, `> **Théorème.**`, `> **Démonstration.**`) sans jamais inventer ; signaler les ambiguïtés avec `[illisible]`.
2. **Passe 2 — Normalisation & doublons** : appliquer `normalizeMathMacros()` (`\mathbb{R}` → `\R`, `\operatorname{Card}` → `\card`, `\varepsilon` → `\eps`) et repérer/supprimer les sections dupliquées (`detectDuplicateSections()`).
3. **Passe 3 — Figures & micro-typographie** : retirer les `$...$` parasites autour des dates/nombres courants (`276 av. J.-C.`, `de 1 à 50`, `4 000 €`), mettre les équations longues en `\begin{aligned} ... \end{aligned}`, et respecter les styles SVG verrouillés (`viewBox="0 0 680 H"`, fond `#FFFFFF`, palette `#0F172A` / `#1E293B` / `#DD0033` / `#0A66C2`).
4. **Passe 4 — Recette visuelle A4** : inspecter les pages rendues (marges `10 × 11 mm`, `COURS_PAD_X = 44`), vérifier l’absence d’encadrés coupés (`break-inside: avoid`), d’équations tronquées (`overflow: visible` à l’impression) et de doublons.

## 3. Checklist de recette avant export

- [ ] **0 erreur KaTeX** et aucun `$` orphelin.
- [ ] **0 section dupliquée** (ex. `III. Nombres premiers` répété par erreur de scan).
- [ ] **Démonstrations aérées** (simple filet gauche, étapes découpées en puces ou courts paragraphes).
- [ ] **Équations longues coupées** proprement (`\begin{aligned} ... \end{aligned}`).
- [ ] **Figures nettes** (`graphe`, `circuit`, `svg` propre ou extrait original découpé via `:::figure`).
