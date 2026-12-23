# Spécification de sécurité Firestore — Séquentia

## Invariants de données
1. Tout document vit sous `/users/{userId}/...` et appartient exclusivement au `userId` vérifié (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. Aucune lecture/écriture anonyme ni inter-utilisateurs n'est autorisée.
3. Les clés API (`geminiKey`) sont isolées dans `/users/{userId}/private/secrets` (jamais mélangées aux profils ni aux fiches).
4. Les champs `ownerId` et `createdAt` sont immuables après création.
5. `createdAt` (à la création) et `updatedAt` (création et mise à jour) doivent égaler `request.time`.
6. Tous les identifiants de chemin respectent `^[a-zA-Z0-9_\-]+$` (longueur ≤ 128).
7. Toutes les chaînes, maps et nombres sont strictement bornés (ex. `content.size() <= 850000`, `geminiKey.size() <= 256`).
8. Les mises à jour utilisent `affectedKeys().hasOnly(...)` et `isValid[Entity](incoming())`.

## Dirty Dozen Payloads (tous attendus en `PERMISSION_DENIED`)
1. Écriture sur `/users/otherUid/profile/main` avec `request.auth.uid == 'alice'`.
2. Lecture de `/users/otherUid/private/secrets` par un autre utilisateur connecté.
3. Création de `/users/alice/private/secrets` avec `ownerId: 'bob'`.
4. Injection d'un champ fantôme `isAdmin: true` sur `/users/alice/profile/main`.
5. Injection d'un champ fantôme `role: 'owner'` sur `/users/alice/items/item1`.
6. `geminiKey` de 500 caractères (dépassement `maxLength: 256`).
7. `content` de 1 000 000 caractères (dépassement `maxLength: 850000`).
8. `itemId` malveillant avec caractères interdits ou > 128 caractères.
9. Modification de `ownerId` lors d'un `update` sur `/users/alice/items/item1`.
10. Horodatage falsifié `updatedAt` différent de `request.time`.
11. Requête `list` sur `/users/bob/items` par `alice`.
12. Écriture avec un compte non vérifié (`email_verified: false`).
