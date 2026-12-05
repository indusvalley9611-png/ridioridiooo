import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { legalService, isAcceptableLegalDocument, type LegalDocument } from '@/services/legalService';

type Market = 'FR' | 'IN';
type Page = 'support' | 'privacy-policy' | 'terms-of-service';
const labels = {
  FR: { support: 'Centre d’aide', 'privacy-policy': 'Politique de confidentialité', 'terms-of-service': 'Conditions d’utilisation', home: 'Accueil', pending: 'Document non publié', notice: 'Le document définitif est en cours de préparation et de validation. Il ne constitue pas encore des conditions contractuelles applicables.', version: 'Version', effective: 'Date d’entrée en vigueur' },
  IN: { support: 'Help centre', 'privacy-policy': 'Privacy policy', 'terms-of-service': 'Terms of service', home: 'Home', pending: 'Document not published', notice: 'The final document is pending preparation and approval. No draft is presented as an effective contractual policy.', version: 'Version', effective: 'Effective date' },
};
const pages: Page[] = ['support', 'privacy-policy', 'terms-of-service'];

function DocumentText({ document }: { document: LegalDocument }) {
  return <View style={styles.document}>
    <Text accessibilityRole="header" style={styles.heading}>{document.title}</Text>
    <Text style={styles.meta}>{labels[document.countryCode === 'FR' ? 'FR' : 'IN'].version}: {document.version} · {labels[document.countryCode === 'FR' ? 'FR' : 'IN'].effective}: {document.effectiveDate}</Text>
    {document.content.split('\n').map((line, index) => {
      const clean = line.trim();
      if (!clean) return null;
      if (clean === '---') return <View key={index} style={styles.divider} />;
      const heading = /^#{1,6}\s/.test(clean);
      return <Text key={index} accessibilityRole={heading ? 'header' : undefined} style={heading ? styles.heading : styles.body}>{clean.replace(/^#{1,6}\s+/, '').replace(/^>\s*/, '').replace(/\*\*/g, '').replace(/^[-*]\s/, '• ')}</Text>;
    })}
  </View>;
}

export function PublicLegalPage({ page }: { page: Page }) {
  const params = useLocalSearchParams<{ country?: string }>();
  const router = useRouter();
  const market: Market | null = params.country === 'FR' || params.country === 'IN' ? params.country : null;
  const [result, setResult] = useState<{ market: Market; page: Page; docs: LegalDocument[] } | null>(null);
  useEffect(() => {
    let active = true;
    if (!market || page === 'support') return;
    const types = page === 'privacy-policy' ? ['privacy_policy'] as const : ['rider_terms', 'driver_terms'] as const;
    void Promise.all(types.map(type => legalService.getActiveDocument(market, type))).then(docs => {
      if (!active) return;
      setResult({ market, page, docs: docs.filter((doc): doc is LegalDocument => isAcceptableLegalDocument(doc) && doc.countryCode === market) });
    }).catch(() => { if (active) setResult({ market, page, docs: [] }); });
    return () => { active = false; };
  }, [market, page]);
  const fr = market === 'FR';
  const current = market ? labels[market] : null;
  const ready = result?.market === market && result?.page === page;
  const docs = ready && result ? result.docs : [];
  const required = page === 'terms-of-service' ? ['rider_terms', 'driver_terms'] : ['privacy_policy'];
  const complete = required.every(type => docs.some(doc => doc.docType === type));

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.scroll}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.brand}>YANA</Text>
          <Link href="/" style={styles.link}>{current?.home ?? 'Home / Accueil'}</Link>
        </View>
        <Text accessibilityRole="header" style={styles.title}>{current?.[page] ?? (page === 'support' ? 'Support / Assistance' : page === 'privacy-policy' ? 'Privacy / Confidentialité' : 'Terms / Conditions')}</Text>
        <Text style={styles.body}>{fr ? 'Pays concerné : France' : market === 'IN' ? 'Market: India' : 'Choose your market / Choisissez votre pays'}</Text>
        <View style={styles.marketRow}>
          {(['FR', 'IN'] as const).map(code => <Pressable key={code} accessibilityRole="button" accessibilityState={{ selected: market === code }} onPress={() => { if (market !== code) router.replace({ pathname: ('/' + page) as '/support' | '/privacy-policy' | '/terms-of-service', params: { country: code } }); }} style={[styles.market, market === code && styles.selected]}><Text style={[styles.marketText, market === code && styles.selectedText]}>{code === 'FR' ? 'France · Français' : 'India · English'}</Text></Pressable>)}
        </View>
        {market && page === 'support' && <View style={styles.document}>
          <Text accessibilityRole="header" style={styles.heading}>{fr ? 'Assistance et sécurité' : 'Help and safety'}</Text>
          <Text style={styles.body}>{fr ? 'Le service client et le dépôt de réclamations ne sont pas encore opérationnels. Ne transmettez pas de justificatifs, de mots de passe ni de données bancaires à un contact non vérifié.' : 'Customer support and complaint submission are not yet operational. Do not send identity documents, passwords or banking details to unverified contacts.'}</Text>
          <Text style={styles.body}>{fr ? 'En cas de danger immédiat, appelez le 112. Ce site ne fournit pas de service d’urgence.' : 'In an emergency, call 112. This site is not an emergency service.'}</Text>
          <Text accessibilityRole="header" style={styles.heading}>{fr ? 'Réservations et paiements' : 'Bookings and payments'}</Text>
          <Text style={styles.body}>{fr ? 'Les paiements en ligne et les versements aux conducteurs ne sont pas ouverts au public. Ne payez pas en dehors du parcours officiel de réservation.' : 'YANA does not charge a platform booking fee in India. Check the ride and driver details before travelling.'}</Text>
          <Text accessibilityRole="header" style={styles.heading}>{fr ? 'Vos justificatifs' : 'Your documents'}</Text>
          <Text style={styles.body}>{fr ? 'Permis de conduire, pièce d’identité acceptée, certificat d’immatriculation et assurance adaptée : la vérification des conducteurs reste soumise à validation.' : 'Driving licence, eligible identity document, registration certificate and valid insurance are subject to driver review.'}</Text>
        </View>}
        {market && page !== 'support' && (!ready ? <ActivityIndicator accessibilityLabel={fr ? 'Chargement du document' : 'Loading document'} color="#0D766E" /> : <>
          {!complete && <View style={styles.notice}><Text accessibilityRole="header" style={styles.heading}>{current?.pending}</Text><Text style={styles.body}>{current?.notice}</Text></View>}
          {docs.map(doc => <DocumentText key={doc.id} document={doc} />)}
        </>)}
        {market && <View style={styles.footer}>
          {pages.filter(p => p !== page).map(p => <Link key={p} href={{ pathname: ('/' + p) as '/support' | '/privacy-policy' | '/terms-of-service', params: { country: market } }} style={styles.link}>{labels[market][p]}</Link>)}
        </View>}
        <Text style={styles.meta}>YANA · {fr ? 'Informations publiques' : 'Public information'}</Text>
      </View>
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F9FA' },
  scroll: { padding: 20, alignItems: 'center', paddingBottom: 48 },
  container: { width: '100%', maxWidth: 760, gap: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { fontSize: 24, fontWeight: '800', color: '#0D766E', letterSpacing: 2 },
  title: { fontSize: 30, fontWeight: '700', color: '#102A43' },
  heading: { fontSize: 18, fontWeight: '700', color: '#102A43' },
  body: { fontSize: 16, lineHeight: 25, color: '#334155' },
  meta: { fontSize: 14, lineHeight: 20, color: '#475569' },
  marketRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  market: { padding: 14, borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, backgroundColor: '#FFFFFF' },
  selected: { backgroundColor: '#0D766E', borderColor: '#0D766E' },
  marketText: { color: '#102A43', fontWeight: '600', fontSize: 15 },
  selectedText: { color: '#FFFFFF' },
  notice: { backgroundColor: '#FFFFFF', padding: 20, gap: 12, borderRadius: 16, borderWidth: 1, borderColor: '#CBD5E1' },
  document: { backgroundColor: '#FFFFFF', padding: 20, gap: 14, borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0' },
  divider: { height: 1, backgroundColor: '#E2E8F0' },
  footer: { gap: 14, paddingVertical: 12 },
  link: { color: '#0D655D', fontSize: 16, fontWeight: '600', textDecorationLine: 'underline' },
});
