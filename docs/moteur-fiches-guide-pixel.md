# Moteur de fiches Séquentia — guide au pixel près

> Référence de reconstruction du moteur de génération de fiches (`src/lib/render/`).
> Source : mesures par script (projections, bandes de lignes, composantes connexes,
> échantillonnage couleur médian) sur les 73 fiches originales 2025-2026
> (15 maths, 29 physique, 29 philo), normalisées sur une largeur de **1640 px**
> (format dominant 1640×2320, ratio A4 à ~200 dpi ; exports ×0,5 à ×2 du même gabarit).
> Décisions de l'auteur (31/12/2026) : **Andaluz partout** (tout le texte, voir §1 Typographie), maths en **aplat**, **zéro pied de page**,
> reproduction **au pixel exact** (proportions relatives), grille adaptable au 9:16
> à proportions égales, une fiche entière par slide/page.

## 1. La grille mesurée (constantes, quasi sans dispersion)

Toutes les cotes sont en px pour une page de **1640 px de large**. Pour une autre
largeur `W`, multiplier par `W/1640` (ex. 1080 → ×0,6585 ; 1240 → ×0,756).

### Page et marges
- Fond : **blanc pur `#FFFFFF`**.
- Premier pixel d'encre : **x = 46, y = 54**. Bord droit du contenu : **x = 1578**
  (marge droite 62).
- Deux axes gauches : **46** pour le logo, **≈60–76** pour le texte
  (maths 58–64, physique 61–70, philo 76).
- **Aucun pied de page** : ni pagination, ni mention en bas. Le contenu remplit la
  page du haut (y≈340) jusqu'en bas, sans centrage vertical ; marge basse variable.
- **Aucun encadré, aucun filet de bloc, aucune carte** : fond blanc nu, blocs
  séparés par le blanc. Les seuls traits longs sont les axes de graphes/schémas.

### En-tête
- **Logo : boîte 272×78 px, coin haut-gauche exactement (46, 54).** Le mot
  « sequentia » et la signature « massinissa » forment un seul bloc ; la signature
  est sous la partie droite du mot, **dans la même couleur que le mot** (jamais grise,
  jamais séparée). C'est une image/vectoriel, pas du texte composé.
- Couleur du logo par matière :
  - maths : **`#CB8593`**
  - physique : **`#1C5EC0`** (bleu soutenu, pas un bleu pâle)
  - philo : **`#3C6C5A`** (majoritaire) ou `#599F85` (seconde population)
- **Matière/niveau en haut à droite, alignés à droite sur x = 1578** : première
  ligne à **y = 93**, bande 50 px (matière, gras), seconde ligne « Terminale »
  bande 25 px (léger). Rapport de tailles ≈ 2:1. Deux lignes, pas « Matière · Niveau ».

### Titre
- Centré horizontalement (centre ≈ 817–818, page 820), **une seule ligne**,
  police **Andaluz**, base ≈ **y = 290**, hauteur de bande médiane 84 px
  (maths 99, physique 96, philo 66 en capitales sans descendantes).
- Couleur par matière :
  - **maths : aplat `#AF233E`** (décision de l'auteur ; un dégradé
    `#D50131 → #84011F` existe sur 10/15 fiches anciennes, ne pas le reproduire)
  - **physique : dégradé horizontal `#0E63CC` (gauche) → `#203B8F` (droite)**
  - **philo : dégradé vertical `#4F8E76` (haut) → `#62B093` (bas)**, titre en capitales

### Sections
- 5–6 sections par fiche (maths/physique). Hauteur de bande des titres de section :
  **64 px et 79–80 px** (deux niveaux, ou avec/sans accents-descendantes),
  alignement gauche x ≈ 59–70, police **Andaluz** (règle ci-dessous).
- Couleur des sections = couleur titre de la matière (même dégradé en physique ;
  aplat en maths). En philo, les titres de notion sont en **capitales noires** et la
  couleur verte porte les citations/explications.

### Corps de texte
- Corps ≈ **40 px** à 1640 de large : hauteur d'x 22 px, capitales 29–30 px.
  Seconde population 17–18 px (formules/annotations, maths).
- Bande de ligne 39–40 px, écart entre lignes 12–19 px → **pas de ligne ≈ 51–59 px**
  (interligne ≈ 1,3–1,45).
- Andaluz n'a qu'une graisse : la hiérarchie se fait par **taille et couleur** uniquement.
- Densité : 14–18 lignes de corps + 5–6 sections par page.
- Formules et variables en Andaluz, italique synthétique si besoin.

### Typographie — règle « Andaluz partout » (décision de l'auteur, 31/12/2026)

**Tout le texte des fiches est en Andaluz** : titre, sections, corps, formules,
en-tête matière/niveau, annotations des schémas et graphes. Il n'y a plus de
typographie par rôle (ni Melbourne pour les sections, ni Inter pour le corps) :
cette répartition, héritée des fiches 2025 et du code actuel, est **remplacée**.
Andaluz n'existe qu'en une graisse : hiérarchie par taille et couleur, aux cotes
de la grille. Seule exception : les glyphes absents d'Andaluz (τ, Ω, µ, ≠, ≈, →,
∞ , ℝ, ∀, ∈, ′) rendus en serif de repli discret (ex. Noto Serif via
`unicode-range`), uniquement pour ces glyphes.

### Règles à ne jamais violer
1. Zéro pied de page, zéro pagination.
2. Logo image 272×78 à (46, 54), signature incluse, même couleur que le mot.
3. Maths en aplat `#AF233E` (titre et sections).
4. Aucun encadré, aucune carte, aucun filet décoratif.
5. Titre Andaluz centré, une ligne, base y≈290.
8. **Andaluz partout** : aucun texte en Melbourne, Inter ou autre sans-serif.
6. Page dense : le contenu commence sous le titre et remplit jusqu'en bas,
   jamais centré verticalement avec de grands vides.
7. Couleurs uniquement celles mesurées ci-dessus ; aucun hexadécimal inventé.

## 2. Transposition 9:16 (1080×1920), proportions égales

Facteur 1080/1640 = 0,6585 appliqué à toutes les cotes horizontales et aux tailles :

| Élément | Fiche 1640 | Slide 1080 |
|---|---|---|
| Encre min (x, y) | 46, 54 | 30, 36 |
| Bord droit | 1578 | 1039 |
| Logo | 272×78 à (46, 54) | 179×51 à (30, 36) |
| Axe texte | ~62 | ~41 |
| Matière y / bandes | 93 / 50+25 | 61 / 33+16 |
| Titre base / bande | 290 / ~90 | 191 / ~59 |
| Section bande | 64–80 | 42–53 |
| Corps / pas de ligne | 40 / 55 | 26 / 36 |

La hauteur 9:16 offre ~390 px de plus que la fiche mise à l'échelle (2320×0,6585 ≈ 1528) :
l'excédent se répartit en respiration entre sections, jamais en grossissant les tailles.
Une fiche entière tient sur une slide ; la philo très dense demande un corps
légèrement réduit (~24 px) ou un découpage minimal.

## 3. Écarts connus du code actuel (`src/lib/render/`)

Le code est calqué sur les fiches en principe (palettes par matière, en-tête logo +
matière, titre centré), mais sa typographie par rôle (Andaluz titre / Melbourne
section / Inter corps) est **à remplacer par Andaluz partout**, et ses
constantes par défaut sont des approximations postérieures :

| Paramètre | Code app (page 1240 px) | Code ramené à 1640 (×1,323) | Mesuré (1640) |
|---|---|---|---|
| Format fiche | 1240×1754 | — | 1640×2320 |
| Marges X / Y | 72 / 64 | 95 / 85 | encre à 46 / 54, texte ~60–76 |
| Logo | texte italique 44 px, sans signature | 58 px | image 272×78 avec signature |
| Matière | 26 px, une ligne | 34 px | 2 lignes, bandes 50 / 25 px |
| Titre | 76 px | 101 px | bande 84–99 px |
| Section | 54 px | 71 px | bande 64–80 px |
| Corps | 30 px, poids 600, interligne 1,4 | 40 px | ≈40 px, trait 5–6 px (plus gras) |
| Palette maths | titre `#DD0033`, sous `#B10029`, logo `#CB8593` | — | logo `#CB8593` ✓, titre/sections aplat `#AF233E` |
| Palette physique | titre `#0A66C2`, sous `#084A8F`, logo `#7FA8D1` | — | logo `#1C5EC0`, dégradé `#0E63CC → #203B8F` |
| Palette philo | titre `#1F8A4C`, sous `#16663A`, logo `#7DB896` | — | logo `#3C6C5A`/`#599F85`, dégradé vertical `#4F8E76 → #62B093` |
| Dégradé | optionnel, presets 135° | — | physique horizontal, philo vertical, maths aucun (aplat) |
| Pied | « Séquentia » + pagination | — | **aucun pied** |

Priorités de correction pour Gemini : (1) **Andaluz partout**, (2) logo image signé
aux cotes exactes, (3) suppression du pied, (4) hexadécimaux mesurés,
(5) marges et axes, (6) matière en deux lignes.

## 4. Exceptions relevées dans le corpus (à ne pas reproduire)

- Deux fiches physique au logo quasi blanc `#F1F1F1` (export différent).
- Fond `#FBFBFB` sur 15 fiches (artefact d'export) contre `#FFFFFF` ailleurs.
- 14 fiches sans grand titre : pages de suite, elles gardent l'en-tête.
- Résolutions multiples (×0,5 à ×2) du même gabarit.
