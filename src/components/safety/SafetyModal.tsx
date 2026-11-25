/**
 * NEXORA RIDE — 24x7 Trust & Safety Hub Modal
 *
 * Emergency SOS, Live Trip Link Sharing, Secure Boarding PIN,
 * and Police Background Verification Shield.
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Share,
  Alert,
  Linking,
  ScrollView,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography, shadows } from '@/theme/tokens';
import type { CarpoolRide } from '@/models/carpool';
import { triggerHaptic } from '@/utils/haptics';

interface SafetyModalProps {
  visible: boolean;
  onClose: () => void;
  ride?: CarpoolRide | null;
  boardingPin?: string;
}

export const SafetyModal: React.FC<SafetyModalProps> = ({
  visible,
  onClose,
  ride,
  boardingPin,
}) => {
  const handleSOS = async () => {
    triggerHaptic.impactHeavy();
    // Do not claim that emergency responders have been notified.
    // 112 is the emergency number in both supported markets.
    try {
      await Linking.openURL('tel:112');
    } catch {
      Alert.alert('Emergency help', 'Call 112 directly using your phone. This app has not dispatched emergency responders.');
    }
  };

  const handleShareTrip = async () => {
    if (!ride) {
      Alert.alert('Trip details unavailable', 'Open your confirmed ride before sharing its itinerary.');
      return;
    }
    try {
      triggerHaptic.impactMedium();
      const route = ride.origin.city + ' to ' + ride.destination.city;
      await Share.share({
        message: 'NEXORA RIDE itinerary (not live tracking): ' + route + '\nDriver: ' + ride.driver.name + '\nDeparture: ' + ride.date + ' ' + ride.departureTime,
        title: 'My ride itinerary',
      });
    } catch {
      Alert.alert('Unable to share', 'Please share your ride details manually.');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheetContainer}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <View style={styles.shieldIcon}>
                <Ionicons name="shield-checkmark" size={22} color="#059669" />
              </View>
              <View>
                <Text style={styles.headerTitle}>Travel Safety</Text>
                <Text style={styles.headerSub}>Check your ride details before travelling</Text>
              </View>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
            {/* SOS Emergency Button */}
            <TouchableOpacity style={styles.sosCard} activeOpacity={0.9} onPress={handleSOS}>
              <View style={styles.sosIconCol}>
                <MaterialCommunityIcons name="alert-octagon" size={32} color="#EF4444" />
              </View>
              <View style={styles.sosTextCol}>
                <Text style={styles.sosTitle}>CALL EMERGENCY SERVICES (112)</Text>
                <Text style={styles.sosSub}>
                  Opens your phone dialer. NEXORA does not dispatch emergency responders.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#EF4444" />
            </TouchableOpacity>

            {/* Boarding PIN Banner */}
            {boardingPin && (
              <View style={styles.pinCard}>
                <View style={styles.pinIconCircle}>
                  <Ionicons name="key" size={20} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pinLabel}>YOUR SECURE BOARDING PIN</Text>
                  <Text style={styles.pinValue}>{boardingPin}</Text>
                  <Text style={styles.pinTip}>
                    Keep the boarding PIN private until you meet your intended driver.
                  </Text>
                </View>
              </View>
            )}

            {/* Quick Actions Grid */}
            <View style={styles.grid}>
              {/* Share Itinerary */}
              <TouchableOpacity
                style={styles.actionCard}
                activeOpacity={0.8}
                onPress={handleShareTrip}
              >
                <View style={[styles.actionIconCircle, { backgroundColor: '#EFF6FF' }]}>
                  <Ionicons name="share-social" size={22} color="#0284C7" />
                </View>
                <Text style={styles.actionTitle}>Share Live Trip</Text>
                <Text style={styles.actionSub}>Share your booked route and departure details</Text>
              </TouchableOpacity>

              <View style={styles.actionCard}>
                <View style={[styles.actionIconCircle, { backgroundColor: '#F1F5F9' }]}>
                  <Ionicons name="information-circle-outline" size={22} color={colors.primary} />
                </View>
                <Text style={styles.actionTitle}>Live tracking unavailable</Text>
                <Text style={styles.actionSub}>No background audio recording or live GPS tracking is active.</Text>
              </View>
            </View>

            {/* Verification Checklist */}
            <View style={styles.checklistCard}>
              <Text style={styles.checkTitle}>Travel safety reminders</Text>

              <View style={styles.checkRow}>
                <Ionicons name="checkmark-circle" size={18} color="#059669" />
                <Text style={styles.checkText}>Check your driver and vehicle details</Text>
              </View>

              <View style={styles.checkRow}>
                <Ionicons name="checkmark-circle" size={18} color="#059669" />
                <Text style={styles.checkText}>Police background checks are not confirmed</Text>
              </View>

              <View style={styles.checkRow}>
                <Ionicons name="checkmark-circle" size={18} color="#059669" />
                <Text style={styles.checkText}>Confirm the listed fare before travelling</Text>
              </View>

              <View style={styles.checkRow}>
                <Ionicons name="checkmark-circle" size={18} color="#059669" />
                <Text style={styles.checkText}>For emergencies, contact emergency services directly</Text>
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderTopLeftRadius: borderRadius.xxl,
    borderTopRightRadius: borderRadius.xxl,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceMuted,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  shieldIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.heavy,
    color: colors.textPrimary,
  },
  headerSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.huge,
  },
  sosCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
    borderRadius: borderRadius.xl,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  sosIconCol: {
    marginRight: spacing.sm,
  },
  sosTextCol: {
    flex: 1,
  },
  sosTitle: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.heavy,
    color: '#EF4444',
    letterSpacing: 0.5,
  },
  sosSub: {
    fontSize: 11,
    color: '#991B1B',
    marginTop: 2,
    lineHeight: 15,
  },
  pinCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: borderRadius.xl,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.md,
  },
  pinIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.sm,
  },
  pinLabel: {
    fontSize: 10,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: 0.8,
    color: colors.primary,
  },
  pinValue: {
    fontSize: typography.fontSizes.xxl,
    fontWeight: typography.fontWeights.heavy,
    color: colors.primary,
    letterSpacing: 4,
    marginVertical: 1,
  },
  pinTip: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 15,
  },
  grid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  actionCard: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionCardActive: {
    borderColor: '#EF4444',
    backgroundColor: '#FEF2F2',
  },
  actionIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  actionTitle: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
    color: colors.textPrimary,
  },
  actionSub: {
    fontSize: 10,
    color: colors.textTertiary,
    marginTop: 2,
    lineHeight: 14,
  },
  checklistCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xl,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  checkTitle: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.heavy,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  checkText: {
    fontSize: 11,
    color: colors.textSecondary,
  },
});
