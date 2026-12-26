# AfriLead — prospection assistée par IA (SaaS)

Application web en français pour préparer et piloter votre prospection commerciale.
AfriLead est un **SaaS multi-utilisateurs hébergé dans le cloud** : chaque compte ne voit que ses propres données.

- **Comptes** : inscription / connexion par e-mail et mot de passe via **Neon Auth** (Managed Better Auth), sessions sécurisées par cookies HttpOnly. Google OAuth peut être ajouté ensuite.
- **Base de données** : **Neon PostgreSQL 17** (serverless, HTTP). Toutes les tables métier portent un `user_id` et chaque requête est filtrée par l'utilisateur connecté.
- **IA** : **FreeModel** en fournisseur principal (`FREEMODEL_API_KEY`, modèle `deepseek-v4.1-flash-1017`) et **Arena** en secours automatique (`ARENA_API_KEY`, modèle `deepseek-v4p1-flash-1214`). Sans clé, l'application bascule en **mode démo** (gabarits locaux, badge « Mode démo »).
- **Abonnement & paiements** : offres payantes avec quotas et crédits IA, essai Découverte de 7 jours, paiement **Mobile Money au Cameroun** (MTN MoMo / Orange Money) via **SasPay**.
- **Aucune dépendance locale en production** : pas d'OpenCode, pas de SQLite, pas de fichiers sur disque. Les clés API restent **côté serveur** et ne sont jamais envoyées au navigateur.

## Fonctionnalités

- **Tableau de bord** (`/`) : pipeline par statut, derniers prospects, checklist de configuration, état de l'IA.
- **Profil entreprise** : source de vérité unique (activité, offre, arguments, zone, ton, signature, indicatif pays).
- **Instructions IA** : ton, longueur, langue, signature, consignes libres.
- **Prospects** : tableau complet, ajout manuel, **import CSV**, fiche détaillée, brouillons email + WhatsApp.
- **Rédaction assistée** : l'IA rédige email et message WhatsApp à partir du profil, des instructions et de la fiche prospect, **sans rien inventer**. Envoi toujours manuel (`mailto:` / `wa.me`).
- **Assistant IA — Nova** (`/assistant`) : chat avec historique par utilisateur, réponses fondées sur vos données, brouillons enregistrés automatiquement.
- **Recherche de prospects** (`/recherche`) : cadrage du brief, interrogation de **Google Maps, Web, Facebook et LinkedIn via Apify**, dédoublonnage, qualification, import manuel des candidats retenus.
- **Agent WhatsApp autonome** (`/whatsapp`, via **Evolution API** pour les comptes Pro/Business, **WaaConnect** en accès administrateur illimité) : sélection de prospects, premier message, conversation, relances encadrées uniquement après une réponse du prospect, détection des leads chauds et alertes sur le WhatsApp du responsable. Plafond plateforme de 20 nouveaux prospects par jour (y compris administrateurs) et espacement de 2 à 4 minutes entre messages proactifs pour protéger le numéro WhatsApp. Connexion par QR code ou code de pairing, une instance Evolution par utilisateur. Prise de rendez-vous désactivée par défaut.
- **Appels d'offres** (`/appels-offres`) : recherche **BOAMP** (France), **Banque mondiale** et publications sociales, puis analyse du **PDF du dossier de consultation** avec checklist de préparation. Les champs absents sont affichés « Non trouvé ».
- **Abonnement & crédits** (`/abonnement`) : suivi de l'offre et des quotas, choix mensuel/annuel, paiement Mobile Money SasPay, vérification du paiement avant activation, relance en cas d'échec. L'agent WhatsApp IA est réservé aux offres Pro et Business.

## Abonnements, quotas et paiement Mobile Money

Chaque compte démarre avec un **Essai Découverte de 7 jours** (une seule fois). Les paiements sont disponibles uniquement au **Cameroun** (XAF, réseaux `mtn_cm` et `orange_cm`). Il n'y a **aucun prélèvement automatique** : chaque paiement vérifié `SUCCESS` ouvre une nouvelle période. L'offre annuelle correspond à 10 mois payés pour 12, mais les quotas restent consommés par cycle de 30 jours.

| Offre | Mensuel / 30 j | Annuel (12 mois) | Prospects | Brouillons | Enrichissements web | Recherches Apify | Recherches J360 (pages max) | Crédits IA / 30 j | WhatsApp IA |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Essai Découverte (7 j) | Gratuit | — | 30 | 15 | 20 | 3 | 10 (2) | 20 | Non |
| Solo | 9 900 FCFA | 99 000 FCFA | 500 | 150 | 30 | 10 | 100 (5) | 250 | Non |
| Pro | 24 900 FCFA | 249 000 FCFA | 2 500 | 600 | 150 | 50 | 300 (10) | 1 000 | Oui |
| Business | 59 900 FCFA | 599 000 FCFA | 10 000 | 2 000 | 500 | 200 | 1 000 (20) | 3 000 | Oui |

Consommation des **crédits IA** : 1 brouillon = 1 crédit, 1 message Nova = 1 crédit, 1 enrichissement web = 2 crédits (1 enrichissement), qualification IA d'une recherche Apify = 1 crédit par candidat. Une recherche J360 compte 1 unité (page 1) et les pages suivantes sont plafonnées par l'offre sans recompter. Les frais SasPay sont à la charge d'AfriLead (`fee_charge_mode: "DEDUCTED"`) : le client paie exactement le prix affiché.

## Architecture

| Élément | Choix |
|---|---|
| Framework | Next.js 16 (App Router, React 19, TypeScript, Tailwind CSS 4) |
| Hébergement | Netlify (plugin Next.js) |
| Base de données | Neon PostgreSQL 17 (`DATABASE_URL`) via `@neondatabase/serverless` |
| Authentification | Neon Auth (`@neon/auth`), routes `/api/auth/*` + `proxy.ts` |
| IA | FreeModel (principal) + Arena (secours), API compatible OpenAI |
| Recherche | Apify (acteurs Google Maps / Web / Facebook / LinkedIn) |
| WhatsApp | Evolution API v2 (webhook + tâches planifiées, un compte = une instance) ; WaaConnect en accès administrateur |
| Paiements | SasPay Mobile Money (Cameroun : MTN MoMo / Orange Money) |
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
| `FIRECRAWL_API_KEY` | Clé Firecrawl pour l'enrichissement web de la fiche prospect (résumé d'activités). Mode économe : recherche seule avec highlights (2 crédits pour 8 résultats, sans scrape complet) |
| `J360_EMAIL` | E-mail du compte J360 utilisé côté serveur pour la recherche d'appels d'offres (Cameroun et Afrique) |
| `J360_PASSWORD` | Mot de passe du compte J360 (usage serveur uniquement, jamais exposé au navigateur) |
| `EVOLUTION_API_URL` | URL de base de l'instance Evolution API auto-hébergée (ex. `https://evolution-api-production-31ebd456.up.railway.app`) |
| `EVOLUTION_API_KEY` | Clé globale `apikey` d'Evolution API (usage serveur uniquement) |
| `EVOLUTION_WEBHOOK_SECRET` | Secret long et aléatoire protégeant le webhook public `POST /api/whatsapp/evolution/webhook?secret=...` |
| `WHATSAPP_CRON_SECRET` | Secret du cron de traitement WhatsApp (`POST /api/whatsapp/worker/cron`, en-tête `x-cron-secret` ou `?secret=`) |
| `WHATSAPP_ADMIN_EMAILS` | E-mails administrateurs séparés par des virgules (défaut : `paolanguiamba12@gmail.com`) : accès WaaConnect + Evolution, sans abonnement ni plafonds |
| `UNLIMITED_ACCOUNT_EMAILS` | E-mails sans aucun plafond ni décompte (défaut : `paolanguiamba12@gmail.com` uniquement) : abonnement, quotas, crédits IA, prospects, recherches, WhatsApp |
| `WACONNECT_API_KEY` | Clé WaaConnect pour l'agent WhatsApp (accès administrateur uniquement) |
| `SASPAY_API_KEY` | Clé API SasPay côté serveur : `sk_test_...` (sandbox) en développement, `sk_live_...` en production |
| `SASPAY_WEBHOOK_SECRET` | Secret de signature du webhook SasPay (affiché une seule fois à la création dans le tableau de bord) |
| `APP_URL` | URL publique de l'application, sans `/` final (défaut : `https://afrilead.netlify.app`) ; utilisée pour `return_url` du checkout |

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
node scripts/test-billing.mjs   # abonnements, quotas, SasPay sandbox, webhook signé
```

Le script `test-api.mjs` crée un compte jetable, vérifie l'isolation des données (0 prospect pour un nouveau compte), le CRUD profil/instructions/prospects/brouillons, le chat, la recherche, le statut IA, puis supprime ses données via l'API.

Le script `test-billing.mjs` vérifie l'essai de 7 jours, le blocage WhatsApp (essai, Solo, sélection de fournisseur refusée aux non-admins), l'exposition d'Evolution API comme fournisseur unique des comptes Pro, la protection du webhook Evolution et du cron WhatsApp, les quotas et réponses `402` (prospects, brouillons, enrichissements, chat, Apify, J360), le checkout hébergé SasPay (session `checkout_url`, montants décimaux, téléphone `+237`, `fee_charge_mode: "DEDUCTED"`), l'activation idempotente après `GET /payments/{id}/verify/`, la signature/tolérance d'horodatage du webhook et les cas d'annulation/attente. Il refuse de créer un paiement réel et supprime son compte de test à la fin.

## Déploiement

1. Le dépôt GitHub cible est `lnidas085-boop/afrilead` (branche `main`).
2. Sur Netlify, créez un site relié au dépôt (plugin Next.js) ou déployez avec la CLI.
3. Renseignez les variables d'environnement ci-dessus dans Netlify (au minimum `DATABASE_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`, `FREEMODEL_API_KEY`, `ARENA_API_KEY`).
4. Ajoutez le domaine du site (`https://afrilead.netlify.app`) dans Neon Auth :
   ```powershell
   npx -y neon@latest neon-auth domain add https://afrilead.netlify.app
   ```
5. Redéployez après modification des variables.

### SasPay (production)

1. Dans le tableau de bord SasPay, activez l'option **« Autoriser le choix du mode de frais par l'API »** (`ALLOW_CLIENT_OVERRIDE`, Paramètres → Frais) ou définissez le mode de frais par défaut sur `DEDUCTED`, sinon SasPay ignore `fee_charge_mode: "DEDUCTED"` et ajoute les frais au montant débité au client.
2. Créez un webhook pointant vers `https://afrilead.netlify.app/api/billing/webhook`, abonnez-le aux événements `transaction.success`, `transaction.failed`, `transaction.cancelled` et `webhook.test`.
3. Copiez le `signing_secret` affiché à la création (il n'est plus jamais réaffiché) dans la variable Netlify `SASPAY_WEBHOOK_SECRET`.
4. Ajoutez `SASPAY_API_KEY` avec la clé **live** `sk_live_...` et `APP_URL=https://afrilead.netlify.app` dans Netlify, puis redéployez. Ne mettez jamais une clé `sk_test_...` en production.

### Evolution API (production)

1. Définissez dans Netlify `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_WEBHOOK_SECRET`, `WHATSAPP_CRON_SECRET`, `WHATSAPP_ADMIN_EMAILS` et `APP_URL=https://afrilead.netlify.app`, puis redéployez. Les secrets restent côté serveur.
2. Le webhook public est `POST https://afrilead.netlify.app/api/whatsapp/evolution/webhook?secret=<EVOLUTION_WEBHOOK_SECRET>`. Chaque instance créée depuis `/whatsapp` configure automatiquement ce webhook (événements `MESSAGES_UPSERT` et `CONNECTION_UPDATE`) ; le secret est vérifié en temps constant.
3. La tâche planifiée `netlify/functions/whatsapp-worker.mjs` appelle toutes les minutes `POST https://afrilead.netlify.app/api/whatsapp/worker/cron` avec l'en-tête `x-cron-secret: <WHATSAPP_CRON_SECRET>` pour traiter les réponses en attente (le webhook déclenche aussi un traitement immédiat après chaque message). En développement local, le worker intégré s'en charge automatiquement.
4. Un compte non administrateur est toujours routé vers Evolution API (une instance `afrilead-<hash>` par utilisateur, QR code ou code de pairing). Les comptes administrateurs (`WHATSAPP_ADMIN_EMAILS`) choisissent leur fournisseur dans `/whatsapp` ; leurs sessions WaaConnect et Evolution sont stockées séparément, et ils ne sont soumis ni à l'abonnement ni aux plafonds quotidiens (hors plafond plateforme WhatsApp de 20 nouveaux prospects/jour). Les comptes listés dans `UNLIMITED_ACCOUNT_EMAILS` (par défaut `paolanguiamba12@gmail.com` seul) n'ont aucun plafond ni décompte sur toute l'application : abonnement, prospects, crédits IA, brouillons, enrichissements, recherches Apify/J360. Seule exception : le plafond WhatsApp de 20 nouveaux prospects/jour s'applique aussi à eux pour protéger leur numéro.
5. Le compte admin doit exister dans `app_users` avec exactement l'e-mail configuré (par défaut `paolanguiamba12@gmail.com`).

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
- Paiement SasPay : la clé API reste côté serveur ; le montant est envoyé en chaîne décimale ; le paiement passe par une **session de checkout hébergée** SasPay (`POST /checkout-sessions/`, redirection vers `checkout_url`, retour sur `/abonnement`) suivie par polling (`GET /checkout-sessions/{id}/status/` puis `GET /payments/{payment_id}/verify/`). L'endpoint de session hébergée n'accepte pas `Idempotency-Key` (chaque appel crée une session distincte, sans débit tant qu'elle n'est pas payée) ; les appels softpay historiques conservent leur `Idempotency-Key`. L'abonnement n'est activé qu'après `GET /payments/{payment_id}/verify/` confirmé `SUCCESS` avec montant et devise identiques à l'intention. Le webhook vérifie la signature HMAC SHA-256 (`timestamp.body` brut), rejette les horodatages de plus de 300 secondes et revérifie toujours le paiement côté SasPay avant activation (traitement idempotent).
- L'agent WhatsApp n'envoie jamais de réponse de secours rédigée par des règles locales si l'IA est indisponible : la conversation passe en « intervention humaine requise ».
- Sécurité anti-blocage WhatsApp : 20 nouveaux prospects maximum par jour (plafond plateforme non dépassable, y compris pour les administrateurs), 20 messages proactifs/jour max, 2 à 4 minutes d'espacement entre deux messages proactifs, et aucune relance automatique tant que le prospect n'a pas répondu (l'agent envoie le premier message puis attend la réponse).
- Webhook Evolution : secret vérifié en temps constant ; les événements entrants ne sont traités que si le fournisseur actif résolu du compte est `evolution` (sinon ils sont ignorés pour éviter tout envoi via WaaConnect). Cron protégé par `WHATSAPP_CRON_SECRET` (comparaison en temps constant).

## Structure utile

```
app/                      pages et routes API
  api/auth/[...path]/     handler Neon Auth
  api/prospects|chat|research|whatsapp|tenders|profile|instructions|ai|ai-status
  api/billing/            abonnement, checkout, vérification, relance, webhook SasPay
  auth/sign-in|sign-up/   pages de connexion / inscription
  (app)/abonnement/       page offres, quotas et paiement
components/               interface (Nav, chat, prospects, whatsapp, tenders, billing…)
lib/
  ai.ts                   FreeModel + Arena (fallback) et mode démo
  billing.ts              offres, prix et quotas
  billing-service.ts      abonnement, cycles, compteurs, activation paiement
  saspay.ts               client serveur SasPay + vérification webhook
  auth/                   serveur Neon Auth, client, utilisateur courant
  db.ts                   client Neon + helpers
  repo.ts                 dépôts PostgreSQL (profil, prospects, brouillons, chat…)
  research/               agent de recherche Apify + dépôts + service
  whatsapp/               agent, service, worker, dépôts, client WaaConnect, client Evolution, accès admin
  tenders/                appels d'offres BOAMP / Banque mondiale / social + PDF
proxy.ts                  protection des pages et API
instrumentation.ts        démarrage du worker WhatsApp
scripts/                  migration SQLite → Neon, sonde de connexion, test API
```
