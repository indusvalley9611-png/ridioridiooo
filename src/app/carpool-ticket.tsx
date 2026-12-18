/**
 * NEXORA RIDE — 10/10 Digital Boarding Pass & Travel Ticket
 *
 * Secure in-app 4-Digit Boarding PIN,
 * Highway Stopovers Timeline, In-App Driver Chat, and Safety Hub.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography, shadows } from '@/theme/tokens';
import { CarpoolService } from '@/services/carpoolService';
import { StripeService } from '@/services/stripeService';
import type { CarpoolTicket } from '@/models/carpool';
import { SafetyModal } from '@/components/safety/SafetyModal';

export default function CarpoolTicketScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ bookingId?: string }>();
  const bookingId = params.bookingId;

  const [ticket, setTicket] = useState<CarpoolTicket | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSafetyVisible, setIsSafetyVisible] = useState(false);
  const [confirmCancellation, setConfirmCancellation] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancellationNotice, setCancellationNotice] = useState('');
  const cancellationInProgress = useRef(false);

  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        if (!bookingId) return;
        setIsLoading(true);
        const tickets = await CarpoolService.getMyBookings();
        if (isMounted) setTicket(tickets.find((t) => t.bookingId === bookingId) || null);
      } catch {
        if (isMounted) setTicket(null);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [bookingId]);

  if (isLoading) {
    return (
      <SafeAreaView style={styles.centerContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Loading your booking pass...</Text>
      </SafeAreaView>
    );
  }

  if (!ticket) {
    return (
      <SafeAreaView style={styles.centerContainer}>
        <Text style={styles.loadingText}>Booking unavailable or not accessible. Return to My Rides and refresh.</Text>
        <TouchableOpacity onPress={() => router.replace('/(tabs)/rides')}><Text>Back to My Rides</Text></TouchableOpacity>
      </SafeAreaView>
    );
  }

  const isFrance = ticket.country === 'FR' || ticket.currency === 'EUR';
  const currSymbol = isFrance ? '€' : '₹';

  const handleCallDriver = () => {
    const phone = (ticket?.ride?.driver as any)?.phone || '';
    if (phone) {
      Linking.openURL(`tel:${phone}`).catch(() => {
        Alert.alert('Call Driver', `Driver phone: ${phone}`);
      });
    } else {
      Alert.alert('Call Driver', 'Driver contact is not available here.');
    }
  };

  const canCancel = ticket.status === 'confirmed' || ticket.status === 'pending_payment';
  const handleCancelBooking = async () => {
    if (!canCancel || cancellationInProgress.current) return;
    cancellationInProgress.current = true;
    setIsCancelling(true);
    setCancellationNotice('');
    try {
      const result = await CarpoolService.cancelBooking(ticket.bookingId);
      if (result.success) {
        setTicket({ ...ticket, status: 'cancelled' });
        setConfirmCancellation(false);
      }
      setCancellationNotice(result.message || (result.success ? 'Your booking has been cancelled.' : 'Unable to cancel your booking. Please try again.'));
    } catch {
      setCancellationNotice('Unable to confirm the cancellation. Open My Rides to check your booking before retrying.');
    } finally {
      cancellationInProgress.current = false;
      setIsCancelling(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Close boarding pass" onPress={() => router.replace('/(tabs)/rides')}>
          <Ionicons name="close" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Digital Boarding Pass</Text>
        <TouchableOpacity
          style={styles.safetyHeaderBtn}
          onPress={() => setIsSafetyVisible(true)}
          accessibilityRole="button" accessibilityLabel="Open travel safety"
        >
          <Ionicons name="shield-checkmark" size={18} color="#059669" />
          <Text style={styles.safetyHeaderBtnText}>Safety</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Header Banner according to status */}
        {ticket.status === 'pending_payment' ? (
          <View style={[styles.successBanner, { backgroundColor: '#FEF3C7', borderColor: '#FDE68A' }]}>
            <View style={[styles.successIconCircle, { backgroundColor: '#D97706' }]}>
              <Ionicons name="time" size={24} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.successTitle, { color: '#92400E' }]}>
                {isFrance ? 'Paiement de l\'acompte en attente' : 'Payment Pending'}
              </Text>
              <Text style={[styles.successSubtitle, { color: '#B45309' }]}>
                {isFrance
                  ? `Place bloquée pendant 15 min. Veuillez finaliser le règlement de l'acompte (${currSymbol}${ticket.advanceAmountPaid || Math.round(ticket.totalAmount * 0.10 * 100) / 100}).`
                  : 'Holding seats pending payment confirmation.'}
              </Text>
              {isFrance && (
                <TouchableOpacity
                  style={{
                    marginTop: 10,
                    backgroundColor: '#D97706',
                    paddingVertical: 8,
                    paddingHorizontal: 14,
                    borderRadius: 8,
                    alignSelf: 'flex-start',
                  }}
                  onPress={async () => {
                    if (ticket.stripeCheckoutUrl) {
                      await StripeService.openCheckout(ticket.stripeCheckoutUrl);
                    } else {
                      try {
                        const res = await StripeService.confirmPaymentWithBackend(ticket.bookingId, ticket.stripePaymentIntentId);
                        if (res.success) {
                          setTicket({ ...ticket, status: 'confirmed', paymentStatus: 'paid' });
                          Alert.alert('Succès', 'Paiement confirmé ! Votre billet est maintenant validé.');
                        }
                      } catch (e: any) {
                        Alert.alert('Notice', e.message || 'Validation en cours...');
                      }
                    }
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
                    Finaliser le paiement Stripe
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        ) : ticket.status === 'cancelled' ? (
          <View style={[styles.successBanner, { backgroundColor: '#FEE2E2', borderColor: '#FECACA' }]}>
            <View style={[styles.successIconCircle, { backgroundColor: '#DC2626' }]}>
              <Ionicons name="close-circle" size={24} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.successTitle, { color: '#991B1B' }]}>
                {isFrance ? 'Réservation Annulée' : 'Booking Cancelled'}
              </Text>
              <Text style={[styles.successSubtitle, { color: '#B91C1C' }]}>
                {isFrance
                  ? 'Trajet annulé. Selon les conditions d\'annulation (>= 24h avant départ ou annulation conducteur), l\'acompte est remboursé via Stripe.'
                  : 'This booking has been cancelled.'}
              </Text>
            </View>
          </View>
        ) : (
          <View style={styles.successBanner}>
            <View style={styles.successIconCircle}>
              <Ionicons name="checkmark" size={28} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.successTitle}>
                {isFrance ? 'Siège Réservé & Confirmé' : 'Seat Reserved & Confirmed'}
              </Text>
              <Text style={styles.successSubtitle}>
                {isFrance
                  ? `Présentez votre code PIN à ${ticket.ride.driver.name} lors de la montée à bord.`
                  : `Show this pass to ${ticket.ride.driver.name} when boarding.`}
              </Text>
            </View>
          </View>
        )}

        {/* ─── DIGITAL PASS CARD ─── */}
        <View style={styles.ticketCard}>
          {/* Top Bar: Reference & Status */}
          <View style={styles.ticketTop}>
            <View>
              <Text style={styles.codeLabel}>BOOKING REFERENCE</Text>
              <Text style={styles.codeValue}>{ticket.bookingCode}</Text>
            </View>
            <View style={styles.statusPill}>
              <Text style={styles.statusPillText}>{ticket.status.toUpperCase()}</Text>
            </View>
          </View>

          {/* Secure Boarding PIN Highlight Box */}
          <View style={styles.pinHighlightBox}>
            <View style={styles.pinIconCircle}>
              <Ionicons name="key" size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.pinSmallLabel}>SECURE BOARDING PIN</Text>
              <Text style={styles.pinNumber}>{ticket.boardingPin || 'Unavailable'}</Text>
            </View>
            <View style={styles.pinShieldPill}>
              <Ionicons name="shield-checkmark" size={12} color="#059669" />
              <Text style={styles.pinShieldText}>Driver Verification</Text>
            </View>
          </View>

          {/* Notch Divider */}
          <View style={styles.notchRow}>
            <View style={styles.leftNotch} />
            <View style={styles.dottedLine} />
            <View style={styles.rightNotch} />
          </View>

          {/* Journey Section */}
          <View style={styles.journeySection}>
            <View style={styles.timeLocationRow}>
              <View>
                <Text style={styles.timeBig}>{ticket.ride.departureTime}</Text>
                <Text style={styles.dateSmall}>{ticket.ride.date}</Text>
              </View>
              <View style={styles.journeyDurationChip}>
                <Ionicons name="car-outline" size={14} color={colors.primary} />
                <Text style={styles.journeyDurationText}>{ticket.ride.duration}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.timeBig}>{ticket.ride.arrivalTime}</Text>
                <Text style={styles.dateSmall}>Est. Arrival</Text>
              </View>
            </View>

            <View style={styles.citiesRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cityText}>{ticket.ride.origin.city}</Text>
                <Text style={styles.spotText}>{ticket.ride.origin.spot}</Text>
              </View>
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Text style={styles.cityText}>{ticket.ride.destination.city}</Text>
                <Text style={styles.spotText}>{ticket.ride.destination.spot}</Text>
              </View>
            </View>

            {/* Intermediate Stopovers */}
            {ticket.ride.stopovers && ticket.ride.stopovers.length > 0 && (
              <View style={styles.stopoversBox}>
                <Text style={styles.stopoversTitle}>Enroute Highway Stops:</Text>
                {ticket.ride.stopovers.map((s, idx) => (
                  <View key={idx} style={styles.stopoverRow}>
                    <Ionicons
                      name={s.isStopForRefreshment ? 'cafe' : 'radio-button-on'}
                      size={12}
                      color={s.isStopForRefreshment ? '#D97706' : colors.textTertiary}
                    />
                    <Text style={styles.stopoverText}>
                      {s.city} ({s.spot}) • {s.eta}
                      {s.isStopForRefreshment ? ` [${s.refreshmentDurationMinutes || 15}m coffee stop]` : ''}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* Boarding PIN stays in-app: booking credentials are never sent to a third-party QR service. */}
          <View style={styles.qrCodeContainer}>
            <Text style={styles.qrScanCaption}>Present your boarding PIN to the driver at check-in.</Text>
          </View>

          {/* Driver & Car Details */}
          <View style={styles.driverSection}>
            <View style={styles.driverRow}>
              <View style={styles.driverAvatar}>
                <Text style={styles.avatarInitial}>{ticket.ride.driver.name.charAt(0)}</Text>
              </View>
              <View style={styles.driverMeta}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={styles.driverName}>{ticket.ride.driver.name}</Text>
                  <Ionicons name="checkmark-circle" size={14} color="#0284C7" />
                </View>
                <Text style={styles.carDetailText}>
                  {ticket.ride.car.make} {ticket.ride.car.model} • {ticket.ride.car.color}
                </Text>
                {ticket.ride.car.licensePlate && (
                  <Text style={styles.licensePlateText}>{ticket.ride.car.licensePlate}</Text>
                )}
              </View>
            </View>

            <View style={styles.contactRow}>
              <TouchableOpacity style={styles.contactBtn} accessibilityRole="button" onPress={handleCallDriver}>
                <Ionicons name="call" size={16} color="#059669" />
                <Text style={styles.contactBtnText}>Call Driver</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Cost Transparency Breakdown */}
          <View style={styles.summarySection}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Seats Reserved</Text>
              <Text style={styles.summaryVal}>{ticket.seatsBooked} {isFrance ? 'Place(s)' : 'Passenger Seat(s)'}</Text>
            </View>

            {isFrance ? (
              <>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Total du Trajet ({ticket.seatsBooked} place{ticket.seatsBooked > 1 ? 's' : ''})</Text>
                  <Text style={styles.summaryValBig}>€{ticket.totalAmount.toFixed(2)}</Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Acompte Réglé en Ligne (Frais Nexora 10 %)</Text>
                  <Text style={[styles.summaryVal, { color: '#059669', fontWeight: 'bold' }]}>
                    €{(ticket.advanceAmountPaid ?? Math.round(ticket.totalAmount * 0.10 * 100) / 100).toFixed(2)}
                  </Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Solde à Régler Directement au Conducteur</Text>
                  <Text style={[styles.summaryVal, { color: '#D97706', fontWeight: 'bold' }]}>
                    €{(ticket.remainingAmountDue ?? Math.round(ticket.totalAmount * 0.90 * 100) / 100).toFixed(2)}
                  </Text>
                </View>
                {ticket.paymentStatus && (
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Statut du Paiement en Ligne</Text>
                    <Text style={[styles.summaryVal, { color: ticket.paymentStatus === 'paid' ? '#059669' : '#D97706', fontWeight: '600' }]}>
                      {ticket.paymentStatus === 'paid' ? 'Acompte Payé (Stripe)' : ticket.paymentStatus === 'refunded' ? 'Remboursé' : ticket.paymentStatus}
                    </Text>
                  </View>
                )}
                <View style={{ marginTop: 8, padding: 8, backgroundColor: '#F8FAFC', borderRadius: 8, borderWidth: 1, borderColor: '#E2E8F0' }}>
                  <Text style={{ fontSize: 11, color: '#64748B', lineHeight: 16 }}>
                    ℹ️ Les conditions de paiement France sont en cours de validation. Aucun versement conducteur n’est activé dans l’application.
                  </Text>
                </View>
              </>
            ) : (
              <>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Total Amount (Cash/UPI)</Text>
                  <Text style={styles.summaryValBig}>₹{ticket.totalAmount}</Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Platform Convenience Fee</Text>
                  <Text style={[styles.summaryVal, { color: '#059669' }]}>₹0</Text>
                </View>
              </>
            )}
          </View>
        </View>

        {/* 24x7 Safety Assurance Banner */}
        <TouchableOpacity
          style={styles.safetyBanner}
          accessibilityRole="button"
          activeOpacity={0.88}
          onPress={() => setIsSafetyVisible(true)}
        >
          <View style={styles.safetyIconCircle}>
            <Ionicons name="shield-checkmark" size={22} color="#059669" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.safetyTitle}>Travel Safety</Text>
            <Text style={styles.safetySub}>
              Share your ride itinerary or open the emergency call option.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#059669" />
        </TouchableOpacity>

        {/* Navigation Actions */}
        <TouchableOpacity
          style={styles.primaryBtn}
          accessibilityRole="button"
          onPress={() => router.replace('/(tabs)/rides')}
        >
          <Ionicons name="ticket-outline" size={18} color={colors.accentText} />
          <Text style={styles.primaryBtnText}>View All My Rides</Text>
        </TouchableOpacity>

        {canCancel && (
          <View>
            {confirmCancellation ? (
              <>
                <Text style={styles.loadingText}>Cancel this booking and release your seats?</Text>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isCancelling, busy: isCancelling }}
                  disabled={isCancelling}
                  onPress={() => void handleCancelBooking()}
                >
                  <Text style={styles.cancelBtnText}>{isCancelling ? 'Cancelling…' : 'Confirm cancellation'}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  accessibilityRole="button"
                  disabled={isCancelling}
                  onPress={() => setConfirmCancellation(false)}
                >
                  <Text style={styles.loadingText}>Keep booking</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity style={styles.cancelBtn} accessibilityRole="button" onPress={() => setConfirmCancellation(true)}>
                <Text style={styles.cancelBtnText}>Cancel booking</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
        {!!cancellationNotice && (
          <Text accessibilityRole="alert" style={styles.loadingText}>{cancellationNotice}</Text>
        )}
      </ScrollView>

      {/* Safety Hub Modal */}
      <SafetyModal
        visible={isSafetyVisible}
        onClose={() => setIsSafetyVisible(false)}
        ride={ticket.ride}
        boardingPin={ticket.boardingPin}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  loadingText: {
    marginTop: spacing.sm,
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.heavy,
    color: colors.textPrimary,
  },
  safetyHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: borderRadius.pill,
  },
  safetyHeaderBtnText: {
    fontSize: 11,
    fontWeight: typography.fontWeights.bold,
    color: '#059669',
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.huge,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: borderRadius.xl,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  successIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.heavy,
    color: '#065F46',
  },
  successSubtitle: {
    fontSize: 11,
    color: '#047857',
    marginTop: 2,
  },
  ticketCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xxl,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.md,
  },
  ticketTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.lg,
  },
  codeLabel: {
    fontSize: 10,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: 1,
    color: colors.textTertiary,
  },
  codeValue: {
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.heavy,
    color: '#0284C7',
    marginTop: 2,
  },
  statusPill: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: borderRadius.pill,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: typography.fontWeights.bold,
    color: '#059669',
  },
  pinHighlightBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accentSoft,
    padding: spacing.md,
    marginHorizontal: spacing.lg,
    borderRadius: borderRadius.lg,
    gap: spacing.sm,
  },
  pinIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinSmallLabel: {
    fontSize: 9,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: 0.8,
    color: colors.primary,
  },
  pinNumber: {
    fontSize: typography.fontSizes.xl,
    fontWeight: typography.fontWeights.heavy,
    color: colors.primary,
    letterSpacing: 4,
  },
  pinShieldPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.pill,
  },
  pinShieldText: {
    fontSize: 10,
    fontWeight: typography.fontWeights.bold,
    color: '#059669',
  },
  notchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: spacing.sm,
  },
  leftNotch: {
    width: 18,
    height: 24,
    backgroundColor: colors.background,
    borderTopRightRadius: 12,
    borderBottomRightRadius: 12,
  },
  dottedLine: {
    flex: 1,
    height: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    marginHorizontal: spacing.xs,
  },
  rightNotch: {
    width: 18,
    height: 24,
    backgroundColor: colors.background,
    borderTopLeftRadius: 12,
    borderBottomLeftRadius: 12,
  },
  journeySection: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  timeLocationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  timeBig: {
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.heavy,
    color: colors.textPrimary,
  },
  dateSmall: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  journeyDurationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: borderRadius.pill,
  },
  journeyDurationText: {
    fontSize: 11,
    fontWeight: typography.fontWeights.bold,
    color: colors.primary,
  },
  citiesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  cityText: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: colors.textPrimary,
  },
  spotText: {
    fontSize: typography.fontSizes.xs,
    color: colors.textTertiary,
    marginTop: 2,
  },
  stopoversBox: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: borderRadius.md,
    padding: spacing.sm,
    marginTop: spacing.md,
  },
  stopoversTitle: {
    fontSize: 10,
    fontWeight: typography.fontWeights.bold,
    color: colors.textSecondary,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  stopoverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginVertical: 2,
  },
  stopoverText: {
    fontSize: 11,
    color: colors.textPrimary,
  },
  qrCodeContainer: {
    alignItems: 'center',
    paddingVertical: spacing.md,
    backgroundColor: '#FAFAFA',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.surfaceMuted,
  },
  qrCodeImage: {
    width: 160,
    height: 160,
    borderRadius: borderRadius.md,
  },
  qrScanCaption: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: spacing.xs,
    fontWeight: typography.fontWeights.medium,
  },
  driverSection: {
    backgroundColor: colors.surfaceMuted,
    padding: spacing.md,
    margin: spacing.lg,
    borderRadius: borderRadius.lg,
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  driverAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#0284C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  avatarInitial: {
    color: '#FFFFFF',
    fontWeight: typography.fontWeights.heavy,
    fontSize: typography.fontSizes.md,
  },
  driverMeta: {
    flex: 1,
  },
  driverName: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    color: colors.textPrimary,
  },
  carDetailText: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  licensePlateText: {
    fontSize: 11,
    fontWeight: typography.fontWeights.bold,
    color: colors.primary,
    marginTop: 2,
  },
  contactRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  contactBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    height: 40,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  contactBtnText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
    color: colors.primary,
  },
  summarySection: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.xs,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
  },
  summaryVal: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textPrimary,
  },
  summaryValBig: {
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.heavy,
    color: colors.textPrimary,
  },
  safetyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    padding: spacing.md,
    borderRadius: borderRadius.xl,
    marginTop: spacing.md,
  },
  safetyIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safetyTitle: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.heavy,
    color: '#065F46',
  },
  safetySub: {
    fontSize: 10,
    color: '#047857',
    marginTop: 2,
    lineHeight: 14,
  },
  primaryBtn: {
    backgroundColor: colors.accent,
    height: 52,
    borderRadius: borderRadius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    marginTop: spacing.lg,
    ...shadows.sm,
  },
  primaryBtnText: {
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.bold,
    color: colors.accentText,
  },
  cancelBtn: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  cancelBtnText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: '#EF4444',
  },
});

