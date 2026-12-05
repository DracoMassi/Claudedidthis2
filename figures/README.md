# Figures : graphes matplotlib, schémas électriques, SysML

Principe de tout le projet : **Gemini décrit, le code dessine**. Ici, Python dessine (matplotlib, schemdraw, Graphviz) et
l'appli affiche. Une fiche contient la *description* d'une figure ; le champ `rendu` en est le dessin SVG, mis en cache avec
l'empreinte de la description (`hash`). Si la description change, le dessin périmé n'est jamais affiché.

| Bloc | Dessiné par | Ce que décrit Gemini |
|---|---|---|
| `graphe` | matplotlib (`plots.py`) | axes, courbes `expr`, points, droites, zones (comme avant) |
| `circuit` | schemdraw + solveur de contraintes (`circuits.py`) | une **netlist** : nœuds, composants, direction `a → b` |
| `sysml` | Graphviz (`sysml.py`), matplotlib pour la séquence | nœuds et liens : bdd, ibd, exigences, cas d'utilisation, états, séquence |

Tous acceptent `largeur` (30 à 100, % de la largeur de page). Sans `largeur`, la figure garde sa taille naturelle.

## Pourquoi les schémas sont cohérents

Aucune coordonnée ne vient du modèle.
- **Circuits** : un solveur de contraintes déduit la position de chaque nœud des `dir` (droite, gauche, haut, bas). Il refuse
  avant le dessin : boucle qui ne se referme pas, nœud en l'air, composants superposés ou qui se croisent sans nœud, nœud posé
  sur un composant, masse dont un élément part vers le bas, deux parties dont la position relative est indéterminée (ajouter
  `placement`). Chaque refus nomme les éléments fautifs ; le message repart au modèle pour correction.
- **SysML** : Graphviz calcule la mise en page ; le code ne valide que les identifiants, les genres de nœuds et de liens.

## Où ça tourne

- **Génération « sur GitHub »** : la tâche appelle `python3 -m figures render` à chaque tour ; les erreurs de description
  repartent au modèle, la fiche finale porte les dessins. Le workflow installe Python, matplotlib, schemdraw et Graphviz.
- **Génération dans le navigateur** : pas de Python. Le prompt ne propose alors ni `circuit` ni `sysml` ; les graphes restent
  tracés par l'appli (`src/lib/graph/plot.ts`), puis redessinés par matplotlib au prochain rendu.
- **Sur ta machine** (fiches déjà écrites, retouches) :

```bash
pip install -r figures/requirements.txt      # + sudo apt install graphviz
python3 -m figures render ../Fiches/corpus/json/ma-fiche.json --write    # remplit « rendu » (refait seulement ce qui a changé)
python3 -m figures render ma-fiche.json --force --write                  # tout refaire
```

Sortie sans `--write` : `{"fiche": …, "problems": [{"path", "message"}], "rendus": N}`. Code de sortie 3 = environnement
(Graphviz absent), pas une erreur de description.

## Tests

```bash
npm run test:figures        # Python : expressions, circuits, SysML, cache, SVG
npm test                    # TypeScript, dont un test de bout en bout Python → TypeScript (mêmes empreintes)
```

Si le dessin change, incrémente `RENDER_VERSION` dans `figures/common.py` **et** dans `src/lib/figures/rendu.ts` (un test vérifie
qu'ils sont égaux) : tous les dessins en cache sont alors refaits.
