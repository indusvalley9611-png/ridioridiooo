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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { adminService, AdminDriverRecord } from '@/services/adminService';
import { triggerHaptic } from '@/utils/haptics';

export default function AdminDriversScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<AdminDriverRecord[]>([]);
  const [filter, setFilter] = useState<'all' | 'under_review' | 'approved' | 'rejected'>('all');

  // Reject Modal
  const [rejectModalVisible, setRejectModalVisible] = useState(false);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const list = await adminService.listApplications(filter);
      setApplications(list);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleApprove = async (driverId: string) => {
    Alert.alert(
      'Confirm Driver Approval',
      'Are you sure you want to approve this driver? This will unlock their carpool publishing studio and mark them as verified.',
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

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar style="dark" />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="arrow-back" size={24} color="#0F172A" />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Driver Verification Portal</Text>
          <Text style={styles.headerSubtitle}>COMPLIANCE & REGULATORY REVIEW</Text>
        </View>
        <TouchableOpacity onPress={() => router.push('/admin/terms' as any)} style={styles.termsNavBtn}>
          <Ionicons name="document-text-outline" size={16} color="#0D9488" />
          <Text style={styles.termsNavBtnText}>Terms</Text>
        </TouchableOpacity>
      </View>

      {/* Filter Tabs */}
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
          <Text style={styles.emptySub}>No driver submissions match the filter '{filter}'.</Text>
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
                    {app.vehicle?.make} {app.vehicle?.model} ({app.vehicle?.year || '2022'})
                  </Text>
                </View>

                <View style={styles.gridItem}>
                  <Text style={styles.gridLabel}>National ID</Text>
                  <Text style={styles.gridValue}>{app.nationalIdMasked || '•••• ••••'}</Text>
                </View>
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
                {app.status !== 'approved' && (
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
});
