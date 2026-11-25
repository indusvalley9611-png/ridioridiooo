import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Animated,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';

interface ProfileHeaderProps {
  displayName: string;
  displayPhone: string;
  avatarUrl?: string;
  isVerified: boolean;
  memberSince?: string;
  tripsCount?: number | null;
  rating?: number | null;
  onAvatarPress: () => void;
  onSaveName: (name: string) => Promise<boolean>;
  onAddPhonePress: () => void;
}

export function ProfileHeader({
  displayName,
  displayPhone,
  avatarUrl,
  isVerified,
  memberSince = '—',
  tripsCount = null,
  rating = null,
  onAvatarPress,
  onSaveName,
  onAddPhonePress,
}: ProfileHeaderProps) {
  // Inline editing for name
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(displayName);
  const [isSaving, setIsSaving] = useState(false);

  // Animations
  const [animatedProgress] = useState(() => new Animated.Value(0));
  const [strokeOffset, setStrokeOffset] = useState(276); // 2 * PI * 44 = 276.46
  const [fadeAnim] = useState(() => new Animated.Value(0));
  const [statsScale] = useState(() => new Animated.Value(0.95));

  // Calculate profile completion percentage
  let completionScore = 20; // Base account
  const isGuest = !displayName || displayName === 'User' || displayName === 'NEXORA User' || displayName.toLowerCase().includes('guest');
  if (!isGuest) completionScore += 25;
  if (displayPhone) completionScore += 25;
  if (avatarUrl) completionScore += 15;
  if (isVerified) completionScore += 15;
  completionScore = Math.min(100, completionScore);

  const RADIUS = 44;
  const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

  useEffect(() => {
    if (!isEditingName) {
      const timer = setTimeout(() => setNameInput(displayName), 0);
      return () => clearTimeout(timer);
    }
  }, [displayName, isEditingName]);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true,
      }),
      Animated.spring(statsScale, {
        toValue: 1,
        friction: 8,
        tension: 40,
        useNativeDriver: true,
      }),
    ]).start();

    // Animate circular progress stroke
    const targetOffset = CIRCUMFERENCE - (CIRCUMFERENCE * completionScore) / 100;
    Animated.timing(animatedProgress, {
      toValue: targetOffset,
      duration: 750,
      useNativeDriver: false,
    }).start();

    const id = animatedProgress.addListener(({ value }) => {
      setStrokeOffset(value);
    });
    return () => {
      animatedProgress.removeListener(id);
    };
  }, [completionScore, CIRCUMFERENCE, animatedProgress, fadeAnim, statsScale]);

  const handleSaveInlineName = async () => {
    if (!nameInput.trim()) return;
    setIsSaving(true);
    try {
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      const success = await onSaveName(nameInput.trim());
      if (success) {
        setIsEditingName(false);
      }
    } finally {
      setIsSaving(false);
    }
  };

  // Mask phone number: e.g. +91 9876543210 -> +91 ••••• ••210
  const formatMaskedPhone = (phone: string) => {
    if (!phone) return '';
    const cleaned = phone.trim();
    if (cleaned.length < 8) return cleaned;
    const last3 = cleaned.slice(-3);
    const prefix = cleaned.startsWith('+') ? cleaned.slice(0, 3) : '';
    return `${prefix ? prefix + ' ' : ''}••••• ••${last3}`;
  };

  const initial = displayName && displayName !== 'User'
    ? displayName.charAt(0).toUpperCase()
    : 'U';

  const avatarColors = ['#14B8A6', '#0D9488', '#0F766E', '#0284C7', '#4F46E5'];
  const bgHue = avatarColors[Math.abs(displayName.charCodeAt(0) || 0) % avatarColors.length];

  return (
    <Animated.View style={[styles.container, { opacity: fadeAnim }]}>
      {/* ── AVATAR WITH CIRCULAR COMPLETION RING ── */}
      <View style={styles.avatarSection}>
        <TouchableOpacity
          onPress={onAvatarPress}
          activeOpacity={0.85}
          style={styles.avatarTouchArea}
          accessibilityLabel="Change profile picture"
        >
          {/* SVG Ring */}
          <Svg width={102} height={102} style={styles.svgRing}>
            {/* Background track */}
            <Circle
              cx={51}
              cy={51}
              r={RADIUS}
              stroke="#E2E8F0"
              strokeWidth={4.5}
              fill="transparent"
            />
            {/* Animated progress stroke */}
            <Circle
              cx={51}
              cy={51}
              r={RADIUS}
              stroke="#14B8A6"
              strokeWidth={4.5}
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={strokeOffset}
              strokeLinecap="round"
              fill="transparent"
              rotation="-90"
              origin="51, 51"
            />
          </Svg>

          {/* Core Avatar (90px) */}
          <View style={[styles.avatarCore, { backgroundColor: bgHue }]}>
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} style={styles.avatarImage} contentFit="cover" />
            ) : (
              <Text style={styles.avatarInitial}>{initial}</Text>
            )}
          </View>

          {/* Camera Badge at bottom-right */}
          <View style={styles.cameraBadge}>
            <Ionicons name="camera" size={13} color="#FFFFFF" />
          </View>
        </TouchableOpacity>

        {/* Completion percentage pill */}
        <View style={styles.completionBadge}>
          <Text style={styles.completionText}>{completionScore}% complete</Text>
        </View>
      </View>

      {/* ── NAME & VERIFICATION ROW ── */}
      <View style={styles.nameSection}>
        {isEditingName ? (
          <View style={styles.inlineEditRow}>
            <TextInput
              style={styles.nameInput}
              value={nameInput}
              onChangeText={setNameInput}
              autoFocus
              placeholder="Your full name"
              placeholderTextColor="#94A3B8"
              onSubmitEditing={handleSaveInlineName}
            />
            <TouchableOpacity
              onPress={handleSaveInlineName}
              disabled={isSaving}
              style={styles.saveCheckBtn}
            >
              <Ionicons name="checkmark" size={18} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setNameInput(displayName);
                setIsEditingName(false);
              }}
              style={styles.cancelEditBtn}
            >
              <Ionicons name="close" size={18} color="#64748B" />
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.nameRow}>
            <Text style={styles.displayNameText} numberOfLines={1}>
              {displayName && displayName !== 'User' && displayName !== 'NEXORA User'
                ? displayName
                : 'Add your name'}
            </Text>

            {/* Verification shield icon badge */}
            <View
              style={[
                styles.verifShieldBadge,
                isVerified ? styles.shieldVerified : styles.shieldUnverified,
              ]}
            >
              <Ionicons
                name={isVerified ? 'shield-checkmark' : 'shield-outline'}
                size={14}
                color={isVerified ? '#059669' : '#D97706'}
              />
              <Text
                style={[
                  styles.shieldText,
                  { color: isVerified ? '#059669' : '#D97706' },
                ]}
              >
                {isVerified ? 'Verified' : 'Unverified'}
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => setIsEditingName(true)}
              hitSlop={8}
              style={styles.pencilBtn}
            >
              <Ionicons name="pencil-outline" size={15} color="#64748B" />
            </TouchableOpacity>
          </View>
        )}

        {/* Phone number row */}
        {displayPhone ? (
          <View style={styles.phoneRow}>
            <Ionicons name="call-outline" size={13} color="#64748B" style={{ marginRight: 4 }} />
            <Text style={styles.phoneText}>{formatMaskedPhone(displayPhone)}</Text>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.addPhoneChip}
            onPress={onAddPhonePress}
            activeOpacity={0.8}
          >
            <Ionicons name="add-circle-outline" size={14} color="#14B8A6" />
            <Text style={styles.addPhoneChipText}>Add phone number</Text>
          </TouchableOpacity>
        )}

        {/* Dynamic Trust Hint */}
        {completionScore < 100 && (
          <Text style={styles.completionHint}>
            {!avatarUrl
              ? 'Add a photo to get 3x more ride requests'
              : !isVerified
              ? 'Verify your ID to unlock instant bookings'
              : 'Your profile is nearly complete!'}
          </Text>
        )}
      </View>

      {/* ── 3 EVENLY SPACED STAT TILES ── */}
      <Animated.View style={[styles.statsRow, { transform: [{ scale: statsScale }] }]}>
        <View style={styles.statTile}>
          <Text style={styles.statTileNumber}>{tripsCount ?? '—'}</Text>
          <Text style={styles.statTileLabel}>Trips</Text>
        </View>

        <View style={styles.statTileDivider} />

        <View style={styles.statTile}>
          <View style={styles.ratingNumberRow}>
            <Ionicons name="star" size={14} color="#F59E0B" style={{ marginRight: 3 }} />
            <Text style={styles.statTileNumber}>
              {rating ? rating.toFixed(1) : '—'}
            </Text>
          </View>
          <Text style={styles.statTileLabel}>Rating</Text>
        </View>

        <View style={styles.statTileDivider} />

        <View style={styles.statTile}>
          <Text style={styles.statTileNumber}>{memberSince}</Text>
          <Text style={styles.statTileLabel}>Member Since</Text>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 16,
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 14,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  avatarSection: {
    alignItems: 'center',
    position: 'relative',
  },
  avatarTouchArea: {
    width: 102,
    height: 102,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  svgRing: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  avatarCore: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: '#14B8A6',
  },
  avatarImage: {
    width: 84,
    height: 84,
    borderRadius: 42,
  },
  avatarInitial: {
    fontSize: 34,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.5,
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#0F172A',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 3,
  },
  completionBadge: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#CCFBF1',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginTop: 8,
  },
  completionText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0D9488',
    letterSpacing: 0.2,
  },
  nameSection: {
    alignItems: 'center',
    marginTop: 8,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  displayNameText: {
    fontSize: 19,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  verifShieldBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 10,
  },
  shieldVerified: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  shieldUnverified: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  shieldText: {
    fontSize: 11,
    fontWeight: '600',
  },
  pencilBtn: {
    padding: 4,
  },
  inlineEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: '100%',
    justifyContent: 'center',
  },
  nameInput: {
    fontSize: 16,
    fontWeight: '600',
    color: '#0F172A',
    borderBottomWidth: 2,
    borderBottomColor: '#14B8A6',
    paddingVertical: 4,
    paddingHorizontal: 8,
    minWidth: 160,
    textAlign: 'center',
  },
  saveCheckBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#14B8A6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelEditBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  phoneText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '500',
  },
  addPhoneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#CCFBF1',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 6,
  },
  addPhoneChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0D9488',
  },
  completionHint: {
    fontSize: 11.5,
    color: '#94A3B8',
    marginTop: 6,
    textAlign: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  statTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingNumberRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statTileNumber: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  statTileLabel: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
    marginTop: 2,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  statTileDivider: {
    width: 1,
    height: 24,
    backgroundColor: '#E2E8F0',
  },
});
