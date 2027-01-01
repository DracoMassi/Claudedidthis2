# Relais d'arrière-plan Séquentia (Supabase Edge Functions + Web Push)

Ce dossier permet de traiter des lots PDF Gemini **même quand Séquentia est fermé sur iOS ou Android**, avec notification **Web Push** à la fin, **sans carte bancaire** et **sans aucun `RELAY_TOKEN` à saisir** (authentification automatique par la session Firebase Auth).

## 1. Créer le projet gratuit Supabase
1. Va sur [supabase.com](https://supabase.com), crée un compte gratuit et un projet (sans carte bancaire).
2. Ouvre **SQL Editor** et exécute le contenu de `supabase/schema.sql` (crée la table privée `bg_jobs` avec RLS activé et colonne `owner_hash`).
3. Récupère le **Project Ref** dans **Project Settings → General** (l'identifiant court dans l'URL `https://<REF>.supabase.co`).

## 2. Tout faire dans Windows PowerShell 5.1 (une commande par ligne)

### a. Générer une nouvelle paire de clés Web Push (VAPID)
```powershell
npx web-push generate-vapid-keys
```
Garde la **clé publique** (pour `.env` : `VITE_VAPID_PUBLIC_KEY`) et la **clé privée** (secret Supabase uniquement).

### b. Se connecter et lier ton projet Supabase
```powershell
npx supabase login
npx supabase link --project-ref TON_PROJECT_REF
```

### c. Configurer les secrets Supabase (sans `RELAY_TOKEN` obligatoire)
Remplace uniquement les valeurs entre guillemets :
```powershell
npx supabase secrets set FIREBASE_PROJECT_ID="gen-lang-client-0745402665" ALLOWED_ORIGINS="https://ais-pre-vr6b2k26bgzdr42wfr2e4x-765298291427.europe-west1.run.app" VAPID_PUBLIC_KEY="TA_CLE_VAPID_PUBLIQUE" VAPID_PRIVATE_KEY="TA_CLE_VAPID_PRIVEE" VAPID_SUBJECT="mailto:ton-email@example.com"
```

Optionnel :
- `ALLOWED_EMAILS="toi@gmail.com,ami@gmail.com"` si tu veux restreindre le relais à une liste précise de comptes Google.
- `GEMINI_API_KEY="..."` *(inutile si chacun utilise sa propre clé Gemini : la clé est envoyée à la volée, utilisée uniquement en mémoire et **jamais enregistrée** en base).*
- `RELAY_TOKEN="..."` *(uniquement si tu veux appeler l'action `ping` depuis un cron externe toutes les semaines pour éviter la pause après 7 jours ; jamais utilisé pour les lots quand `FIREBASE_PROJECT_ID` est défini).*

### d. Déployer la fonction Edge
```powershell
npx supabase functions deploy background-cours --no-verify-jwt
```
> `--no-verify-jwt` est volontaire : Supabase ne vérifie pas nativement les jetons Firebase Auth, donc la fonction vérifie elle-même la signature cryptographique RS256 Google/Firebase et calcule `owner_hash` à partir du vrai `uid` vérifié.

## 3. Connecter le front (build Vite)
Dans tes variables d'environnement de build (`.env.local` ou Vercel/Cloudflare Pages) :
```env
VITE_SUPABASE_RELAY_URL=https://TON_PROJECT_REF.supabase.co/functions/v1/background-cours
VITE_VAPID_PUBLIC_KEY=TA_CLE_VAPID_PUBLIQUE
```
> **Aucun compte Supabase ni aucun `RELAY_TOKEN` n'est demandé à tes amis** : leur connexion Google/Firebase habituelle dans Séquentia suffit.
