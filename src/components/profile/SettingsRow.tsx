import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface SettingsRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  iconBg?: string;
  iconColor?: string;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  rightElement?: React.ReactNode;
  showChevron?: boolean;
  hasSwitch?: boolean;
  switchValue?: boolean;
  onSwitchChange?: (val: boolean) => void;
  hasWarningDot?: boolean;
  isDestructive?: boolean;
}

export function SettingsRow({
  icon,
  iconBg = '#F1F5F9',
  iconColor = '#475569',
  title,
  subtitle,
  onPress,
  rightElement,
  showChevron = true,
  hasSwitch = false,
  switchValue = false,
  onSwitchChange,
  hasWarningDot = false,
  isDestructive = false,
}: SettingsRowProps) {
  const content = (
    <View style={styles.container}>
      {/* ── TINTED ROUNDED SQUARE ICON TILE ── */}
      <View style={[styles.iconTile, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={20} color={iconColor} />
        {hasWarningDot && <View style={styles.warningDot} />}
      </View>

      {/* ── TITLE & STATE-AWARE SUBTITLE ── */}
      <View style={styles.textContainer}>
        <View style={styles.titleRow}>
          <Text
            style={[
              styles.title,
              isDestructive && { color: '#EF4444' },
            ]}
            numberOfLines={2}
          >
            {title}
          </Text>
        </View>
        {subtitle ? (
          <Text
            style={[
              styles.subtitle,
              isDestructive && { color: '#F87171' },
            ]}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>

      {/* ── RIGHT TRAILING ELEMENT ── */}
      <View style={styles.rightContainer}>
        {rightElement}

        {hasSwitch && (
          <Switch
            value={switchValue}
            accessibilityLabel={title}
            onValueChange={onSwitchChange}
            trackColor={{ false: '#E2E8F0', true: '#14B8A6' }}
            thumbColor="#FFFFFF"
            style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
          />
        )}

        {showChevron && !hasSwitch && !!onPress && (
          <Ionicons name="chevron-forward" size={17} color="#94A3B8" />
        )}
      </View>
    </View>
  );

  if (hasSwitch) {
    return <View style={styles.touchableWrapper}>{content}</View>;
  }

  return (
    <TouchableOpacity
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      onPress={onPress}
      activeOpacity={0.7}
      style={styles.touchableWrapper}
    >
      {content}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  touchableWrapper: {
    minHeight: 56,
    justifyContent: 'center',
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  iconTile: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginRight: 12,
  },
  warningDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  textContainer: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0F172A',
    letterSpacing: -0.15,
  },
  subtitle: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 2,
  },
  rightContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
