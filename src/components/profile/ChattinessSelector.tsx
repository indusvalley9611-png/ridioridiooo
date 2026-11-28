import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { ChattinessLevel } from '@/models/carpool';

interface ChattinessSelectorProps {
  level: ChattinessLevel;
  onChange: (level: ChattinessLevel) => void;
}

const OPTIONS: {
  id: ChattinessLevel;
  label: string;
  sub: string;
  icon: keyof typeof Ionicons.glyphMap;
  bubbleCount: number;
  description: string;
}[] = [
  {
    id: 'Bla',
    label: 'Bla',
    sub: 'Quiet',
    icon: 'volume-mute-outline',
    bubbleCount: 1,
    description: 'Prefer a peaceful ride',
  },
  {
    id: 'BlaBla',
    label: 'BlaBla',
    sub: 'Chatty',
    icon: 'chatbubble-outline',
    bubbleCount: 2,
    description: 'Happy to talk now and then',
  },
  {
    id: 'BlaBlaBla',
    label: 'BlaBlaBla',
    sub: 'Talkative',
    icon: 'chatbubbles-outline',
    bubbleCount: 3,
    description: "Let's chat the whole way!",
  },
];

export function ChattinessSelector({ level, onChange }: ChattinessSelectorProps) {
  const selectedIndex = OPTIONS.findIndex((o) => o.id === level);
  const [slideAnim] = useState(() => new Animated.Value(selectedIndex >= 0 ? selectedIndex : 1));

  useEffect(() => {
    const idx = OPTIONS.findIndex((o) => o.id === level);
    if (idx >= 0) {
      Animated.spring(slideAnim, {
        toValue: idx,
        friction: 7,
        tension: 50,
        useNativeDriver: false,
      }).start();
    }
  }, [level, slideAnim]);

  const handleSelect = (newLevel: ChattinessLevel) => {
    if (newLevel === level) return;
    if (Platform.OS !== 'web') {
      Haptics.selectionAsync().catch(() => {});
    } else if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(10);
      } catch {}
    }
    onChange(newLevel);
  };

  const currentOption = OPTIONS[selectedIndex >= 0 ? selectedIndex : 1];

  // Calculate slide left interpolation (approximate 33.3% per segment)
  const leftPercent = slideAnim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: ['1%', '34.3%', '67.6%'],
  });

  return (
    <View style={styles.container}>
      {/* ── CARD HEADER ── */}
      <View style={styles.header}>
        <View style={styles.iconBadge}>
          <Ionicons name="chatbubbles" size={18} color="#0D9488" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>How chatty are you on rides?</Text>
          <Text style={styles.liveDescription}>{currentOption.description}</Text>
        </View>
      </View>

      {/* ── 3-SEGMENT TRACK WITH SLIDING PILL ── */}
      <View style={styles.segmentedControl} accessibilityRole="radiogroup" accessibilityLabel="Ride conversation preference">
        {/* Animated sliding background pill */}
        <Animated.View style={[styles.slidingPill, { left: leftPercent }]} />

        {OPTIONS.map((opt) => {
          const isSelected = opt.id === level;
          return (
            <TouchableOpacity
              key={opt.id}
              style={styles.segmentBtn}
              onPress={() => handleSelect(opt.id)}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSelected }}
              aria-checked={isSelected}
              accessibilityLabel={`${opt.label} - ${opt.sub}`}
            >
              <View style={styles.segmentIconRow}>
                <Ionicons
                  name={opt.icon}
                  size={16}
                  color={isSelected ? '#0F172A' : '#64748B'}
                />
                {/* Speech bubbles indicator */}
                <View style={styles.miniBubblesRow}>
                  {Array.from({ length: opt.bubbleCount }).map((_, i) => (
                    <View
                      key={i}
                      style={[
                        styles.miniDot,
                        isSelected ? styles.miniDotSelected : styles.miniDotNormal,
                      ]}
                    />
                  ))}
                </View>
              </View>

              <Text
                style={[
                  styles.segmentLabel,
                  isSelected && styles.segmentLabelSelected,
                ]}
              >
                {opt.label}
              </Text>
              <Text
                style={[
                  styles.segmentSub,
                  isSelected && styles.segmentSubSelected,
                ]}
              >
                {opt.sub}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#F0FDFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  liveDescription: {
    fontSize: 12,
    color: '#08756C',
    fontWeight: '600',
    marginTop: 2,
  },
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 16,
    padding: 4,
    position: 'relative',
    height: 72,
    alignItems: 'center',
  },
  slidingPill: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    width: '31.3%',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
    elevation: 3,
  },
  segmentBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
    height: '100%',
  },
  segmentIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  miniBubblesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1.5,
  },
  miniDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  miniDotSelected: {
    backgroundColor: '#0F172A',
  },
  miniDotNormal: {
    backgroundColor: '#94A3B8',
  },
  segmentLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#526174',
    marginTop: 3,
  },
  segmentLabelSelected: {
    color: '#0F172A',
  },
  segmentSub: {
    fontSize: 10.5,
    color: '#526174',
    fontWeight: '500',
    marginTop: 1,
  },
  segmentSubSelected: {
    color: '#08756C',
    fontWeight: '600',
  },
});
