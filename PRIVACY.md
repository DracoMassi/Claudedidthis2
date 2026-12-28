# Confidentialité et données — Séquentia

Dernière mise à jour : 2026-12-28.

Ce document décrit de façon factuelle où sont stockées les données dans Séquentia et comment les supprimer. Il ne remplace pas des mentions légales complètes si l’application est ouverte au grand public sous une entité juridique.

## 1. Données stockées localement sur l’appareil

Par défaut, Séquentia fonctionne en mode **local d’abord** :

- **IndexedDB** : fiches, cours Markdown, brouillons, paquets de flashcards Anki, file d’import OCR, cache de lots, manuels/programmes et polices importées.
- **`localStorage`** : préférences d’interface (thème clair/sombre, filière active, réglages d’export PDF, clé API Gemini saisie dans *Réglages* et URL RSS Cahier de Prépa personnelle éventuelle).

La clé API Gemini et l’URL RSS personnelle ne sont **jamais** incluses dans les sauvegardes Google Drive ni envoyées à un serveur tiers autre que le service explicitement appelé par l’utilisateur.

## 2. Services externes optionnels

- **API Gemini (Google)** : utilisée uniquement lorsque tu lances une génération, un scan OCR, une réparation ou une génération de schéma avec ta propre clé API. Les pages ou textes transmis sont envoyés directement depuis ton navigateur vers `generativelanguage.googleapis.com`.
- **Firebase Auth & Firestore (Google)** : activés uniquement si tu te connectes avec ton compte Google. Les documents, brouillons, abréviations et marqueurs de suppression (`tombstones`) sont isolés par utilisateur sous `/users/{userId}/`.
- **Google Drive** : utilisé uniquement sur action explicite de ta part (import de fichier, sauvegarde/restauration JSON, chargement de polices depuis `Séquentia/fonts`).

## 3. Aucun traqueur publicitaire

Séquentia n’embarque ni régie publicitaire, ni pixel de suivi, ni outil d’analyse comportementale tiers.

## 4. Suppression et maîtrise des données

- **Purge sélective locale** : dans *Réglages › Avancé › Diagnostic & purge du cache local*, tu peux vider séparément le cache OCR, les manuels/BO et les polices distantes Drive.
- **Suppression complète locale** : supprime les données du site dans les réglages de ton navigateur (IndexedDB et `localStorage`).
- **Suppression cloud** : la suppression d’une fiche ou d’un cours connecté propage la suppression (`tombstone`) vers Firestore. Pour effacer intégralement le compte et l’espace `/users/{userId}/`, contacter l’administrateur du projet Firebase ou supprimer le compte depuis les paramètres Firebase/Google.
