# AfriLead — prospection assistée par IA (SaaS)

Application web en français pour préparer et piloter votre prospection commerciale.
AfriLead est un **SaaS multi-utilisateurs hébergé dans le cloud** : chaque compte ne voit que ses propres données.

- **Comptes** : inscription / connexion par e-mail et mot de passe via **Neon Auth** (Managed Better Auth), sessions sécurisées par cookies HttpOnly. Google OAuth peut être ajouté ensuite.
- **Base de données** : **Neon PostgreSQL 17** (serverless, HTTP). Toutes les tables métier portent un `user_id` et chaque requête est filtrée par l'utilisateur connecté.
- **IA** : **FreeModel** en fournisseur principal (`FREEMODEL_API_KEY`, modèle `deepseek-v4.1-flash-1017`) et **Arena** en secours automatique (`ARENA_API_KEY`, modèle `deepseek-v4p1-flash-1214`). Sans clé, l'application bascule en **mode démo** (gabarits locaux, badge « Mode démo »).
- **Aucune dépendance locale en production** : pas d'OpenCode, pas de SQLite, pas de fichiers sur disque. Les clés API restent **côté serveur** et ne sont jamais envoyées au navigateur.

## Fonctionnalités

- **Tableau de bord** (`/`) : pipeline par statut, derniers prospects, checklist de configuration, état de l'IA.
- **Profil entreprise** : source de vérité unique (activité, offre, arguments, zone, ton, signature, indicatif pays).
- **Instructions IA** : ton, longueur, langue, signature, consignes libres.
- **Prospects** : tableau complet, ajout manuel, **import CSV**, fiche détaillée, brouillons email + WhatsApp.
- **Rédaction assistée** : l'IA rédige email et message WhatsApp à partir du profil, des instructions et de la fiche prospect, **sans rien inventer**. Envoi toujours manuel (`mailto:` / `wa.me`).
- **Assistant IA — Nova** (`/assistant`) : chat avec historique par utilisateur, réponses fondées sur vos données, brouillons enregistrés automatiquement.
- **Recherche de prospects** (`/recherche`) : cadrage du brief, interrogation de **Google Maps, Web, Facebook et LinkedIn via Apify**, dédoublonnage, qualification, import manuel des candidats retenus.
- **Agent WhatsApp autonome** (`/whatsapp`, via **WaaConnect**) : sélection de prospects, premier message, conversation, relances encadrées, détection des leads chauds et alertes sur le WhatsApp du responsable. Prise de rendez-vous désactivée par défaut.
- **Appels d'offres** (`/appels-offres`) : recherche **BOAMP** (France), **Banque mondiale** et publications sociales, puis analyse du **PDF du dossier de consultation** avec checklist de préparation. Les champs absents sont affichés « Non trouvé ».

## Architecture

| Élément | Choix |
|---|---|
| Framework | Next.js 16 (App Router, React 19, TypeScript, Tailwind CSS 4) |
| Hébergement | Netlify (plugin Next.js) |
| Base de données | Neon PostgreSQL 17 (`DATABASE_URL`) via `@neondatabase/serverless` |
| Authentification | Neon Auth (`@neon/auth`), routes `/api/auth/*` + `proxy.ts` |
| IA | FreeModel (principal) + Arena (secours), API compatible OpenAI |
| Recherche | Apify (acteurs Google Maps / Web / Facebook / LinkedIn) |
| WhatsApp | WaaConnect (service cloud) |
| CI / code | GitHub `lnidas085-boop/afrilead` |

### Isolation des données

- Chaque requête API commence par `requireUserId()` : la session est vérifiée auprès de Neon Auth, et un 401 est renvoyé si elle est absente.
- Tous les accès aux tables passent par des fonctions de dépôt qui prennent `userId` en premier paramètre (`lib/repo.ts`, `lib/research/repo.ts`, `lib/whatsapp/repo.ts`).
- Les pages serveur (tableau de bord) utilisent le même mécanisme.
- Le worker WhatsApp parcourt les utilisateurs configurés (`listWhatsAppWorkerUserIds()`) et traite chaque compte séparément.
- Les pages `/auth/*` sont publiques ; tout le reste est protégé par `proxy.ts`.

## Variables d'environnement

Copiez `.env.example` en `.env.local` pour le développement local. En production, définissez ces variables dans **Netlify > Site settings > Environment variables** (jamais dans Git, jamais dans le code).

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Chaîne PostgreSQL Neon (poolée) |
| `DATABASE_URL_UNPOOLED` | Chaîne PostgreSQL Neon directe (migrations/scripts) |
| `NEON_AUTH_BASE_URL` | URL du service Neon Auth |
| `NEON_AUTH_COOKIE_SECRET` | Secret de signature des cookies de session |
| `FREEMODEL_API_KEY` | Clé API FreeModel (fournisseur IA principal) |
| `FREEMODEL_BASE_URL` | Défaut : `https://freemodel.in/v1` |
| `FREEMODEL_MODEL` | Défaut : `deepseek-v4.1-flash-1017` |
| `ARENA_API_KEY` | Clé API Arena (secours automatique) |
| `ARENA_BASE_URL` | Défaut : `https://api.arena.ai/v1` |
| `ARENA_MODEL` | Défaut : `deepseek-v4p1-flash-1214` |
| `AI_PROVIDER` | Vide = FreeModel puis Arena ; `arena` = inverse l'ordre ; `demo` = force le mode démo |
| `APIFY_TOKEN` | Jeton Apify pour la recherche de prospects |
| `FIRECRAWL_API_KEY` | Clé Firecrawl pour l'enrichissement web de la fiche prospect (résumé d'activités) |
| `J360_EMAIL` | E-mail du compte J360 utilisé côté serveur pour la recherche d'appels d'offres (Cameroun et Afrique) |
| `J360_PASSWORD` | Mot de passe du compte J360 (usage serveur uniquement, jamais exposé au navigateur) |
| `WACONNECT_API_KEY` | Clé WaaConnect pour l'agent WhatsApp |

Le modèle IA est configuré **côté serveur** : l'interface affiche le fournisseur et le modèle actifs (bouton « Modèle ») mais ne permet pas d'en choisir d'autres. Pour changer de modèle, modifiez `FREEMODEL_MODEL` / `ARENA_MODEL` puis redéployez.

## Développement local

Prérequis : Node.js 22+ et npm.

```powershell
npm install
Copy-Item .env.example .env.local   # puis renseignez les variables Neon / IA
npm run dev
```

Ouvrez <http://localhost:3000>. Sans clés IA, tout fonctionne en mode démo. Sans `NEON_AUTH_*`, l'inscription/connexion ne fonctionne pas.

### Vérification rapide

```powershell
npx tsc --noEmit   # typage
npm run build      # build production
node scripts/test-api.mjs   # test de bout en bout (serveur dev sur http://localhost:3100)
```

Le script de test crée un compte jetable, vérifie l'isolation des données (0 prospect pour un nouveau compte), le CRUD profil/instructions/prospects/brouillons, le chat, la recherche, le statut IA, puis supprime ses données via l'API.

## Déploiement

1. Le dépôt GitHub cible est `lnidas085-boop/afrilead` (branche `main`).
2. Sur Netlify, créez un site relié au dépôt (plugin Next.js) ou déployez avec la CLI.
3. Renseignez les variables d'environnement ci-dessus dans Netlify (au minimum `DATABASE_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`, `FREEMODEL_API_KEY`, `ARENA_API_KEY`).
4. Ajoutez le domaine du site (`https://afrilead.netlify.app`) dans Neon Auth :
   ```powershell
   npx -y neon@latest neon-auth domain add https://afrilead.netlify.app
   ```
5. Redéployez après modification des variables.

### Données & administration

- Le schéma PostgreSQL multi-utilisateurs est déjà appliqué sur le projet Neon `afrilead-production`.
- Le compte admin `lnidas085@gmail.com` possède le rôle `admin` (`neon_auth.user` et `app_users`). Ses données historiques ont été migrées depuis l'ancienne base SQLite.
- Chaque nouvel inscrit démarre avec un espace vide : profil, instructions et réglages WhatsApp par défaut sont créés à la demande.

### Google OAuth (plus tard)

Quand les identifiants Google seront disponibles :
1. Créez un client OAuth dans Google Cloud Console avec l'URL de rappel `<NEON_AUTH_BASE_URL>/callback/google`.
2. Ajoutez `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` dans Neon Auth / Netlify.
3. Ajoutez le bouton « Continuer avec Google » sur `/auth/sign-in` et `/auth/sign-up`.

## Sécurité

- Routes `/api/*` (hors `/api/auth/*`) protégées par session ; 401 si non connecté.
- Aucune clé API n'est exposée dans les réponses : `/api/ai-status` ne renvoie que le fournisseur et le nom du modèle ; `/api/research/status` et `/api/whatsapp/status` n'indiquent que la présence des services.
- Les secrets vivent uniquement dans `.env.local` (ignoré par Git) et dans Netlify.
- L'agent WhatsApp n'envoie jamais de réponse de secours rédigée par des règles locales si l'IA est indisponible : la conversation passe en « intervention humaine requise ».

## Structure utile

```
app/                      pages et routes API
  api/auth/[...path]/     handler Neon Auth
  api/prospects|chat|research|whatsapp|tenders|profile|instructions|ai|ai-status
  auth/sign-in|sign-up/   pages de connexion / inscription
components/               interface (Nav, chat, prospects, whatsapp, tenders…)
lib/
  ai.ts                   FreeModel + Arena (fallback) et mode démo
  auth/                   serveur Neon Auth, client, utilisateur courant
  db.ts                   client Neon + helpers
  repo.ts                 dépôts PostgreSQL (profil, prospects, brouillons, chat…)
  research/               agent de recherche Apify + dépôts + service
  whatsapp/               agent, service, worker, dépôts, client WaaConnect
  tenders/                appels d'offres BOAMP / Banque mondiale / social + PDF
proxy.ts                  protection des pages et API
instrumentation.ts        démarrage du worker WhatsApp
scripts/                  migration SQLite → Neon, sonde de connexion, test API
```
