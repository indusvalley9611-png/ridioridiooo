/**
 * NEXORA RIDE — Country-Specific Legal Document Modal
 *
 * Renders full statutory terms & conditions and privacy policies
 * with clear DRAFT legal disclaimers and structured clause formatting.
 */

import React from 'react';
import {
  View,
  Text,
  Modal,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LegalDocument, isAcceptableLegalDocument } from '@/services/legalService';

interface Props {
  visible: boolean;
  document: LegalDocument | null;
  onClose: () => void;
  onAccept?: () => void;
}

export function LegalDocumentModal({ visible, document, onClose, onAccept }: Props) {
  if (!document) return null;
  const french = document.countryCode === 'FR';
  const draft = /\b(?:draft|projet)\b/i.test(document.title + ' ' + document.version + ' ' + document.content.slice(0, 400));

  // Simple, robust native markdown renderer for legal clauses
  const renderFormattedContent = (rawText: string) => {
    const lines = rawText.split('\n');

    return lines.map((line, idx) => {
      const trimmed = line.trim();

      if (!trimmed) {
        return <View key={idx} style={{ height: 10 }} />;
      }

      // H1 Header
      if (trimmed.startsWith('# ')) {
        return (
          <Text key={idx} style={styles.h1}>
            {trimmed.replace('# ', '')}
          </Text>
        );
      }

      // H3 Header / Section Title
      if (trimmed.startsWith('### ')) {
        return (
          <View key={idx} style={styles.sectionHeaderBox}>
            <Text style={styles.h3}>{trimmed.replace('### ', '')}</Text>
          </View>
        );
      }

      // Callout box / Warning alert
      if (trimmed.startsWith('> [!WARNING]') || trimmed.startsWith('> **DRAFT')) {
        return (
          <View key={idx} style={styles.calloutWarningBox}>
            <View style={styles.calloutHeaderRow}>
              <Ionicons name="warning-outline" size={18} color="#D97706" />
              <Text style={styles.calloutTitle}>{french ? 'AVERTISSEMENT JURIDIQUE' : 'MANDATORY LEGAL NOTICE'}</Text>
            </View>
            <Text style={styles.calloutText}>
              {french ? 'PROJET — À faire valider par un avocat avant toute utilisation contractuelle.' : 'DRAFT — REQUIRES FORMAL LEGAL REVIEW BEFORE COMMERCIAL LAUNCH.'}
            </Text>
          </View>
        );
      }

      if (trimmed.startsWith('>')) {
        return <Text key={idx} style={styles.bodyParagraph}>{trimmed.replace(/^>\s*/, '').replace(/\*\*/g, '')}</Text>;
      }

      // Divider line
      if (trimmed === '---') {
        return <View key={idx} style={styles.divider} />;
      }

      // Numbered clauses (e.g. "1.1 You must...")
      const isNumbered = /^[0-9]+\.[0-9]+/.test(trimmed);
      if (isNumbered) {
        return (
          <View key={idx} style={styles.clauseRow}>
            <Text style={styles.clauseText}>{trimmed}</Text>
          </View>
        );
      }

      // Bullet points
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        return (
          <View key={idx} style={styles.bulletRow}>
            <View style={styles.bulletDot} />
            <Text style={styles.bulletText}>{trimmed.substring(2)}</Text>
          </View>
        );
      }

      // Bold subtitle lines (e.g. "**Document Version: 1.0.0**")
      if (trimmed.startsWith('**') && trimmed.endsWith('**')) {
        return (
          <Text key={idx} style={styles.metaText}>
            {trimmed.replace(/\*\*/g, '')}
          </Text>
        );
      }

      // Standard body paragraph
      return (
        <Text key={idx} style={styles.bodyParagraph}>
          {trimmed.replace(/\*\*/g, '')}
        </Text>
      );
    });
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeContainer}>
        {/* Header */}
        <View style={styles.modalHeader}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <View style={styles.badgeRow}>
              <View style={styles.countryBadge}>
                <Text style={styles.countryBadgeText}>{document.countryCode}</Text>
              </View>
              <View style={styles.versionBadge}>
                <Text style={styles.versionBadgeText}>v{document.version}</Text>
              </View>
              {draft && <View style={styles.draftBadge}>
                <Text style={styles.draftBadgeText}>{french ? "PROJET" : "LEGAL DRAFT"}</Text>
              </View>}
            </View>
            <Text style={styles.modalTitle} numberOfLines={1}>
              {document.title}
            </Text>
          </View>

          <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={24} color="#0F172A" />
          </TouchableOpacity>
        </View>

        {/* Scrollable Content */}
        <ScrollView style={styles.scrollArea} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator>
          {renderFormattedContent(document.content)}
        </ScrollView>

        {/* Footer Actions */}
        <View style={styles.footerContainer}>
          <TouchableOpacity style={styles.secondaryBtn} onPress={onClose} activeOpacity={0.8}>
            <Text style={styles.secondaryBtnText}>{french ? 'Fermer' : 'Close'}</Text>
          </TouchableOpacity>

          {onAccept && isAcceptableLegalDocument(document) ? (
            <TouchableOpacity style={styles.primaryBtn} onPress={onAccept} activeOpacity={0.88}>
              <Ionicons name="checkmark-done" size={18} color="#0A2500" />
              <Text style={styles.primaryBtnText}>{french ? 'J’ai pris connaissance' : 'I have reviewed this document'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  countryBadge: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  countryBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0284C7',
  },
  versionBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  versionBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  draftBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  draftBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#D97706',
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    paddingBottom: 40,
  },
  h1: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 8,
  },
  h3: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F766E',
  },
  sectionHeaderBox: {
    marginTop: 18,
    marginBottom: 8,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  calloutWarningBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    marginVertical: 12,
  },
  calloutHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  calloutTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#B45309',
    letterSpacing: 0.5,
  },
  calloutText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
    lineHeight: 16,
  },
  divider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 16,
  },
  metaText: {
    fontSize: 12,
    color: '#64748B',
    marginBottom: 2,
  },
  bodyParagraph: {
    fontSize: 13.5,
    color: '#334155',
    lineHeight: 20,
    marginBottom: 8,
  },
  clauseRow: {
    backgroundColor: '#F8FAFC',
    borderLeftWidth: 3,
    borderLeftColor: '#0D9488',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    marginVertical: 4,
  },
  clauseText: {
    fontSize: 13,
    color: '#1E293B',
    lineHeight: 19,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginVertical: 3,
    paddingLeft: 4,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#0D9488',
    marginTop: 7,
  },
  bulletText: {
    flex: 1,
    fontSize: 13,
    color: '#334155',
    lineHeight: 19,
  },
  footerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    ...Platform.select({
      web: {
        boxShadow: '0 -4px 12px rgba(0,0,0,0.04)',
      },
      default: {},
    }),
  },
  secondaryBtn: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#475569',
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#D1FAE5',
    borderWidth: 1.5,
    borderColor: '#6EE7B7',
    paddingVertical: 12,
    borderRadius: 14,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#064E3B',
  },
});
