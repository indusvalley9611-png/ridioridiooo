# NEXORA RIDE — Guide de Configuration & Déploiement France (Code des transports L3132-1)

Ce document récapitule l'ensemble des règles juridiques, configurations d'environnement, intégrations Stripe et migrations de base de données spécifiques au marché français (**France Only**).

> **Rappel fondamental** : Le modèle indien (**India**) demeure **100 % gratuit** (0 % de commission, aucun paiement en ligne, modèle communautaire libre selon la loi Motor Vehicles Act 1988). Les règles ci-dessous s'appliquent exclusivement au marché français.

---

## 1. Cadre Juridique et Modèle Économique (France)

Conformément à l'**article L. 3132-1 du Code des transports français** :
- Le covoiturage est une utilisation commune d'un véhicule à titre non onéreux, **excepté le partage des frais réels** (carburant, péages).
- Le conducteur ne doit tirer **aucun bénéfice financier** direct ou indirect de ses trajets.
- **Plafond tarifaire légal** : Le tarif par place est strictement borné par le barème kilométrique fiscal officiel (plafonné par défaut à **0,20 € / km** par passager). Toute tentative de publication au-delà est rejetée par le serveur et la base de données PostgreSQL (`trg_enforce_france_ride_cost_cap`).
- **Acompte de 10 % en ligne (Frais de service NEXORA)** : Le passager règle un acompte de 10 % en ligne lors de la réservation via Stripe (carte bancaire, Apple Pay, Google Pay). Cet acompte constitue la rémunération exclusive de la plateforme.
- **Solde de 90 % remis en mains propres** : Les 90 % restants sont remis directement par le passager au conducteur au moment du trajet. **NEXORA n'encaisse, ne séquestre ni ne reverse jamais d'argent aux conducteurs** (aucun compte Stripe Connect requis pour les conducteurs).
- **Suppression définitive des anciens mécanismes** : Le paiement 100 % intégral en ligne, les crédits de réservation locaux et le surclassement de priorité (« priority bump ») ont été intégralement retirés.

---

## 2. Variables d'Environnement Requises

### 2.1 Backend FastAPI (`backend/.env` ou variables de déploiement)

| Variable | Type | Valeur par défaut | Description |
|---|---|---|---|
| `FR_MAX_EUR_PER_KM` | `float` | `0.20` | Plafond kilométrique légal en euros/km (L3132-1). Ne doit jamais excéder le barème fiscal. |
| `FR_TAXI_ENABLED` | `bool` | `False` | Interdiction des courses urbaines taxi/VTC pour la France (covoiturage uniquement). |
| `STRIPE_SECRET_KEY` | `string` | *(Optionnel en dev)* | Clé secrète Stripe pour l'encaissement direct de l'acompte (`sk_live_...` ou `sk_test_...`). |
| `STRIPE_PUBLISHABLE_KEY` | `string` | *(Optionnel)* | Clé publique Stripe pour le SDK client mobile / web (`pk_live_...` ou `pk_test_...`). |
| `STRIPE_WEBHOOK_SECRET` | `string` | *(Optionnel en dev)* | Clé de signature du webhook Stripe (`whsec_...`) pour valider `payment_intent.succeeded`. |
| `SUPABASE_URL` | `string` | *(Obligatoire)* | URL de votre instance Supabase (`https://<project-ref>.supabase.co`). |
| `SUPABASE_SERVICE_ROLE_KEY` | `string` | *(Obligatoire)* | Clé service-role pour l'exécution des opérations comptables et des blocages de places. |
| `SUPABASE_JWT_SECRET` | `string` | *(Obligatoire)* | Secret de validation cryptographique des jetons JWT. |

### 2.2 Client Expo / React Native (`.env`)

| Variable | Description |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | URL de l'instance Supabase. |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Clé anonyme publique pour le client Supabase. |
| `EXPO_PUBLIC_BACKEND_URL` | URL racine de l'API FastAPI (ex. `https://api.nexoraride.com` ou `http://localhost:8000`). |
| `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Clé publiable Stripe (`pk_test_...` / `pk_live_...`). |

---

## 3. Configuration de Stripe (Compte Plateforme Standard)

> **Important** : Aucun compte Stripe Connect (Custom, Express ou Standard) n'est nécessaire pour les conducteurs, puisque NEXORA ne reverse rien aux conducteurs.

1. **Création du compte Stripe** :
   - Connectez-vous sur [dashboard.stripe.com](https://dashboard.stripe.com).
   - Créez un compte Stripe au nom de votre entité européenne/française.
2. **Récupération des clés API** :
   - Rendez-vous dans **Développeurs > Clés API**.
   - Copiez la **Clé secrète** (`sk_live_...`) dans `STRIPE_SECRET_KEY`.
   - Copiez la **Clé publiable** (`pk_live_...`) dans `STRIPE_PUBLISHABLE_KEY`.
3. **Configuration du Webhook Stripe** :
   - Rendez-vous dans **Développeurs > Webhooks > Ajouter un point de terminaison**.
   - **URL du point de terminaison** : `https://<votre-domaine-api>/api/v1/france/carpool/webhook`
   - **Événements à écouter** :
     - `payment_intent.succeeded`
     - `payment_intent.payment_failed`
     - `charge.refunded`
   - Copiez le **Secret de signature** (`whsec_...`) dans `STRIPE_WEBHOOK_SECRET`.

---

## 4. Migration de la Base de Données Supabase

Exécutez le script SQL suivant dans le **SQL Editor** de Supabase :
`supabase/migrations/20261122_france_carpool_hardening.sql`

Ce script applique :
1. Les colonnes France pour `rides` (`country_code`, `currency`, `distance_km`, `duration_min`).
2. Les colonnes comptables pour `carpool_bookings` (`country_code`, `advance_amount`, `remaining_due`, `platform_fee`, `payment_status`, `stripe_payment_intent_id`, `expires_at`).
3. Le statut de réservation `'pending_payment'`.
4. Le trigger `trg_enforce_france_ride_cost_cap` qui bloque au niveau base de données tout prix dépassant `distance_km * 0.20`.
5. Le trigger `trg_atomic_carpool_booking_insert` qui garantit le verrouillage atomique de la place pendant 15 minutes.
6. Le trigger `trg_restore_seats_on_cancellation` qui restitue automatiquement les places en cas d'annulation.
7. La fonction `sweep_expired_payment_holds()` pour libérer les places non payées après 15 minutes.

---

## 5. Politique d'Annulation et de Remboursement

1. **Annulation par le passager >= 24h avant le départ** :
   - L'acompte de 10 % est automatiquement remboursé sur la carte bancaire via l'API Stripe Refund.
   - Le statut passe à `cancelled` et `payment_status = 'refunded'`.
2. **Annulation tardive par le passager (< 24h avant le départ) ou non-présentation** :
   - L'acompte de 10 % n'est pas remboursé (frais de réservation tardive retenus par la plateforme).
   - Le statut passe à `cancelled` et `payment_status = 'non_refundable'`.
3. **Annulation par le conducteur** :
   - Le passager est remboursé intégralement à 100 % de son acompte de 10 %.

---

## 6. Vérification Conducteur KYC & Conformité RGPD

1. **Pièces d'identité admises pour la France** :
   - Carte Nationale d'Identité (CNI)
   - Passeport
   - Titre de séjour
   *(Aucune référence à l'Aadhaar indien sur les parcours français).*
2. **Documents obligatoires** :
   - Permis de conduire européen valide.
   - Carte grise (certificat d'immatriculation au format SIV `AA-123-BB` ou FNI).
   - Attestation d'assurance automobile responsabilité civile en cours de validité.
3. **Conservation et Droits RGPD** :
   - Les numéros officiels sont stockés uniquement sous forme masquée (`•••• •••• 1234`).
   - Les documents numérisés sont chiffrés et stockés dans le bucket privé `driver-documents` (durée de conservation : 3 ans après fermeture de compte).
   - Export des données personnelles (Article 15 RGPD) : `GET /api/v1/france/users/gdpr/export`.
   - Droit à l'effacement / Droit à l'oubli (Article 17 RGPD) : `DELETE /api/v1/france/users/gdpr/delete`.

---

## 7. Portail d'Administration et Audit Fiscal

Le portail d'administration (`/admin/drivers`) est strictement réservé aux utilisateurs disposant du rôle administrateur dans leur jeton JWT Supabase (`app_metadata.role = 'admin'`).

Fonctionnalités disponibles :
- **Filtre par pays** : Examen séparé des dossiers de conducteurs français (permis, carte grise, assurance) et indiens.
- **Tableau de bord financier France** :
  - Montant total des acomptes de 10 % perçus par NEXORA.
  - Montant total des remboursements traités.
  - Frais nets de service de la plateforme.
  - Nombre total de réservations confirmées.
  - Totaux perçus par conducteur en direct (pour justification fiscale du non-bénéfice).
- **Export CSV Fiscal** : Téléchargeable depuis `GET /api/v1/france/admin/finance/csv` pour présentation aux autorités de contrôle des transports (DGITM) ou à l'administration fiscale.

---

## 8. Cycle de Vie Complet du Paiement Stripe

```
Passager sélectionne un trajet
          │
          ▼
POST /api/v1/france/carpool/book
  ├─ Vérifie le plafond kilométrique (<= 0,20 €/km)
  ├─ Verrouille la place en base avec status='pending_payment' (hold 15 min)
  ├─ Crée un Stripe PaymentIntent (acompte de 10% en centimes d'euro)
  └─ Crée une Stripe Checkout Session (Apple Pay, Google Pay, CB)
          │
          ▼
Interface Client (App Mobile & Web)
  ├─ Présente le récapitulatif légal (10% en ligne / 90% en mains propres)
  ├─ Ouvre Stripe Checkout via WebBrowser ou composant de paiement
  └─ Validation synchrone via POST /api/v1/france/carpool/confirm-payment
          │
          ▼
Webhook Stripe Sécurisé (POST /api/v1/france/carpool/webhook)
  ├─ Vérification cryptographique de la signature (stripe-signature & whsec_...)
  ├─ Traitement idempotent par event_id
  ├─ Met à jour la réservation : status='confirmed', payment_status='paid'
  └─ Enregistre l'écriture comptable dans la table `payments`
          │
          ▼
Embarquement (PIN à 4 chiffres)
  └─ Le passager transmet son PIN au conducteur -> status='boarded'
  └─ Le passager remet les 90% restants en espèces au conducteur.
```
