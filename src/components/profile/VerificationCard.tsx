import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

interface StepItem {
  id: 'phone' | 'dl' | 'aadhaar';
  title: string;
  reason: string;
  status: 'done' | 'pending' | 'in_review';
}

interface VerificationCardProps {
  country: 'IN' | 'FR';
  hasPhone: boolean;
  hasDl: boolean;
  hasAadhaar: boolean;
  onStartStep: (stepId: 'phone' | 'dl' | 'aadhaar') => void;
  onOpenTrustInfo: () => void;
}

export function VerificationCard({
  country,
  hasPhone,
  hasDl,
  hasAadhaar,
  onStartStep,
  onOpenTrustInfo,
}: VerificationCardProps) {
  const [collapsed, setCollapsed] = useState(false);

  const fr = country === 'FR';
  const steps: StepItem[] = [
    {
      id: 'phone',
      title: fr ? 'Numéro de téléphone' : 'Phone Number',
      reason: fr ? 'Utilisé pour la connexion' : 'Used for phone sign-in',
      status: hasPhone ? 'done' : 'pending',
    },
    {
      id: 'dl',
      title: fr ? 'Permis de conduire' : 'Driving Licence',
      reason: fr ? 'Requis pour proposer des trajets' : 'Required to offer rides & verify identity',
      status: hasDl ? 'done' : 'pending',
    },
    {
      id: 'aadhaar',
      title: fr ? 'Pièce d’identité' : 'Government Aadhaar / ID',
      reason: fr ? 'CNI, passeport ou titre de séjour accepté' : 'Used during identity review',
      status: hasAadhaar ? 'done' : 'pending',
    },
  ];

  const completedCount = steps.filter((s) => s.status === 'done').length;
  const isAllComplete = completedCount === 3;

  const handleStepPress = (id: 'phone' | 'dl' | 'aadhaar') => {
    if (Platform.OS !== 'web') {
      Haptics.selectionAsync().catch(() => {});
    }
    onStartStep(id);
  };

  // If fully verified and collapsed, show a sleek verified chip banner
  if (isAllComplete && collapsed) {
    return (
      <TouchableOpacity
        style={styles.completedChipBanner}
        onPress={() => setCollapsed(false)}
        activeOpacity={0.8}
      >
        <View style={styles.completedLeft}>
          <Ionicons name="shield-checkmark" size={18} color="#059669" />
          <Text style={styles.completedBannerTitle}>{fr ? 'Identité vérifiée' : 'Identity Fully Verified'}</Text>
        </View>
        <Ionicons name="chevron-down" size={16} color="#059669" />
      </TouchableOpacity>
    );
  }

  return (
    <View style={styles.container}>
      {/* ── CARD HEADER ── */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <View style={styles.titleIconBadge}>
            <Ionicons
              name={isAllComplete ? 'shield-checkmark' : 'shield'}
              size={18}
              color={isAllComplete ? '#059669' : '#0D9488'}
            />
          </View>
          <View>
            <Text style={styles.title}>
              {fr ? (isAllComplete ? 'Vérification terminée' : 'Faire vérifier mon profil') : (isAllComplete ? 'Verification Completed' : 'Get Verified')}
            </Text>
            <Text style={styles.subtitle}>
              {fr ? `${completedCount} étapes vérifiées sur 3` : `${completedCount} of 3 steps verified`}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          onPress={onOpenTrustInfo}
          hitSlop={8}
          style={styles.trustInfoBtn}
          accessibilityLabel={fr ? "Pourquoi vérifier votre identité ?" : "Why we ask for verification"}
        >
          <Ionicons name="information-circle-outline" size={18} color="#64748B" />
        </TouchableOpacity>
      </View>

      {/* ── PROGRESS BAR (0/3) ── */}
      <View style={styles.progressTrack}>
        <View
          style={[
            styles.progressFill,
            { width: `${(completedCount / 3) * 100}%` },
            isAllComplete && { backgroundColor: '#10B981' },
          ]}
        />
      </View>

      {/* ── STEPPER LIST ── */}
      <View style={styles.stepList}>
        {steps.map((step, idx) => {
          const isDone = step.status === 'done';
          return (
            <TouchableOpacity
              key={step.id}
              style={[
                styles.stepRow,
                idx === steps.length - 1 && { borderBottomWidth: 0 },
              ]}
              onPress={() => handleStepPress(step.id)}
              activeOpacity={0.7}
            >
              {/* Step indicator circle */}
              <View
                style={[
                  styles.stepStatusCircle,
                  isDone ? styles.stepCircleDone : styles.stepCirclePending,
                ]}
              >
                {isDone ? (
                  <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                ) : (
                  <Text style={styles.stepIndexText}>{idx + 1}</Text>
                )}
              </View>

              {/* Text Info */}
              <View style={styles.stepInfo}>
                <Text style={[styles.stepTitle, isDone && styles.stepTitleDone]}>
                  {step.title}
                </Text>
                <Text style={styles.stepReason}>{step.reason}</Text>
              </View>

              {/* Action / Status */}
              {isDone ? (
                <View style={styles.donePill}>
                  <Ionicons name="checkmark-done" size={14} color="#059669" />
                  <Text style={styles.donePillText}>{fr ? 'Validé' : 'Done'}</Text>
                </View>
              ) : (
                <View style={styles.startBtnPill}>
                  <Text style={styles.startBtnText}>{fr ? 'Commencer' : 'Start'}</Text>
                  <Ionicons name="chevron-forward" size={13} color="#0D9488" />
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* ── FOOTER TRUST NOTE ── */}
      <TouchableOpacity
        style={styles.trustFooter}
        onPress={onOpenTrustInfo}
        activeOpacity={0.7}
      >
        <Ionicons name="lock-closed" size={13} color="#64748B" />
        <Text style={styles.trustFooterText}>
          {fr ? 'Confidentialité des pièces d’identité' : 'Learn about identity document privacy'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 14,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  completedChipBanner: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginHorizontal: 16,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  completedLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  completedBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#065F46',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  titleIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#F0FDFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
    marginTop: 1,
  },
  trustInfoBtn: {
    padding: 6,
  },
  progressTrack: {
    height: 6,
    backgroundColor: '#F1F5F9',
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 12,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#14B8A6',
    borderRadius: 3,
  },
  stepList: {
    marginTop: 4,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  stepStatusCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  stepCircleDone: {
    backgroundColor: '#10B981',
  },
  stepCirclePending: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
  },
  stepIndexText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  stepInfo: {
    flex: 1,
    paddingRight: 8,
  },
  stepTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  stepTitleDone: {
    color: '#334155',
  },
  stepReason: {
    fontSize: 11.5,
    color: '#94A3B8',
    marginTop: 2,
  },
  donePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  donePillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#059669',
  },
  startBtnPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#CCFBF1',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  startBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0D9488',
  },
  trustFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F8FAFC',
    marginTop: 4,
  },
  trustFooterText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
  },
});
