/**
 * NEXORA RIDE — Admin Country Legal Terms Management
 *
 * Allows platform administrators to view, edit, and publish new versions
 * of country-specific Driver Terms & Conditions and Privacy Policies.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { legalService, LegalDocument, LegalDocType } from '@/services/legalService';
import { LegalDocumentModal } from '@/components/legal/LegalDocumentModal';
import { triggerHaptic } from '@/utils/haptics';

export default function AdminTermsScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [documents, setDocuments] = useState<LegalDocument[]>([]);

  // Preview Modal
  const [previewDoc, setPreviewDoc] = useState<LegalDocument | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  // Edit/Add Modal
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editCountry, setEditCountry] = useState('IN');
  const [editDocType, setEditDocType] = useState<LegalDocType>('driver_terms');
  const [editVersion, setEditVersion] = useState('1.1.0');
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const list = await legalService.adminListDocuments();
      setDocuments(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const handleOpenEdit = (doc?: LegalDocument) => {
    if (doc) {
      setEditCountry(doc.countryCode);
      setEditDocType(doc.docType);
      setEditVersion(doc.version);
      setEditTitle(doc.title);
      setEditContent(doc.content);
    } else {
      setEditCountry('IN');
      setEditDocType('driver_terms');
      setEditVersion('1.1.0');
      setEditTitle('NEXORA RIDE — Driver Terms & Conditions (IN)');
      setEditContent('# NEXORA RIDE — Driver Terms\n**Version: 1.1.0**\n\n### 1. Eligibility\n...');
    }
    setIsEditModalOpen(true);
  };

  const handleSaveDocument = async () => {
    if (!editTitle.trim() || !editContent.trim()) {
      Alert.alert('Required Fields', 'Title and markdown content are required.');
      return;
    }

    setIsSubmitting(true);
    triggerHaptic.impactMedium();

    const res = await legalService.adminUpsertDocument({
      countryCode: editCountry,
      docType: editDocType,
      version: editVersion,
      language: 'en',
      title: editTitle.trim(),
      content: editContent.trim(),
      effectiveDate: new Date().toISOString().split('T')[0],
      isActive: true,
    });

    setIsSubmitting(false);

    if (res.success) {
      triggerHaptic.success();
      setIsEditModalOpen(false);
      Alert.alert('Published', `New version ${editVersion} for ${editCountry} is now active.`);
      loadDocs();
    } else {
      Alert.alert('Error', res.error || 'Failed to publish legal document.');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar style="dark" />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="arrow-back" size={24} color="#0F172A" />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Legal Terms System</Text>
          <Text style={styles.headerSubtitle}>COUNTRY JURISDICTION POLICIES</Text>
        </View>
        <TouchableOpacity onPress={() => handleOpenEdit()} style={styles.addBtn}>
          <Ionicons name="add" size={18} color="#FFFFFF" />
          <Text style={styles.addBtnText}>New Version</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#0D9488" />
          <Text style={styles.loadingText}>Loading legal documents...</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
          {documents.map((doc) => (
            <View key={`${doc.countryCode}_${doc.docType}_${doc.version}`} style={styles.docCard}>
              <View style={styles.docCardHeader}>
                <View style={{ flex: 1 }}>
                  <View style={styles.badgeRow}>
                    <View style={styles.countryBadge}>
                      <Text style={styles.countryBadgeText}>{doc.countryCode}</Text>
                    </View>
                    <View style={styles.typeBadge}>
                      <Text style={styles.typeBadgeText}>
                        {doc.docType === 'driver_terms' ? 'DRIVER TERMS' : 'PRIVACY POLICY'}
                      </Text>
                    </View>
                    <View style={styles.versionBadge}>
                      <Text style={styles.versionBadgeText}>v{doc.version}</Text>
                    </View>
                  </View>
                  <Text style={styles.docTitle}>{doc.title}</Text>
                  <Text style={styles.docMeta}>
                    Effective Date: {doc.effectiveDate} • Active: {doc.isActive ? 'YES' : 'NO'}
                  </Text>
                </View>
              </View>

              {/* Action Buttons */}
              <View style={styles.actionsRow}>
                <TouchableOpacity
                  style={styles.previewBtn}
                  onPress={() => {
                    setPreviewDoc(doc);
                    setIsPreviewOpen(true);
                  }}
                >
                  <Ionicons name="eye-outline" size={16} color="#0D9488" />
                  <Text style={styles.previewBtnText}>Preview Markdown</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.editBtn} onPress={() => handleOpenEdit(doc)}>
                  <Ionicons name="create-outline" size={16} color="#0284C7" />
                  <Text style={styles.editBtnText}>Edit Version</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </ScrollView>
      )}

      {/* Preview Modal */}
      <LegalDocumentModal
        visible={isPreviewOpen}
        document={previewDoc}
        onClose={() => setIsPreviewOpen(false)}
      />

      {/* Edit / Add Modal */}
      <Modal visible={isEditModalOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalSheetHeader}>
              <Text style={styles.modalSheetTitle}>Edit / Publish Legal Document</Text>
              <TouchableOpacity onPress={() => setIsEditModalOpen(false)}>
                <Ionicons name="close" size={24} color="#0F172A" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 400 }}>
              <Text style={styles.label}>COUNTRY CODE (e.g. IN, US)</Text>
              <TextInput
                style={styles.input}
                value={editCountry}
                onChangeText={(t) => setEditCountry(t.toUpperCase())}
                maxLength={4}
              />

              <Text style={styles.label}>VERSION (e.g. 1.1.0)</Text>
              <TextInput
                style={styles.input}
                value={editVersion}
                onChangeText={setEditVersion}
              />

              <Text style={styles.label}>DOCUMENT TITLE</Text>
              <TextInput
                style={styles.input}
                value={editTitle}
                onChangeText={setEditTitle}
              />

              <Text style={styles.label}>MARKDOWN CONTENT</Text>
              <TextInput
                style={[styles.input, { height: 160, textAlignVertical: 'top' }]}
                value={editContent}
                onChangeText={setEditContent}
                multiline
              />
            </ScrollView>

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setIsEditModalOpen(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.publishBtn}
                onPress={handleSaveDocument}
                disabled={isSubmitting}
              >
                <Text style={styles.publishBtnText}>
                  {isSubmitting ? 'Publishing...' : 'Publish Version'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '700',
    color: '#0D9488',
    letterSpacing: 0.6,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0D9488',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#64748B',
  },
  listContent: { width: '100%', maxWidth: 900, alignSelf: 'center',
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  docCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  docCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  countryBadge: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  countryBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0284C7',
  },
  typeBadge: {
    backgroundColor: '#F0FDFA',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  typeBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#0F766E',
  },
  versionBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  versionBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748B',
  },
  docTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  docMeta: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 12,
  },
  previewBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingVertical: 8,
    borderRadius: 10,
  },
  previewBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0D9488',
  },
  editBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingVertical: 8,
    borderRadius: 10,
  },
  editBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0284C7',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '85%',
  },
  modalSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalSheetTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    marginTop: 10,
    marginBottom: 4,
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0F172A',
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
  },
  publishBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#0D9488',
    alignItems: 'center',
  },
  publishBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
