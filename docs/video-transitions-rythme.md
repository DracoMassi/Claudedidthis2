# Séquentia — Rapport prescriptif transitions, rythme, tailles, durées, son

> **Destinataire : Claude Code / Gemini produisant des vidéos Séquentia en Remotion.**
> Ce document ne demande aucune réflexion. Applique les constantes, copie les snippets,
> suis les recettes R1–R4, respecte les interdits. Si un cas n'est pas couvert, prends
> la valeur par défaut marquée ★. Ne change jamais une constante sans instruction écrite.
>
> Sources mesurées (frame-diff 10 fps + analyse audio, script `analyse-quantitative.py`) :
> 6 vidéos d'inspiration — `92` liste « 19 ways » (43,9 s), `27` Windows glass (17,8 s),
> `a1` duel motion (64 s), `e1` 10 conseils UX (49,4 s), `3a` storytelling (115,5 s),
> `80` Aldi collage (88,1 s). Détail dans `inspirations-video.md`.

---

## 0. DA — valeurs fermées, aucune autre couleur

| Token | Hex | Usage unique |
|---|---|---|
| `ROUGE` | `#DD0033` | accent, bandeau d'erreur, jauge, mot clé, aplat de clôture |
| `ROUGE_TEXTE` | `#FF6B85` | accent texte sur obsidienne uniquement |
| `OBSIDIENNE` | `#07080A` | fond sombre ★ |
| `CARTE` | `#0D0F12` | carte sur obsidienne |
| `BORDURE` | `#1D2027` | bordure de carte |
| `ENCRE_SOMBRE` | `#F5F6F8` | texte sur obsidienne |
| `PAPIER` | `#FAF8F4` | fond clair, pilule sous-titre |
| `ENCRE` | `#171719` | texte sur papier |
| `GRIS_SIGNATURE` | `#8A8A86` | signature « massinissa » du logo (à confirmer, utiliser celle-ci) |

- **Police : Andaluz partout** (titres, sections, corps, formules, sous-titres, compteurs).
  Repli serif uniquement pour les glyphes absents d'Andaluz : τ Ω µ ≠ ≈ → ∞ ℝ ∀ ∈ ′.
- **Logo** : lockup « sequentia » + signature « massinissa » alignée à droite, jamais séparés,
  jamais centrés, signature jamais en rouge. Sur obsidienne : mot blanc, signature `#8A8A86`.
  Sur papier : mot `#171719` ou rouge selon recette, signature `#8A8A86`.
  Icône app : grand S serif blanc plein sur carré rouge arrondi.
- **Interdits DA** : bleu, roses pâles, quadrillé coloré, dégradés de marque, ombres portées
  colorées. Les couleurs de matière des fiches (maths/physique/philo) sont des codes de
  contenu, jamais des fonds de vidéo.

---

## 1. Constantes globales

### 1.1 Canvas et zones sûres TikTok

| Constante | Valeur |
|---|---|
| Canvas ★ | **1080 × 1920**, **30 fps**, H.264, fond obsidienne ou papier selon recette |
| Marge latérale contenu | **64 px** chaque côté → colonne utile **952 px** (x 64 → 1016) |
| Zone haute interdite | y **0 → 220** (barre TikTok : recherche, onglets) — fond seul, aucun texte |
| Zone basse interdite | y **1620 → 1920** (légende, nom de compte, musique) — fond seul, aucun texte |
| Zone droite interdite | x **940 → 1080**, y **900 → 1620** (boutons like/commentaire/partage) |
| Zone de contenu sûre | x **64 → 940**, y **220 → 1620** (876 × 1400 px) |
| Logo coin | haut gauche, x 64, y 240, largeur **272 px** (signature incluse) |
| Jauge / compteur | haut droite, x ≤ 940, y 240, aligné à droite |

### 1.2 Tailles de texte (px, canvas 1080×1920, Andaluz)

| Rôle | Taille ★ | Interligne | Max caractères | Remarque |
|---|---|---|---|---|
| Mot héros (R2, R4) | **300** | 1,0 | 10 | un mot, point final systématique |
| Hook chiffré (R1 frame 1) | **120** | 1,05 | 28 / ligne, 3 lignes max | nombre en rouge, 1,6× la taille du reste |
| Titre de beat | **84** | 1,1 | 22 / ligne, 2 lignes max | |
| Sous-titre pilule | **56** | 1,15 | 24 / ligne, 2 lignes max | pilule papier, rayon 999, padding 20×36 |
| Corps / formule | **52** | 1,25 | 30 / ligne | |
| Liste accumulée (ligne) | **40** | 1,3 (52 px) | 26 | numéro rouge, texte encre |
| Compteur / jauge (chiffre) | **64** | 1,0 | — | tabular, jamais < 64 |
| Bandeau d'erreur | **48** | 1,1 | 30 | fond rouge plein, texte blanc, capitales |
| Mention / pied | **36** | 1,2 | 40 | minimum absolu de la vidéo |

**Minimum absolu : aucun texte < 36 px.** Sous-titre jamais < 48 px.
Mot clé dans un sous-titre : couleur `ROUGE` (sur papier) ou `ROUGE_TEXTE` (sur obsidienne),
jamais gras seul, jamais souligné.

### 1.3 Durées (frames @30 fps)

| Constante | Frames ★ | Secondes | Source mesurée |
|---|---|---|---|
| Beat liste voix off (R1) | **48** | 1,6 | `92` : 19 items / 31 s |
| Beat démo produit (R2) | **75** | 2,5 | `27` : 5 beats / 17,8 s |
| Beat face caméra / expliqué | **135** | 4,5 | `e1` : 10 conseils / 45 s |
| Beat tableau narratif (R4) | **60–120** | 2–4 | `80` : plan médian 2,35 s |
| Plan cut agressif (rafale) | **21** | 0,7 | `27` : plan médian 0,70 s |
| Entrée spring élément | **12** | 0,4 | entrées `92`/`a1` |
| Entrée mot héros | **9** | 0,3 | `27`, `80` |
| Cut franc | **0** (1 frame) | 0 | `27`/`3a`/`80` |
| Silence audio entre items | **8** | 0,25 | `92` mesuré |
| Hook avant premier beat | **≤ 90** | ≤ 3,0 | toutes |
| Clôture / CTA | **60** | 2,0 | `92`, `27` |
| Retour boucle (dernière = première frame) | **30** | 1,0 | `27`, `92` |

**Règle dure : aucun intervalle > 150 frames (5 s) sans entrée d'élément, cut ou changement
de compteur.** C'est l'interdit n°1 (voir §6).

### 1.4 Springs et easings Remotion (copier tels quels)

```ts
// constants.ts — à créer dans sequentia-motion/src/
export const FPS = 30;
export const W = 1080, H = 1920;
export const ROUGE = '#DD0033', ROUGE_TEXTE = '#FF6B85';
export const OBSIDIENNE = '#07080A', CARTE = '#0D0F12', BORDURE = '#1D2027';
export const ENCRE_SOMBRE = '#F5F6F8', PAPIER = '#FAF8F4', ENCRE = '#171719';
export const GRIS_SIGNATURE = '#8A8A86';
export const FONT = 'Andaluz, "Noto Serif", serif';

// Springs par type d'entrée — ne pas modifier
export const SPRING = {
  pop:    { damping: 14, stiffness: 220, mass: 0.6 },  // ★ élément liste, carte, badge
  mot:    { damping: 18, stiffness: 300, mass: 0.8 },  // mot héros, titre de beat
  doux:   { damping: 26, stiffness: 120, mass: 1.0 },  // morph, jauge, compteur
  rebond: { damping: 9,  stiffness: 180, mass: 0.7 },  // gag, réaction, bandeau erreur
} as const;

// Easings
import { Easing } from 'remotion';
export const EASE = {
  sortie: Easing.bezier(0.16, 1, 0.3, 1),      // ★ toute entrée non-spring
  camera: Easing.bezier(0.45, 0, 0.2, 1),      // zoom/pan collage R4
  lineaire: Easing.linear,                      // jauge, barre de progression UNIQUEMENT
};
```

Durée d'une entrée spring : lancer à la frame du beat, considérer l'élément « posé » à
**+12 frames**. Ne jamais chaîner deux springs sur le même élément dans le même beat.

---

## 2. Catalogue de transitions T1–T10

Chaque transition : usage, durée, paramètres exacts, exemple source, snippet copiable.
Imports supposés : `useCurrentFrame, useVideoConfig, spring, interpolate, Sequence, AbsoluteFill`
depuis `remotion`, constantes depuis `./constants`.

### T1 — Cut franc sur le beat
- **Quand** : R2 (rafale démo), R4 (changement de tableau), tout changement de sujet.
  Familles mesurées : `27` plan médian 0,70 s, `3a` 1,50 s, `80` 2,35 s.
- **Durée** : 0 frame de transition. Le plan B remplace le plan A à la frame du beat.
- **Paramètres** : aucun fondu, aucun glissement. Le cut tombe sur un onset audio (mot, impact).
- **Exemple** : `27` cuts à 3,9 / 6,6 / 7,3 / 7,9 s puis rafale 9,6→11,9 s.

```tsx
// Plans en Sequence contiguës, zéro recouvrement
<Sequence from={0} durationInFrames={75}><BeatA /></Sequence>
<Sequence from={75} durationInFrames={75}><BeatB /></Sequence>
```

### T2 — Entrée spring scale + translate (★ entrée par défaut)
- **Quand** : tout nouvel élément dans un plan continu (R1, R3). C'est la transition des
  vidéos sans cut : `92` (5 cuts seulement), `a1` (0 cut), `e1` (1 cut).
- **Durée** : posé à +12 frames.
- **Paramètres** : scale 0,92 → 1, translateY 24 → 0, opacity 0 → 1 sur 6 frames, `SPRING.pop`.

```tsx
const frame = useCurrentFrame(); const { fps } = useVideoConfig();
const s = spring({ frame, fps, config: SPRING.pop });
const style = {
  opacity: interpolate(frame, [0, 6], [0, 1], { extrapolateRight: 'clamp' }),
  transform: `translateY(${interpolate(s, [0, 1], [24, 0])}px) scale(${interpolate(s, [0, 1], [0.92, 1])})`,
};
```

### T3 — Mot héros qui claque
- **Quand** : R2 chaque beat, R4 mot-décor, hook R1.
- **Durée** : posé à +9 frames, tenu le reste du beat, sortie par T1 (jamais de fondu).
- **Paramètres** : scale 1,25 → 1, `SPRING.mot`, Andaluz 300 px, point final inclus dans le texte.
- **Exemple** : `27` « Dock. Search. Control. Colors. » ; `80` « KIDNAPPED » frame 1.

```tsx
const s = spring({ frame, fps, config: SPRING.mot });
<div style={{ fontFamily: FONT, fontSize: 300, color: ENCRE_SOMBRE,
  transform: `scale(${interpolate(s, [0, 1], [1.25, 1])})` }}>{mot}</div>
```

### T4 — Morph continu (l'élément se transforme, pas de remplacement)
- **Quand** : R3 duel, démonstration qui évolue (courbe qui se trace, formule qui se simplifie).
- **Durée** : 24 frames (0,8 s) entre deux états, `SPRING.doux` ou `EASE.sortie`.
- **Paramètres** : interpoler position/taille/couleur du même élément ; jamais démonter/remonter.
- **Exemple** : `a1` typographie cinétique continue, 0 cut en 64 s, 31 % de frames figées.

```tsx
const t = interpolate(frame, [start, start + 24], [0, 1],
  { easing: EASE.sortie, extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
// appliquer t à x, y, scale, couleur de l'élément unique
```

### T5 — Zoom / pan caméra dans un tableau (collage)
- **Quand** : R4 uniquement. C'est ce qui donne la vitesse d'`80` : 45 % de frames en
  mouvement fort malgré un plan médian de 2,35 s.
- **Durée** : tout le beat (60–120 frames), mouvement continu, jamais d'arrêt net.
- **Paramètres** : scale 1 → 1,12 ★ (max 1,18), translate ≤ 60 px, `EASE.camera`.
  Le tableau est composé à 1242×2208 (115 %) pour ne jamais montrer de bord.

```tsx
const t = interpolate(frame, [0, beatFrames], [0, 1],
  { easing: EASE.camera, extrapolateRight: 'clamp' });
<AbsoluteFill style={{ transform:
  `scale(${interpolate(t, [0, 1], [1, 1.12])}) translateX(${interpolate(t, [0, 1], [0, -40])}px)` }}>
  {tableau}
</AbsoluteFill>
```

### T6 — Slide latéral (remplacement dans une carte)
- **Quand** : contenu d'une carte fixe qui change (démo R1/R3, fiche qui défile).
- **Durée** : 10 frames. Sortant : x 0 → −40, opacity 1 → 0 (6 frames).
  Entrant : x 40 → 0, opacity 0 → 1, `SPRING.pop`. Recouvrement total 10 frames, pas plus.
- **Exemple** : `e1` démos UI qui se remplacent dans la carte centrale, plan continu.

```tsx
// entrant, frame relative au beat
const s = spring({ frame, fps, config: SPRING.pop });
transform: `translateX(${interpolate(s, [0, 1], [40, 0])}px)`;
opacity: interpolate(frame, [0, 6], [0, 1], { extrapolateRight: 'clamp' });
```

### T7 — Compteur / jauge qui décrémente
- **Quand** : R1 jauge de note, tout compteur de progression. Le compteur est le moteur
  de rétention : il change à **chaque** beat, sans exception.
- **Durée** : animation 15 frames après l'entrée de l'item, `SPRING.doux`, interpolation linéaire de la valeur.
- **Paramètres** : jauge largeur 360 px, hauteur 20 px, rayon 10, piste `BORDURE`,
  remplissage `ROUGE` ; chiffre 64 px à gauche de la jauge. Valeur affichée = arrondi.
  Couleur : rouge dès le départ (pas de vert/orange : palette fermée).
- **Exemple** : `92` health 100 → 0 % ; transposé : note 20 → 0.

```tsx
const valeur = interpolate(frame, [beatStart + 4, beatStart + 19],
  [avant, apres], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
<div style={{ width: 360, height: 20, borderRadius: 10, background: BORDURE }}>
  <div style={{ width: 360 * valeur / 20, height: 20, borderRadius: 10, background: ROUGE }} />
</div>
<span style={{ fontSize: 64, fontFamily: FONT }}>{Math.round(valeur)}/20</span>
```

### T8 — Liste qui s'accumule
- **Quand** : R1. Une ligne par item, ajoutée au beat de l'item, jamais retirée.
- **Durée** : entrée T2 (12 frames). Lignes précédentes : opacity 0,45, aucune animation.
- **Paramètres** : coin haut gauche sous le logo, x 64, première ligne y 360,
  ligne 40 px / interligne 52 px, numéro rouge suivi du libellé ≤ 26 caractères.
  **Max 12 lignes visibles** : au-delà, décaler la liste de −52 px par nouvelle ligne
  (spring doux, 12 frames) pour garder la dernière ligne à y ≤ 980.
- **Exemple** : `92` et `e1`, même mécanisme, haut gauche.

```tsx
{items.slice(0, visibles).map((it, i) => (
  <Sequence key={i} from={i * BEAT} layout="none">
    <div style={{ position: 'absolute', left: 64, top: 360 + i * 52,
      fontSize: 40, fontFamily: FONT, opacity: i === courant ? 1 : 0.45 }}>
      <span style={{ color: ROUGE }}>{i + 1}.</span> {it}
    </div>
  </Sequence>
))}
```

### T9 — Bandeau d'erreur / verdict
- **Quand** : R1 faute montrée, R3 verdict, chute R4.
- **Durée** : entrée 8 frames `SPRING.rebond`, tenu ≥ 24 frames, sortie par T1 ou T6.
- **Paramètres** : pleine largeur utile (952 px), hauteur 88 px, fond `ROUGE` plein,
  texte blanc 48 px capitales centré, rayon 16. Un seul bandeau à la fois.
- **Exemple** : `92` bandeau rouge d'erreur à chaque item.

```tsx
const s = spring({ frame, fps, config: SPRING.rebond });
<div style={{ width: 952, height: 88, borderRadius: 16, background: ROUGE,
  color: '#FFFFFF', fontSize: 48, fontFamily: FONT, textTransform: 'uppercase',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  transform: `scale(${interpolate(s, [0, 1], [0.9, 1])})` }}>{texte}</div>
```

### T10 — Boucle retour frame 1
- **Quand** : R2 toujours ; R1 si le hook peut se réafficher tel quel.
- **Durée** : dernier beat 30 frames = copie exacte des 30 premières frames (même composition,
  même texte, même fond). Aucune transition entre la fin et la relecture.
- **Paramètres** : la frame finale doit être pixel-identique à la frame 0. Pas de logo de fin
  différent, pas de fondu au noir.
- **Exemple** : `27` retour au titre ; `92` retour à health 100 %.

```tsx
<Sequence from={total - 30} durationInFrames={30}><Hook /></Sequence>
```

---

## 3. Recettes complètes R1–R4

### R1 — Liste + jauge ★ format principal (héritier `92` + `e1`)
« N erreurs qui te coûtent des points » — 12 à 19 items, **40–50 s**, fond obsidienne.

| Temps | Frames | Écran | Son |
|---|---|---|---|
| 0,0–3,0 s | 0–90 | Hook chiffré 120 px, nombre rouge, logo coin, jauge 20/20 pleine | voix : promesse, aucun fond |
| par item i | 48 / item | T8 ligne ajoutée, carte centrale T6 (fiche/mockup), T9 bandeau sur la faute, T7 jauge −(20/N) | voix item, **silence 8 frames** avant l'item suivant |
| dernier item | 48 | jauge à 0, bandeau « 0/20 » | voix chute |
| clôture | 60 | aplat rouge plein, lockup blanc centré, 1 CTA 56 px | voix CTA ou silence |
| boucle (option) | 30 | T10 hook | — |

- Texte par item : libellé liste ≤ 26 car. ; sous-titre pilule ≤ 24 car./ligne, mot clé rouge ;
  bandeau ≤ 30 car. Voix : **≤ 7 mots par item** (1,6 s à débit normal).
- Zones : liste haut gauche (y 360→980), jauge haut droite (y 240), carte centre
  (x 64→1016, y 1020→1420), pilule sous-titre y 1460, logo y 240.
- Si l'item exige une explication : beat doublé 96 frames, jamais plus, et l'item suivant
  revient à 48. Deux beats doublés d'affilée interdits.

### R2 — Un mot, boucle (héritier `27`)
Teaser de chapitre — 5 beats, **15–20 s**, fond obsidienne, musique seule.

| Temps | Frames | Écran | Son |
|---|---|---|---|
| 0,0–2,5 s | 0–75 | Hook : « [Chapitre], mais simple. » T3, 120 px | impact + musique démarre |
| beats 1–4 | 75 chacun | T3 mot héros 300 px + démo en mouvement dessous (courbe tracée, fiche zoomée T5 léger 1→1,06) | impact sur chaque mot, musique continue |
| beat 5 | 75 | « Séquentia. » lockup centré | impact final |
| boucle | 30 | T10 = hook | musique bouclée sans couture |

- Mot ≤ 10 caractères, point final obligatoire. Ex. : « Définir. Dériver. Intégrer. Vérifier. »
- Rafale optionnelle entre beats 3 et 4 : 4 plans T1 de 21 frames (0,7 s) montrant la fiche.
- Aucune voix, aucun sous-titre. Si un mot exige un sous-titre, la recette est mauvaise : R1.

### R3 — Duel split-screen (héritier `a1`)
Méthode bourrin vs élégante — **45–60 s**, fond obsidienne, en-tête permanent.

| Temps | Frames | Écran | Son |
|---|---|---|---|
| 0,0–3,0 s | 0–90 | En-tête « Qui gagne ? » 84 px + noms des deux méthodes, les deux moitiés figées | voix question |
| moitié haute | ~750 (25 s) | méthode A joue (beats T4 de 60 frames), moitié basse figée opacity 0,35 + logo S | voix ou musique basse |
| bascule | 1 frame | T1 : haute se fige, basse s'active | pop |
| moitié basse | ~750 | méthode B joue, même nombre de beats que A ±1 | idem |
| verdict | 90 | T9 bandeau verdict + question commentaires 56 px | voix verdict différé jusqu'ici |

- Split horizontal : haute y 300→960, basse y 980→1640, séparateur rouge 4 px.
  Étiquette de camp 48 px dans chaque moitié, permanente.
- Le verdict n'apparaît **jamais** avant les 3 dernières secondes. Question en légende TikTok.
- Son : école B basse (voir §4) ou voix seule ; jamais les deux camps sonores en même temps.

### R4 — Tableaux collage narratif (héritier `80`)
Histoire d'un concept — **60–90 s**, 15–20 tableaux, fond papier ou obsidienne par tableau,
**1 par semaine maximum** (coût de production).

| Élément | Valeur |
|---|---|
| Beat tableau | 60–120 frames (2–4 s), plan médian cible 70 frames |
| Transition entre tableaux | T1 cut franc ★ ou T5 caméra qui traverse ; jamais de fondu |
| Caméra dans le tableau | T5 scale 1→1,12 continu sur tout le beat |
| Typographie | mot-décor T3 200–300 px intégré au tableau, jamais en sous-titre |
| Chiffres | énormes (≥ 240 px) quand le récit donne un nombre |
| Palette par tableau | un aplat dominant : papier, obsidienne ou rouge plein |
| Son | école B continue obligatoire (voix off + musique + effets), aucun trou > 15 frames |

- Structure : mot-choc frame 1 (« INTERDIT. », « IMPOSSIBLE. »), récit en tableaux,
  chute sur le nom du concept + lockup. Sous-titres pilule autorisés en plus, jamais à la
  place du mot-décor.

---

## 4. Règles son — deux écoles, choisir une par vidéo, ne jamais mélanger

### École A — Voix seule + silences ponctués ★ (R1, R3 voix)
Mesuré : `92` RMS 0,077, 28 % de silence ; `e1` RMS 0,192 compressé, 6 % de silence.

| Paramètre | Valeur |
|---|---|
| Tapis musical | **aucun** |
| RMS voix cible | **−18 dBFS** (0,13) ★ ; voix face caméra compressée −14 dBFS max |
| Pic max | −1 dBFS, jamais 0 |
| Silence entre items | **8 frames (0,25 s)** de vrai silence, avant chaque item |
| SFX | pop sur T8/T9 uniquement, niveau **−12 dB sous la voix**, durée ≤ 0,15 s |
| Whoosh | interdit en école A |
| Débit voix | ≤ 7 mots / beat R1 ; pause de 0,25 s = ponctuation, ne pas la combler |

### École B — Bande continue mixée film (R2 musique seule, R4, R3 musique)
Mesuré : `80` RMS 0,167 régulier, 5 % de silence ; `27` RMS 0,139 ; `a1` RMS 0,041 (trop bas, ne pas copier).

| Paramètre | Valeur |
|---|---|
| RMS global cible | **−16 dBFS** (0,16) ★, régulier ±2 dB par tranche de 5 s |
| Silence total | **≤ 5 %** de la durée ; aucun trou > 15 frames (0,5 s) |
| Musique sous voix (R4) | **−18 dB sous la voix**, ducking −4 dB pendant la parole |
| Impact sur mot héros / cut | niveau = voix (0 dB relatif), attaque sur la frame exacte du T1/T3 |
| Whoosh sur T5/T6 | −10 dB sous la voix, durée = durée de la transition (10–24 frames) |
| Pop compteur T7 | −14 dB sous la voix, à la frame de fin d'animation jauge |
| Boucle R2 | musique coupée au temps fort, dernière mesure = première |

### Placement des SFX (les deux écoles)
1. SFX **sur la frame d'arrivée** de l'élément (frame du beat pour T1/T3/T9, beat+12 pour T2/T8).
2. Jamais deux SFX dans le même beat sauf impact + pop compteur en R1 clôture.
3. Aucun SFX sans événement visuel simultané. Aucun événement majeur (bandeau, verdict,
   mot héros) sans SFX ou onset de voix simultané.
4. L'outro TikTok n'est pas notre mix : ne pas normaliser dessus, finir à −1 dBFS pic.

---

## 5. Checklist de production (dans l'ordre, tout doit être coché)

- [ ] Canvas 1080×1920, 30 fps, fond obsidienne ou papier, aucune autre couleur que §0
- [ ] Andaluz partout ; repli serif seulement pour τ Ω µ ≠ ≈ → ∞ ℝ ∀ ∈ ′
- [ ] Hook lisible à la frame 0 : nombre ou mot-choc, ≤ 3 s avant le premier beat
- [ ] Compteur visible (liste, jauge, duel, récit) qui change à chaque beat
- [ ] Aucun intervalle > 150 frames sans entrée, cut ou changement de compteur
- [ ] Beat régulier selon recette (48 / 75 / 135 / 60–120 frames), écarts justifiés par la recette
- [ ] Transitions uniquement T1–T10, paramètres copiés, springs non modifiés
- [ ] Texte : tailles §1.2, aucun texte < 36 px, sous-titre ≤ 24 car./ligne, mot clé rouge
- [ ] Zones sûres §1.1 respectées (rien en y<220, y>1620, ni colonne droite boutons)
- [ ] Logo signé, aligné à droite, jamais séparé/centré/rouge pour la signature
- [ ] Son : une seule école (§4), RMS cible, silences ou continuité mesurés après export
- [ ] Fin : boucle T10 pixel-identique ou clôture rouge 60 frames + 1 CTA. Jamais les deux
- [ ] Export H.264, pic audio −1 dBFS, vérifier la première et la dernière frame côte à côte

## 6. Interdits (violation = refaire, pas discuter)

1. **Fondu enchaîné, fondu au noir, dissolve** — toutes transitions sont T1–T10.
2. **Beat > 5 s (150 frames) sans événement** visuel ou compteur.
3. **Texte < 36 px**, sous-titre < 48 px, plus de 2 lignes de sous-titre.
4. **Introduction** : logo animé d'ouverture, « salut », contexte avant le hook.
5. **Deux CTA** ou CTA avant la clôture.
6. **Mélanger les écoles sonores** (tapis musical sous voix R1, silence long en R4).
7. **Couleurs hors §0** : bleu, rose pâle, quadrillé, dégradé de marque.
8. **Police autre qu'Andaluz** hors glyphes de repli listés.
9. **Verdict R3 avant les 3 dernières secondes.**
10. **Élément dans une zone interdite** §1.1, même « juste le logo ».
11. **Spring modifié** ou easing inventé : seuls §1.4 existent.
12. **Jauge/compteur qui ne change pas** pendant un beat R1.
13. **SFX sans événement visuel**, ou bandeau/mot héros sans onset audio.
14. **Fin molle** : dernière frame ni boucle ni clôture rouge.
