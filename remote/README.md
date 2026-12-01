# Génération en arrière-plan sur GitHub

L'appli envoie la demande (et les PDF de cours) **une seule fois** dans un commit de la branche `jobs` du dépôt Fiches.
Un workflow GitHub Actions fait le travail avec la clé Gemini en secret ; l'appli peut être fermée. À la réouverture, elle relit
l'avancement et importe le résultat (brouillon de fiche, ou cours à relire).

## Mise en place (une fois)

1. Dépôt **Fiches** (privé) → Settings → Secrets and variables → Actions → **New repository secret** : `GEMINI_API_KEY`.
2. Copier `remote/sequentia-job.yml` dans `Fiches/.github/workflows/`.
3. Le jeton GitHub de l'appli reste « Contents : Read and write » sur le dépôt Fiches (rien de plus).
4. Dans l'appli : Générer → « Où générer » → « Sur GitHub (arrière-plan) », ou Cours → « Transcrire des PDF sur GitHub ».

## Fonctionnement

- Envoi : un commit atomique sur `jobs` (`jobs/<id>/job.json`, `jobs/<id>/cours/*.pdf`). Hors connexion, la tâche reste dans la boîte d'envoi de l'appareil et part au retour du réseau.
- GitHub : `remote/run-job.ts` écrit `status.json` à chaque étape, puis `result.json` (et `result.md` pour un cours).
- Retour : l'appli lit `status.json` toutes les 15 s tant qu'elle est ouverte, et à chaque ouverture. Annuler = écrire `jobs/<id>/cancel`.
- Essai local : `GEMINI_API_KEY=… npm run job -- --content <dépôt Fiches> --jobs <checkout de la branche jobs>`.

## Sécurité et limites

- Dépôt **privé** obligatoire : les PDF de cours peuvent être protégés par le droit d'auteur.
- `job.json` ne contient jamais de clé ; le script le traite comme une donnée (aucun shell n'y touche).
- Le contrôle de débordement des pages exige un navigateur : il se refait à l'ouverture du brouillon dans Relire.
- Les minutes GitHub Actions du forfait sont consommées (une tâche dure environ 2 à 6 minutes).
- Les PDF s'accumulent dans l'historique de la branche `jobs` : la supprimer de temps en temps (elle est recréée à l'envoi suivant).
