/**
 * NEXORA RIDE — Admin Driver Verification & Review Portal
 *
 * Allows compliance officers and platform administrators to inspect
 * submitted driver applications, examine documents, and approve/reject
 * with recorded audit trails and in-app driver notifications.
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
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { adminService, AdminDriverRecord } from '@/services/adminService';
import { authService } from '@/services/authService';
import { storageService } from '@/services/storageService';
import { triggerHaptic } from '@/utils/haptics';

export default function AdminDriversScreen() {
  const router = useRouter();
  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);
  const [activeTab, setActiveTab] = useState<'kyc' | 'france_finance'>('kyc');
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<AdminDriverRecord[]>([]);
  const [filter, setFilter] = useState<'all' | 'under_review' | 'approved' | 'rejected'>('all');
  const [countryFilter, setCountryFilter] = useState<'all' | 'IN' | 'FR'>('all');

  // France Finance Stats
  const [financeStats, setFinanceStats] = useState<any>(null);
  const [loadingFinance, setLoadingFinance] = useState(false);

  // Reject Modal
  const [rejectModalVisible, setRejectModalVisible] = useState(false);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    let isMounted = true;
    (async () => {
      const admin = await authService.isAdmin();
      if (isMounted) {
        setIsAuthorized(admin);
      }
    })();
    return () => {
      isMounted = false;
    };
  }, []);

  const loadFinance = useCallback(async () => {
    setLoadingFinance(true);
    try {
      const stats = await adminService.getFranceFinanceStats();
      setFinanceStats(stats);
    } catch {
      // Non blocking
    } finally {
      setLoadingFinance(false);
    }
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const list = await adminService.listApplications(filter, countryFilter);
      setApplications(list);
    } finally {
      setLoading(false);
    }
  }, [filter, countryFilter]);

  useEffect(() => {
    // Defer the fetch to the next turn so changing tabs does not synchronously
    // cascade state updates from inside the effect.
    const timer = setTimeout(() => {
      if (activeTab === 'kyc') {
        void loadData();
      } else {
        void loadFinance();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [activeTab, loadData, loadFinance]);

  const handleApprove = async (driverId: string) => {
    Alert.alert(
      'Confirm Driver Approval',
      'Confirm that you personally reviewed all five required documents, their validity and identity match before approving. This unlocks publishing.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Approve & Unlock',
          style: 'default',
          onPress: async () => {
            setIsProcessing(true);
            triggerHaptic.impactMedium();
            const res = await adminService.approveApplication(driverId);
            setIsProcessing(false);
            if (res.success) {
              triggerHaptic.success();
              Alert.alert('Approved', 'Driver profile has been approved and notified.');
              loadData();
            } else {
              Alert.alert('Error', res.error || 'Failed to approve driver.');
            }
          },
        },
      ]
    );
  };

  const handleOpenReject = (driverId: string) => {
    setSelectedDriverId(driverId);
    setRejectionReason('');
    setRejectModalVisible(true);
  };

  const handleConfirmReject = async () => {
    if (!selectedDriverId) return;
    if (!rejectionReason.trim() || rejectionReason.trim().length < 5) {
      Alert.alert('Reason Required', 'Please enter a clear explanation for rejection (at least 5 characters).');
      return;
    }

    setIsProcessing(true);
    triggerHaptic.impactMedium();
    const res = await adminService.rejectApplication(selectedDriverId, rejectionReason.trim());
    setIsProcessing(false);

    if (res.success) {
      triggerHaptic.success();
      setRejectModalVisible(false);
      Alert.alert('Rejected', 'Application rejected. Driver has been notified with the reason.');
      loadData();
    } else {
      Alert.alert('Error', res.error || 'Failed to reject application.');
    }
  };

  if (isAuthorized === null) {
    return (
      <SafeAreaView style={[styles.container, styles.centerContainer]} edges={['top']}>
        <ActivityIndicator size="large" color="#0D9488" />
        <Text style={styles.loadingText}>Checking administrative credentials...</Text>
      </SafeAreaView>
    );
  }

  if (isAuthorized === false) {
    return (
      <SafeAreaView style={[styles.container, styles.centerContainer, { padding: 24 }]} edges={['top']}>
        <Ionicons name="lock-closed" size={64} color="#DC2626" />
        <Text style={[styles.emptyTitle, { marginTop: 16 }]}>Access Restricted</Text>
        <Text style={[styles.emptySub, { textAlign: 'center', marginTop: 8 }]}>
          Administrative authorization required (JWT app_metadata.role=&apos;admin&apos;). Your account does not possess the requisite clearance.
        </Text>
        <TouchableOpacity
          style={[styles.modalRejectBtn, { marginTop: 24, paddingHorizontal: 24, backgroundColor: '#0F172A' }]}
          onPress={() => router.back()}
        >
          <Text style={styles.modalRejectBtnText}>Return to Safety</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar style="dark" />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="arrow-back" size={24} color="#0F172A" />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Admin Compliance Portal</Text>
          <Text style={styles.headerSubtitle}>COMPLIANCE & REGULATORY REVIEW</Text>
        </View>
        <TouchableOpacity onPress={() => router.push('/admin/terms' as any)} style={styles.termsNavBtn}>
          <Ionicons name="document-text-outline" size={16} color="#0D9488" />
          <Text style={styles.termsNavBtnText}>Terms</Text>
        </TouchableOpacity>
      </View>

      {/* Portal Mode Switcher */}
      <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 10, gap: 8 }}>
        <TouchableOpacity
          style={[
            styles.filterChip,
            activeTab === 'kyc' && { backgroundColor: '#0D9488', borderColor: '#0D9488' },
            { flex: 1, alignItems: 'center' },
          ]}
          onPress={() => setActiveTab('kyc')}
        >
          <Text style={[styles.filterChipText, activeTab === 'kyc' && { color: '#FFFFFF', fontWeight: '700' }]}>
            Driver KYC Review
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.filterChip,
            activeTab === 'france_finance' && { backgroundColor: '#0D9488', borderColor: '#0D9488' },
            { flex: 1, alignItems: 'center' },
          ]}
          onPress={() => setActiveTab('france_finance')}
        >
          <Text
            style={[styles.filterChipText, activeTab === 'france_finance' && { color: '#FFFFFF', fontWeight: '700' }]}
          >
            🇫🇷 France Finance
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'france_finance' ? (
        <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
          {loadingFinance ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color="#0D9488" />
              <Text style={styles.loadingText}>Loading financial aggregates...</Text>
            </View>
          ) : (
            <View>
              <View style={[styles.appCard, { backgroundColor: '#F0FDFA', borderColor: '#99F6E4' }]}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F766E' }}>
                  CADRE LÉGAL : CODE DES TRANSPORTS L3132-1
                </Text>
                <Text style={{ fontSize: 12, color: '#115E59', marginTop: 4, lineHeight: 17 }}>
                  En France, NEXORA perçoit uniquement l&apos;acompte de 10 % (frais de service). Le solde de 90 % est réglé directement de la main à la main. NEXORA ne détient ni ne verse d&apos;argent aux conducteurs.
                </Text>
              </View>

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <View style={[styles.statBox, { flex: 1, backgroundColor: '#FFFFFF', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0' }]}>
                  <Text style={{ fontSize: 11, color: '#64748B', fontWeight: '600' }}>ACOMPTES (10 %)</Text>
                  <Text style={{ fontSize: 20, fontWeight: '800', color: '#059669', marginTop: 4 }}>
                    €{financeStats?.total_advances_collected?.toFixed(2) || '0.00'}
                  </Text>
                  <Text style={{ fontSize: 10, color: '#94A3B8', marginTop: 2 }}>Frais Nexora perçus</Text>
                </View>

                <View style={[styles.statBox, { flex: 1, backgroundColor: '#FFFFFF', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0' }]}>
                  <Text style={{ fontSize: 11, color: '#64748B', fontWeight: '600' }}>REMBOURSEMENTS</Text>
                  <Text style={{ fontSize: 20, fontWeight: '800', color: '#DC2626', marginTop: 4 }}>
                    €{financeStats?.total_refunds_processed?.toFixed(2) || '0.00'}
                  </Text>
                  <Text style={{ fontSize: 10, color: '#94A3B8', marginTop: 2 }}>Annulations &gt;= 24h</Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                <View style={[styles.statBox, { flex: 1, backgroundColor: '#FFFFFF', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0' }]}>
                  <Text style={{ fontSize: 11, color: '#64748B', fontWeight: '600' }}>FRAIS NETS NEXORA</Text>
                  <Text style={{ fontSize: 20, fontWeight: '800', color: '#0284C7', marginTop: 4 }}>
                    €{financeStats?.net_platform_fees?.toFixed(2) || '0.00'}
                  </Text>
                  <Text style={{ fontSize: 10, color: '#94A3B8', marginTop: 2 }}>Revenu net conservé</Text>
                </View>

                <View style={[styles.statBox, { flex: 1, backgroundColor: '#FFFFFF', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0' }]}>
                  <Text style={{ fontSize: 11, color: '#64748B', fontWeight: '600' }}>RÉSERVATIONS</Text>
                  <Text style={{ fontSize: 20, fontWeight: '800', color: '#0F172A', marginTop: 4 }}>
                    {financeStats?.total_confirmed_bookings || 0}
                  </Text>
                  <Text style={{ fontSize: 10, color: '#94A3B8', marginTop: 2 }}>Trajets confirmés</Text>
                </View>
              </View>

              {/* CSV Export Action Button */}
              <TouchableOpacity
                style={[styles.modalRejectBtn, { backgroundColor: '#0D9488', marginTop: 18, flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 14 }]}
                onPress={async () => {
                  triggerHaptic.impactMedium();
                  try {
                    const csv = await adminService.exportFranceFinanceCsv();
                    Alert.alert('Export CSV Fiscal Prêt', `Rapport comptable généré avec succès :\n\n${csv.split('\n').slice(0, 5).join('\n')}\n...`);
                  } catch (e: any) {
                    Alert.alert('Erreur', e?.message || 'Échec de génération du CSV');
                  }
                }}
              >
                <Ionicons name="download-outline" size={18} color="#FFFFFF" />
                <Text style={styles.modalRejectBtnText}>Exporter le rapport CSV (Audit Fiscal)</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      ) : (
        <>
          {/* Country Filter Chips */}
          <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 6, gap: 8 }}>
            {(['all', 'IN', 'FR'] as const).map((c) => (
              <TouchableOpacity
                key={c}
                style={[
                  styles.filterChip,
                  countryFilter === c && { backgroundColor: '#0F172A', borderColor: '#0F172A' },
                  { paddingHorizontal: 12, paddingVertical: 4 },
                ]}
                onPress={() => setCountryFilter(c)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    countryFilter === c && { color: '#FFFFFF', fontWeight: '700' },
                  ]}
                >
                  {c === 'all' ? 'All Countries' : c === 'IN' ? '🇮🇳 India' : '🇫🇷 France'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Status Filter Tabs */}
          <View style={styles.filterRow}>
            {(['all', 'under_review', 'approved', 'rejected'] as const).map((tab) => (
              <TouchableOpacity
                key={tab}
                style={[styles.filterChip, filter === tab && styles.filterChipActive]}
                onPress={() => setFilter(tab)}
              >
                <Text style={[styles.filterChipText, filter === tab && styles.filterChipTextActive]}>
                  {tab === 'all'
                    ? 'All'
                    : tab === 'under_review'
                    ? 'Under Review'
                    : tab === 'approved'
                    ? 'Approved'
                    : 'Rejected'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#0D9488" />
          <Text style={styles.loadingText}>Fetching applications...</Text>
        </View>
      ) : applications.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="documents-outline" size={48} color="#94A3B8" />
          <Text style={styles.emptyTitle}>No applications found</Text>
          <Text style={styles.emptySub}>No driver submissions match the filter &apos;{filter}&apos;.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
          {applications.map((app) => (
            <View key={app.id || app.userId} style={styles.appCard}>
              {/* Card Header */}
              <View style={styles.cardHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.driverName}>{app.fullName}</Text>
                  <Text style={styles.driverMeta}>
                    {app.city || 'India'} • {app.phone} • {app.countryCode}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    app.status === 'approved' && styles.statusBadgeApproved,
                    app.status === 'rejected' && styles.statusBadgeRejected,
                    app.status === 'under_review' && styles.statusBadgeReview,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      app.status === 'approved' && styles.statusBadgeTextApproved,
                      app.status === 'rejected' && styles.statusBadgeTextRejected,
                      app.status === 'under_review' && styles.statusBadgeTextReview,
                    ]}
                  >
                    {app.status.toUpperCase()}
                  </Text>
                </View>
              </View>

              {/* Data Grid */}
              <View style={styles.dataGrid}>
                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>Licence (DL)</Text>
                  <Text style={styles.gridValue}>{app.drivingLicenseNumber}</Text>
                </View>

                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>DL Expiry</Text>
                  <Text style={styles.gridValue}>{app.drivingLicenseExpiry}</Text>
                </View>

                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>Plate / RC</Text>
                  <Text style={styles.gridValue}>{app.vehicle?.registrationNumber || 'N/A'}</Text>
                </View>

                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>Insurance Expiry</Text>
                  <Text style={styles.gridValue}>{app.vehicle?.insuranceValidUntil || 'N/A'}</Text>
                </View>

                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>Vehicle</Text>
                  <Text style={styles.gridValue}>
                    {app.vehicle?.make || 'Unknown'} {app.vehicle?.model || ''} ({app.vehicle?.year || '—'})
                  </Text>
                </View>

                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>National ID</Text>
                  <Text style={styles.gridValue}>{app.nationalIdMasked || '•••• ••••'}</Text>
                </View>
              </View>

              <View style={{ gap: 8, paddingVertical: 12 }}>
                <Text style={styles.gridLabel}>Private documents — review each before approval</Text>
                {[
                  ['Driving licence', app.licenseDocPath], ['Identity', app.identityDocPath],
                  ['Vehicle registration', app.vehicle?.rcDocPath], ['Insurance', app.vehicle?.insuranceDocPath],
                  ['Selfie', app.selfieDocPath],
                ].map(([label, path]) => (
                  <TouchableOpacity key={label} disabled={!path} accessibilityRole="button" accessibilityLabel={`Review ${label}`} onPress={async () => {
                    if (!path) return;
                    try {
                      const url = await storageService.getDocumentSignedUrl(path, 120);
                      if (!url) throw new Error('Document unavailable');
                      await Linking.openURL(url);
                    } catch { Alert.alert('Unable to open document', 'Check your authorization and try again.'); }
                  }} style={{ padding: 10, borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 8 }}>
                    <Text style={{ color: path ? '#0369A1' : '#64748B' }}>{label}: {path ? 'Open securely' : 'Missing'}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {/* Rejection reason if present */}
              {app.rejectionReason && (
                <View style={styles.rejectionNoticeBox}>
                  <Text style={styles.rejectionNoticeTitle}>Rejection Reason:</Text>
                  <Text style={styles.rejectionNoticeText}>{app.rejectionReason}</Text>
                </View>
              )}

              {/* Action Buttons */}
              <View style={styles.cardActionsRow}>
                {app.status === 'under_review' && (
                  <TouchableOpacity
                    style={styles.approveBtn}
                    onPress={() => handleApprove(app.id || app.userId)}
                    disabled={isProcessing}
                    activeOpacity={0.88}
                  >
                    <Ionicons name="checkmark-circle" size={16} color="#064E3B" />
                    <Text style={styles.approveBtnText}>Approve Driver</Text>
                  </TouchableOpacity>
                )}

                {app.status !== 'rejected' && (
                  <TouchableOpacity
                    style={styles.rejectBtn}
                    onPress={() => handleOpenReject(app.id || app.userId)}
                    disabled={isProcessing}
                    activeOpacity={0.88}
                  >
                    <Ionicons name="close-circle" size={16} color="#991B1B" />
                    <Text style={styles.rejectBtnText}>Reject with Reason</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))}
        </ScrollView>
      )}
      </>
      )}

      {/* Reject Modal */}
      <Modal visible={rejectModalVisible} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalSheetHeader}>
              <Text style={styles.modalSheetTitle}>Reject Driver Application</Text>
              <TouchableOpacity onPress={() => setRejectModalVisible(false)}>
                <Ionicons name="close" size={24} color="#0F172A" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>
              Please explain why this application is rejected. This reason will be displayed to the driver in-app so they can correct and resubmit.
            </Text>

            <TextInput
              style={styles.rejectInput}
              placeholder="e.g. Driving licence expired, photo blurred, or registration plate not matching private vehicle standards."
              placeholderTextColor="#94A3B8"
              value={rejectionReason}
              onChangeText={setRejectionReason}
              multiline
              autoFocus
            />

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setRejectModalVisible(false)}
              >
                <Text style={styles.modalCancelBtnText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modalRejectBtn}
                onPress={handleConfirmReject}
                disabled={isProcessing}
              >
                <Text style={styles.modalRejectBtnText}>
                  {isProcessing ? 'Processing...' : 'Confirm Rejection'}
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
  termsNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0FDFA',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  termsNavBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0D9488',
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  filterChipActive: {
    backgroundColor: '#0F172A',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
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
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 12,
  },
  emptySub: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 4,
  },
  listContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  appCard: {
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
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  driverName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  driverMeta: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
  },
  statusBadgeApproved: {
    backgroundColor: '#D1FAE5',
  },
  statusBadgeRejected: {
    backgroundColor: '#FEE2E2',
  },
  statusBadgeReview: {
    backgroundColor: '#E0F2FE',
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#475569',
  },
  statusBadgeTextApproved: {
    color: '#064E3B',
  },
  statusBadgeTextRejected: {
    color: '#991B1B',
  },
  statusBadgeTextReview: {
    color: '#0369A1',
  },
  dataGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  gridItem: {
    width: '48%',
  },
  gridLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748B',
  },
  gridValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0F172A',
    marginTop: 1,
  },
  rejectionNoticeBox: {
    backgroundColor: '#FEF2F2',
    borderLeftWidth: 3,
    borderLeftColor: '#DC2626',
    padding: 8,
    borderRadius: 6,
    marginBottom: 12,
  },
  rejectionNoticeTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#991B1B',
  },
  rejectionNoticeText: {
    fontSize: 12,
    color: '#7F1D1D',
    marginTop: 2,
  },
  cardActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  approveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#D1FAE5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    paddingVertical: 9,
    borderRadius: 10,
  },
  approveBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#064E3B',
  },
  rejectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    paddingVertical: 9,
    borderRadius: 10,
  },
  rejectBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#991B1B',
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
    maxHeight: '80%',
  },
  modalSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  modalSheetTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  modalSub: {
    fontSize: 13,
    color: '#64748B',
    marginBottom: 14,
    lineHeight: 18,
  },
  rejectInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: '#0F172A',
    height: 100,
    textAlignVertical: 'top',
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  modalCancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
  },
  modalRejectBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#DC2626',
    alignItems: 'center',
  },
  modalRejectBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  statBox: {
    flex: 1,
  },
});
