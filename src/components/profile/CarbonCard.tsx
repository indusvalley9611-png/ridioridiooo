import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface CarbonCardProps {
  co2SavedKg?: number;
  tripsShared?: number;
  onPressBadges: () => void;
}

export function CarbonCard({
  co2SavedKg = 14.5,
  tripsShared = 3,
  onPressBadges,
}: CarbonCardProps) {
  const nextMilestoneTrips = 5;
  const tripsNeeded = Math.max(0, nextMilestoneTrips - tripsShared);
  const progressPercent = Math.min(100, Math.round((tripsShared / nextMilestoneTrips) * 100));

  return (
    <TouchableOpacity
      style={styles.container}
      onPress={onPressBadges}
      activeOpacity={0.88}
      accessibilityLabel="View carbon savings and badges"
    >
      {/* ── CARD HEADER ── */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <View style={styles.leafIconBadge}>
            <Ionicons name="leaf" size={19} color="#059669" />
          </View>
          <View>
            <Text style={styles.title}>Carbon Savings</Text>
            <Text style={styles.subtitle}>Impact on city air quality</Text>
          </View>
        </View>

        <View style={styles.viewBadgesBtn}>
          <Text style={styles.viewBadgesText}>Badges</Text>
          <Ionicons name="chevron-forward" size={13} color="#059669" />
        </View>
      </View>

      {/* ── METRICS TILES ── */}
      <View style={styles.metricsRow}>
        <View style={styles.metricItem}>
          <Text style={styles.metricValue}>{co2SavedKg.toFixed(1)} kg</Text>
          <Text style={styles.metricLabel}>CO₂ Prevented</Text>
        </View>
        <View style={styles.metricDivider} />
        <View style={styles.metricItem}>
          <Text style={styles.metricValue}>{tripsShared}</Text>
          <Text style={styles.metricLabel}>Shared Rides</Text>
        </View>
        <View style={styles.metricDivider} />
        <View style={styles.metricItem}>
          <Text style={styles.metricValue}>Level 1</Text>
          <Text style={styles.metricLabel}>Eco Commuter</Text>
        </View>
      </View>

      {/* ── PROGRESS TOWARDS NEXT BADGE ── */}
      <View style={styles.progressContainer}>
        <View style={styles.progressLabelRow}>
          <Text style={styles.progressHint}>
            {tripsNeeded > 0
              ? `${tripsNeeded} more shared trips to earn Green Commuter`
              : 'Green Commuter badge unlocked!'}
          </Text>
          <Text style={styles.progressPct}>{progressPercent}%</Text>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progressPercent}%` }]} />
        </View>
      </View>

      {/* ── MINI BADGES ROW (locked badges at 40% opacity) ── */}
      <View style={styles.badgesRow}>
        <View style={[styles.badgePill, styles.badgeUnlocked]}>
          <Ionicons name="leaf-outline" size={13} color="#059669" />
          <Text style={styles.badgeTextUnlocked}>Eco Starter</Text>
        </View>

        <View style={[styles.badgePill, styles.badgeLocked]}>
          <Ionicons name="bicycle-outline" size={13} color="#94A3B8" />
          <Text style={styles.badgeTextLocked}>Green Commuter</Text>
        </View>

        <View style={[styles.badgePill, styles.badgeLocked]}>
          <Ionicons name="planet-outline" size={13} color="#94A3B8" />
          <Text style={styles.badgeTextLocked}>Climate Hero</Text>
        </View>
      </View>
    </TouchableOpacity>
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  leafIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#ECFDF5',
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
  viewBadgesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  viewBadgesText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#059669',
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 10,
    marginBottom: 12,
  },
  metricItem: {
    flex: 1,
    alignItems: 'center',
  },
  metricValue: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  metricLabel: {
    fontSize: 10.5,
    color: '#64748B',
    fontWeight: '500',
    marginTop: 2,
  },
  metricDivider: {
    width: 1,
    height: 20,
    backgroundColor: '#E2E8F0',
  },
  progressContainer: {
    marginBottom: 12,
  },
  progressLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  progressHint: {
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '500',
    flex: 1,
    paddingRight: 6,
  },
  progressPct: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#059669',
  },
  progressTrack: {
    height: 6,
    backgroundColor: '#F1F5F9',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#10B981',
    borderRadius: 3,
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 10,
  },
  badgeUnlocked: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  badgeTextUnlocked: {
    fontSize: 11,
    fontWeight: '600',
    color: '#059669',
  },
  badgeLocked: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    opacity: 0.45,
  },
  badgeTextLocked: {
    fontSize: 11,
    fontWeight: '500',
    color: '#64748B',
  },
});
