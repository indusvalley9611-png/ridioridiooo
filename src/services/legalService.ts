/**
 * NEXORA RIDE — Legal Terms & Compliance Service
 *
 * Implements country-specific legal document retrieval, version tracking,
 * and immutable consent audit recording per regulatory requirements.
 */

import { supabase, isSupabaseConfigured } from './supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export type LegalDocType = 'driver_terms' | 'privacy_policy' | 'rider_terms';

export interface LegalDocument {
  id: string;
  countryCode: string;
  docType: LegalDocType;
  version: string;
  language: string;
  title: string;
  content: string;
  effectiveDate: string;
  isActive: boolean;
  legalReviewedAt?: string | null;
}

export function isAcceptableLegalDocument(doc: LegalDocument | null): doc is LegalDocument {
  return Boolean(doc?.isActive && doc.legalReviewedAt && Number.isFinite(Date.parse(doc.legalReviewedAt)) && Date.parse(doc.legalReviewedAt) <= Date.now() && doc.content.trim() && doc.effectiveDate &&
    Number.isFinite(Date.parse(doc.effectiveDate)) && Date.parse(doc.effectiveDate) <= Date.now() &&
    !/\b(?:draft|projet)\b/i.test(doc.title + ' ' + doc.version + ' ' + doc.content.slice(0, 600)));
}

export function driverAgreementText(country: string): string {
  return country === 'FR'
    ? 'Je confirme avoir lu et accepté les conditions conducteurs et avoir pris connaissance de la politique de confidentialité.'
    : 'I confirm that I have read and accept the Driver Terms & Conditions and acknowledge the Privacy Policy.';
}

export function driverTruthDeclarationText(country: string): string {
  return country === 'FR'
    ? 'Je certifie que les informations et justificatifs fournis sont exacts et me concernent. Je comprends que toute fausse déclaration peut entraîner un refus ou une suspension définitive.'
    : 'I confirm that all the information and documents I have provided are true, accurate, and belong to me. I understand that false information may lead to rejection or permanent suspension.';
}
export function driverLicenceInsuranceDeclarationText(country: string): string {
  return country === 'FR'
    ? 'Je confirme disposer d’un permis valable en France, d’une assurance adaptée et du contrôle technique requis, le cas échéant.'
    : 'I confirm I hold a valid Indian Driving Licence and valid Vehicle Insurance as required under the Motor Vehicles Act, 1988.';
}

export interface DriverConsentRecord {
  id?: string;
  driverId: string;
  documentId?: string;
  documentVersion: string;
  countryCode: string;
  consentType: string;
  checkboxTextShown: string;
  ipAddress?: string;
  userAgent?: string;
  acceptedAt?: string;
}

const STORAGE_KEY_LOCAL_CONSENTS = '@nexora_driver_consents_history';

// ---------------------------------------------------------------------------
// Seed Legal Terms for France (FR) — Covoiturage & Conditions Générales
// ---------------------------------------------------------------------------
export const SEED_FRANCE_DRIVER_TERMS: LegalDocument = {
  id: 'doc_fr_driver_terms_v1',
  countryCode: 'FR',
  docType: 'driver_terms',
  version: '1.0.0',
  language: 'fr',
  title: 'NEXORA RIDE — Conditions Générales de Covoiturage (France) [PROJET]',
  effectiveDate: '2026-11-22',
  isActive: true,
  content: `# [PROJET / DRAFT] Conditions Générales d'Utilisation et de Covoiturage (France)
> **AVERTISSEMENT : Document préparatoire soumis à revue obligatoire par un avocat spécialisé en droit des transports français avant toute mise en exploitation commerciale.**

**Version : 1.0.0-DRAFT**  
**Date d'entrée en vigueur : 22 novembre 2026**  
**Réglementation applicable : Code des transports (notamment article L. 3132-1), Code de la consommation, Code civil.**

---

### 1. Définition et Cadre Légal du Covoiturage (Art. L. 3132-1)
Le covoiturage est défini en France par l'article L. 3132-1 du Code des transports comme :
*"L'utilisation commune d'un véhicule terrestre à moteur par un conducteur et un ou plusieurs passagers, effectuée à titre non onéreux, excepté le partage des frais, dans le cadre d'un déplacement que le conducteur effectue pour son propre compte."*

Le conducteur s'engage formellement à :
1. Effectuer le déplacement pour son motif personnel (travail, loisirs, domicile).
2. Ne tirer **aucun bénéfice financier** direct ou indirect du transport de passagers.
3. Respecter le barème kilométrique fiscal officiel en vigueur. Le tarif proposé sur NEXORA RIDE est strictement plafonné par kilomètre parcouru (par défaut 0,20 € / km par passager).

---

### 2. Modèle Économique & Rôle d'Intermédiaire de NEXORA
2.1 **Frais de service de la plateforme (Acompte de 10 %)** :
- Lors de la réservation en ligne, le passager règle un acompte équivalent à **10 % du montant total de la contribution aux frais**.
- Cet acompte constitue la rémunération exclusive de NEXORA pour ses services de mise en relation, de vérification des profils, d'infrastructure technique et de support client.

2.2 **Paiement direct au conducteur (Solde de 90 %)** :
- Le solde restant dû (équivalent à **90 % du montant convenu**) est réglé **directement par le passager au conducteur, de la main à la main ou par paiement direct convenu entre eux**, à bord du véhicule ou au terme du trajet.
- **NEXORA n'encaisse, ne séquestre, ne détient et ne reverse AUCUNE somme due au conducteur.** NEXORA n'agit à aucun moment comme établissement de paiement ou mandataire d'encaissement pour compte de tiers au titre des contributions conducteurs.

2.3 **Validation de montée à bord (Code PIN)** :
- À la prise en charge, le passager présente un code de confirmation (PIN à 4 chiffres) que le conducteur valide sur son application pour enregistrer le statut « À bord ».

---

### 3. Politique d'Annulation et de Remboursement
3.1 **Annulation par le passager plus de 24 heures avant le départ** :
- L'acompte de 10 % réglé en ligne est intégralement remboursé sur la carte bancaire d'origine via Stripe.
3.2 **Annulation tardive par le passager (moins de 24 heures avant le départ) ou non-présentation (No-Show)** :
- L'acompte de 10 % est conservé par NEXORA au titre de frais de réservation tardive non remboursables. Le passager n'est pas redevable des 90 % restants auprès du conducteur s'il n'a pas pris part au trajet.
3.3 **Annulation par le conducteur** :
- Si le conducteur annule le trajet, le passager est remboursé à 100 % de son acompte de 10 %.

---

### 4. Obligations du Conducteur (KYC et Sécurité)
4.1 **Permis et Assurance** :
- Le conducteur doit détenir un permis de conduire valide autorisant la conduite du véhicule utilisé.
- Le véhicule doit être couvert par une assurance automobile responsabilité civile couvrant l'ensemble des passagers tiers.
- Le véhicule doit être à jour de son contrôle technique obligatoire.
4.2 **Plaque d'immatriculation** :
- Le véhicule doit être immatriculé sous le système SIV français (AA-123-BB) ou équivalent légal. Tout véhicule à vocation commerciale de transport avec chauffeur (VTC, Taxi sans licence) est strictement exclu de la présente plateforme de covoiturage solidaire.`,
};

export const SEED_FRANCE_PRIVACY_POLICY: LegalDocument = {
  id: 'doc_fr_privacy_policy_v1',
  countryCode: 'FR',
  docType: 'privacy_policy',
  version: '1.0.0',
  language: 'fr',
  title: 'NEXORA RIDE — Politique de Confidentialité & RGPD (France) [PROJET]',
  effectiveDate: '2026-11-22',
  isActive: true,
  content: `# [PROJET / DRAFT] Politique de Confidentialité & Protection des Données (RGPD - France)
> **AVERTISSEMENT : Document préliminaire soumis à revue juridique avant mise en production.**

**Version : 1.0.0-DRAFT**  
**Date d'entrée en vigueur : 22 novembre 2026**  
**Responsable du traitement : NEXORA Mobility Europe**

Conformément au Règlement Général sur la Protection des Données (RGPD - Règlement UE 2016/679) et à la Loi Informatique et Libertés du 6 janvier 1978 modifiée :

---

### 1. Données Personnelles Collectées
- **Identité** : Nom, prénom, date de naissance, numéro de téléphone (+33 vérifié).
- **Justificatifs conducteurs** : Type de pièce d'identité (CNI, Passeport, Titre de séjour - numéros stockés sous forme masquée uniquement), numéro de permis de conduire, immatriculation du véhicule. Les pièces justificatives sont chiffrées au repos dans un compartiment de stockage privé et sécurisé.
- **Paiements** : Traités exclusivement par Stripe Payments Europe, Ltd. NEXORA ne stocke aucun numéro complet de carte bancaire.
- **Données de localisation et trajets** : Coordonnées de départ, d'arrivée et d'étapes uniquement dans le cadre de la fourniture du service d'itinéraire.

### 2. Finalités et Base Juridique
- Exécution du contrat de service et de mise en relation de covoiturage (Art. 6.1.b RGPD).
- Respect des obligations légales et de vérification d'identité (Art. 6.1.c RGPD).
- Prévention de la fraude et sécurisation de la plateforme (Art. 6.1.f RGPD).

### 3. Durée de Conservation & Droit à l'Oubli (RGPD Art. 17)
- Les données de trajet sont archivées pendant la durée légale applicable.
- Les documents d'identité et justificatifs de conduite sont conservés pendant une durée maximale de 3 ans après la clôture du compte conducteur.
- Tout utilisateur peut demander à tout moment l'export complet de ses données personnelles (Article 15) ou l'effacement définitif de son compte et de ses données associées (Article 17) via l'interface dédiée de l'application ou par requête auprès de notre DPO.`,
};

// ---------------------------------------------------------------------------
// Seed Legal Terms for India (IN) — DRAFT FOR LEGAL REVIEW
// ---------------------------------------------------------------------------
export const SEED_INDIA_DRIVER_TERMS: LegalDocument = {
  id: 'doc_in_driver_terms_v1',
  countryCode: 'IN',
  docType: 'driver_terms',
  version: '1.0.0',
  language: 'en',
  title: 'NEXORA RIDE — Driver Terms & Conditions (India)',
  effectiveDate: '2026-11-15',
  isActive: true,
  content: `# NEXORA RIDE — Driver Terms & Conditions (India)
**Document Version: 1.0.0**  
**Effective Date: November 15, 2026**  
**Jurisdiction: Republic of India**  

> [!WARNING]
> **DRAFT — REQUIRES FORMAL LEGAL REVIEW BY LICENSED INDIAN ADVOCATE BEFORE COMMERCIAL LAUNCH.**

Welcome to the NEXORA RIDE community platform. By submitting your driver registration and offering shared journeys on the NEXORA RIDE platform ("Platform"), you enter into a binding legal contract with NEXORA Mobility Private Limited ("NEXORA", "we", "us", or "our").

---

### 1. Eligibility Criteria
1.1 You must be at least 18 years of age at the time of registration.  
1.2 You must hold a valid, non-expired Permanent Driving Licence (Light Motor Vehicle - LMV) issued by a Regional Transport Authority (RTO) in India. Learner licences are strictly prohibited.  
1.3 You must successfully pass identity authentication through Government-recognised ID validation (Aadhaar last 4 digits / Digilocker verification) and vehicle Registration Certificate (RC) inspection.  

### 2. Driver Status & Non-Employment Relationship
2.1 **Independent Peer-to-Peer Host**: You acknowledge and agree that your participation on the NEXORA Platform is solely as an independent, autonomous carpool host sharing personal travel costs with co-passengers.  
2.2 **No Employment or Agency**: Nothing in this Agreement constitutes or creates an employment relationship, joint venture, partnership, agency, or franchise between you and NEXORA. You are not an employee, agent, or commercial transport driver of NEXORA. You retain absolute discretion over when, where, and how often you publish empty seats.  

### 3. Vehicle and Insurance Obligations
3.1 **Private Vehicle Exclusivity**: You may only publish rides using a privately registered, non-commercial vehicle with private registration ("White Plate" under Indian Motor Vehicles Act, 1988). Commercial vehicles ("Yellow Plate"), contract carriages, and commercial taxis are strictly prohibited from peer-to-peer carpool listings.  
3.2 **Mandatory Insurance**: You warrant that the registered vehicle possesses an active, valid Comprehensive or Third-Party Motor Insurance policy issued by an IRDAI-regulated insurance provider covering all occupants throughout the travel duration.  
3.3 **Roadworthiness & PUC**: Your vehicle must possess a valid Pollution Under Control (PUC) certificate, up-to-date fitness, functional safety belts for all seated occupants, working headlights, indicators, and brakes.  

### 4. Compliance with Local Transport Laws and Regulations
4.1 You agree to strictly observe the provisions of the Motor Vehicles Act, 1988, Central Motor Vehicles Rules, 1989, and relevant State Government carpooling and ride-sharing advisories.  
4.2 You shall obey all speed limits, traffic signals, lane disciplines, and highway safety guidelines prescribed by the Ministry of Road Transport and Highways (MoRTH).  
4.3 You must not carry passengers beyond the registered seating capacity declared on the vehicle RC.  

### 5. Driver Safety, Health and Conduct
5.1 **Zero-Tolerance Intoxication Policy**: Operating a vehicle under the influence of alcohol, drugs, narcotics, or prescription medication impairing cognitive or motor faculties is strictly prohibited. Violations will result in immediate permanent expulsion and report to law enforcement authorities.  
5.2 **Non-Discrimination**: You shall not discriminate against or refuse service to any passenger on grounds of religion, race, caste, sex, descent, place of birth, disability, marital status, or sexual orientation.  
5.3 **Mobile Usage**: Operating hand-held mobile devices while driving without approved hands-free vehicle cradles is prohibited.  

### 6. 100% Free Community Cost-Sharing Model (Zero Subscription & Zero Commission)
6.1 **Free Community Platform**: NEXORA RIDE operates as a 100% free community carpooling and ride-sharing facilitation service across India. There is **NO subscription fee**, **NO membership tier**, **NO driver commission**, and **NO platform booking fee**.  
6.2 **Direct Peer-to-Peer Cost Sharing**: The price per seat published by the driver represents genuine fuel and toll cost-recovery among co-travellers in accordance with Section 66 of the Motor Vehicles Act, 1988. 100% of the passenger cost-share goes directly to the driver for vehicle operating costs.  
6.3 **No Platform Deductions**: NEXORA RIDE takes zero cuts, deductions, or commissions from any ride. Co-travellers settle their shared fuel contributions directly via UPI or cash upon boarding.  

### 7. Tax Obligations
7.1 You acknowledge sole responsibility for understanding and fulfilling any personal income tax obligations or statutory filings applicable to expense-sharing reimbursements under the Indian Income Tax Act, 1961.  

### 8. Ride Cancellation and Punctuality Policy
8.1 Punctuality is essential to community trust. Drivers must arrive at the scheduled pickup spot at or before the designated departure time.  
8.2 Unjustified driver cancellations within 2 hours of departure or failure to show up at the designated departure spot damage passenger reliability and incur platform trust score penalties, temporary booking restrictions, or account deactivation.  

### 9. Privacy and Data Protection (DPDPA 2023)
9.1 **Co-Rider Privacy**: You shall maintain the strict confidentiality of all passenger personal information, pickup points, drop-off locations, and phone numbers communicated through the Platform.  
9.2 **No Harvesting**: Storing, recording, scraping, or utilizing passenger contact data for marketing, unsolicited communication, or purposes outside the specific trip is a severe violation of the Digital Personal Data Protection Act, 2023 (DPDPA).  

### 10. Account Suspension, Review and Deactivation
10.1 NEXORA reserves the right to immediately suspend or permanently blacklist your driver account upon:  
- Submission of expired, forged, or altered driving licences, RC documents, or identity proofs.  
- Safety complaints, rash driving reports, verbal altercation, or harassment allegations.  
- Permitting unauthorized third parties to drive on your account without prior verification.  

### 11. Limitation of Liability and Indemnity
11.1 NEXORA operates as an intermediary technology aggregator connecting verified drivers with prospective travel companions. NEXORA does not provide transportation services, does not own motor vehicles, and does not employ drivers.  
11.2 To the maximum extent permitted by applicable law, NEXORA shall not be liable for any indirect, incidental, punitive, or consequential damages resulting from vehicular accidents, delays, property damage, or mechanical breakdowns. You agree to defend, indemnify, and hold harmless NEXORA and its officers from all third-party claims arising from your breach of law or negligence.  

### 12. Dispute Resolution and Governing Law
12.1 This Agreement shall be governed by, construed, and interpreted in accordance with the laws of the Republic of India.  
12.2 Any dispute, controversy, or claim arising out of or relating to this Agreement shall be referred to and finally resolved by sole arbitration in Bengaluru, Karnataka, under the Arbitration and Conciliation Act, 1996. The language of arbitration shall be English. The courts in Bengaluru shall have exclusive jurisdiction.  

### 13. Modifications to Terms
13.1 NEXORA reserves the right to update these terms to reflect statutory changes or platform enhancements. Drivers will be notified via in-app alerts and must re-accept amended terms prior to publishing subsequent rides.`,
};

export const SEED_INDIA_PRIVACY_POLICY: LegalDocument = {
  id: 'doc_in_privacy_policy_v1',
  countryCode: 'IN',
  docType: 'privacy_policy',
  version: '1.0.0',
  language: 'en',
  title: 'NEXORA RIDE — Driver Privacy Policy (India)',
  effectiveDate: '2026-11-15',
  isActive: true,
  content: `# NEXORA RIDE — Driver Privacy Policy (India)
**Document Version: 1.0.0**  
**Effective Date: November 15, 2026**  
**Governing Regulation: Digital Personal Data Protection Act, 2023 (DPDPA)**  

> [!WARNING]
> **DRAFT — REQUIRES FORMAL LEGAL REVIEW BY LICENSED INDIAN ADVOCATE BEFORE COMMERCIAL LAUNCH.**

NEXORA Mobility Private Limited ("NEXORA") is dedicated to upholding the privacy, confidentiality, and security of our verified driver community.

---

### 1. Information We Collect
1. **Personal Identity**: Legal Full Name, Date of Birth (must be 18+), residential address, verified mobile phone number, and email.  
2. **Regulatory & Verification Artifacts**: Government Driving Licence number and scanned copy, Vehicle Registration Certificate (RC), Motor Insurance policy document, and last 4 digits of National Identification (Aadhaar/PAN). We strictly do NOT store unmasked 12-digit Aadhaar numbers in compliance with UIDAI security directives.  
3. **Vehicle Attributes**: Make, model, year, exterior colour, registration number, seating capacity, and vehicle photographs.  
4. **Geolocation and Trip Telemetry**: Real-time GPS location during active trips to provide co-riders with estimated arrival times, route adherence, and 24x7 emergency SOS safety tracking.  
5. **Technical Audit Proofs**: Timestamped digital consent logs, IP address, device fingerprints, and browser user agents recorded at time of document acceptance.  

### 2. Purpose of Data Processing
- Verification of driver legality and road safety compliance under Indian transport statutes.  
- Facilitating peer-to-peer carpooling matching with authenticated passengers.  
- Fraud prevention, document validation against RTO databases, and account integrity.  
- Calculating automated platform cost-sharing disbursements and digital receipts.  

### 3. Data Storage, Encryption and Retention
- All uploaded document files (licences, insurance, RC) are encrypted at rest using AES-256 and stored in secure private buckets.  
- Files are accessed strictly via time-limited signed URLs expiring after 60 minutes.  
- Personal records are retained throughout the active lifecycle of your account and archived as required under statutory retention periods mandated by Indian law.  

### 4. Data Subject Rights (DPDPA Compliance)
You possess the right to:  
- **Access & Review**: View your verified profile data, document statuses, and trip logs at any time.  
- **Correction**: Request correction of outdated vehicle details or address records.  
- **Data Export**: Request a downloadable JSON export of your personal information.  
- **Account Deletion / Erasure**: Submit an account deactivation and data erasure request, subject to statutory tax and accident claims retention requirements.`,
};

class LegalService {
  /**
   * Get active legal document for a specific country and type.
   * If a country has NO active approved terms, returns null (BLOCKS onboarding).
   * Never falls back to another country's terms.
   */
  async getActiveDocument(countryCode: string, docType: LegalDocType): Promise<LegalDocument | null> {
    const cleanCountry = countryCode.toUpperCase().trim();

    // 1. Query Supabase if configured
    if (isSupabaseConfigured()) {
      try {
        const { data, error } = await supabase
          .from('legal_documents')
          .select('*')
          .eq('country_code', cleanCountry)
          .eq('doc_type', docType)
          .eq('is_active', true)
          .lte('effective_date', new Date().toISOString().slice(0, 10))
          .order('effective_date', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!error && data) {
          return {
            id: data.id,
            countryCode: data.country_code,
            docType: data.doc_type,
            version: data.version,
            language: data.language,
            title: data.title,
            content: data.content,
            effectiveDate: data.effective_date,
            isActive: data.is_active,
            legalReviewedAt: data.legal_reviewed_at,
          };
        }
      } catch {
        // Fall through to local fallback
      }
    }

    // Hosted configuration must not substitute draft seed documents for missing server terms.
    if (isSupabaseConfigured()) return null;
    // 2. Local draft seeds for display only (India & France)
    if (cleanCountry === 'IN') {
      if (docType === 'driver_terms') return SEED_INDIA_DRIVER_TERMS;
      if (docType === 'privacy_policy') return SEED_INDIA_PRIVACY_POLICY;
    }

    if (cleanCountry === 'FR') {
      if (docType === 'driver_terms') return SEED_FRANCE_DRIVER_TERMS;
      if (docType === 'privacy_policy') return SEED_FRANCE_PRIVACY_POLICY;
    }

    // If country is not supported, return null (STRICT BLOCKING)
    return null;
  }

  /**
   * Check if a country has active driver terms
   */
  async isCountrySupported(countryCode: string): Promise<boolean> {
    if (!isSupabaseConfigured()) return false;
    const [terms, privacy] = await Promise.all([this.getActiveDocument(countryCode, 'driver_terms'), this.getActiveDocument(countryCode, 'privacy_policy')]);
    return isAcceptableLegalDocument(terms) && isAcceptableLegalDocument(privacy);
  }

  /**
   * Record legal consent audit trail (Insert-only)
   */
  async recordConsent(consent: Omit<DriverConsentRecord, 'id' | 'acceptedAt'>): Promise<{ success: boolean; error?: string }> {
    return this.recordConsents([consent]);
  }

  async recordConsents(
    consents: Omit<DriverConsentRecord, 'id' | 'acceptedAt'>[],
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { success: false, error: 'Consent service is not configured.' };

    const userAgent =
      Platform.OS === 'web' && typeof navigator !== 'undefined'
        ? navigator.userAgent
        : `NEXORA Mobile App (${Platform.OS} ${Platform.Version})`;
    const acceptedAt = new Date().toISOString();

    try {
      const { error } = await supabase.from('driver_consents').insert(
        consents.map((consent) => ({
          driver_id: consent.driverId,
          document_id: consent.documentId || null,
          document_version: consent.documentVersion,
          country_code: consent.countryCode,
          consent_type: consent.consentType,
          checkbox_text_shown: consent.checkboxTextShown,
          user_agent: userAgent,
          accepted_at: acceptedAt,
        }))
      );
      if (error) return { success: false, error: 'Server consent recording failed.' };
    } catch {
      return { success: false, error: 'Consent service is unavailable.' };
    }

    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY_LOCAL_CONSENTS);
      const list: DriverConsentRecord[] = stored ? JSON.parse(stored) : [];
      list.push(...consents.map((consent) => ({
        ...consent,
        id: `cst_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        userAgent,
        ipAddress: 'Client-Recorded',
        acceptedAt,
      })));
      await AsyncStorage.setItem(STORAGE_KEY_LOCAL_CONSENTS, JSON.stringify(list));
    } catch {
      // Supabase already acknowledged the consent records.
    }
    return { success: true };
  }

  /**
   * Check if an approved driver needs to re-accept updated terms
   */
  async checkReconsentNeeded(driverId: string, countryCode: string): Promise<{ needsReconsent: boolean; latestVersion?: string }> {
    const activeTerms = await this.getActiveDocument(countryCode, 'driver_terms');
    if (!activeTerms) return { needsReconsent: false };

    if (isSupabaseConfigured()) {
      try {
        const { data } = await supabase
          .from('driver_consents')
          .select('document_version')
          .eq('driver_id', driverId)
          .eq('consent_type', 'driver_terms')
          .order('accepted_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (data && data.document_version) {
          return {
            needsReconsent: data.document_version !== activeTerms.version,
            latestVersion: activeTerms.version,
          };
        }
      } catch {
        // Fallback
      }
    }

    return { needsReconsent: false, latestVersion: activeTerms.version };
  }

  /**
   * Admin: List all legal documents
   */
  async adminListDocuments(): Promise<LegalDocument[]> {
    if (isSupabaseConfigured()) {
      try {
        const { data, error } = await supabase
          .from('legal_documents')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data) && data.length > 0) {
          return data.map((d) => ({
            id: d.id,
            countryCode: d.country_code,
            docType: d.doc_type,
            version: d.version,
            language: d.language,
            title: d.title,
            content: d.content,
            effectiveDate: d.effective_date,
            isActive: d.is_active,
            legalReviewedAt: d.legal_reviewed_at,
          }));
        }
      } catch {
        // Fall through
      }
    }

    return [SEED_INDIA_DRIVER_TERMS, SEED_INDIA_PRIVACY_POLICY];
  }

  /**
   * Admin: Publish or update a legal document version
   */
  async adminUpsertDocument(doc: Omit<LegalDocument, 'id'>): Promise<{ success: boolean; error?: string }> {
    if (isSupabaseConfigured()) {
      try {
        const { error } = await supabase.from('legal_documents').upsert({
          country_code: doc.countryCode.toUpperCase().trim(),
          doc_type: doc.docType,
          version: doc.version.trim(),
          language: doc.language || 'en',
          title: doc.title.trim(),
          content: doc.content.trim(),
          effective_date: doc.effectiveDate || new Date().toISOString().split('T')[0],
          is_active: doc.isActive ?? true,
          updated_at: new Date().toISOString(),
        });

        if (error) return { success: false, error: error.message };
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }

    return { success: true };
  }
}

export const legalService = new LegalService();
