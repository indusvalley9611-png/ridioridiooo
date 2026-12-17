import React, { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { BrandLogo } from './BrandLogo';
import { useReducedMotionPreference } from './MotionFeedback';

// Indeterminate animation runs only while a real request is pending.
export function LoadingRing({ color = '#075D59', size = 22 }: { color?: string; size?: number }) {
  const reduce = useReducedMotionPreference();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    progress.setValue(0);
    if (reduce) return;
    const loop = Animated.loop(Animated.timing(progress, {
      toValue: 1, duration: 1500, easing: Easing.linear,
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    }));
    loop.start();
    return () => { loop.stop(); progress.setValue(0); };
  }, [reduce, progress]);
  const rotation = progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const lift = progress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, -2, 0],
    easing: Easing.inOut(Easing.sin),
  });
  return (
    <Animated.View
      testID="yana-loading-ring-shell"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.ring,
        { width: size, height: size, borderRadius: size / 2, borderColor: color },
        reduce ? undefined : { transform: [{ translateY: lift }] },
      ]}
    >
      <Animated.View testID="yana-loading-ring" style={[{ position: 'absolute',
        top: -2, left: -2, right: -2, bottom: -2, borderRadius: size / 2, borderWidth: 2,
        borderColor: 'transparent', borderTopColor: '#9EE3D9', borderRightColor: '#9EE3D9',
      }, reduce ? undefined : { transform: [{ rotate: rotation }] }]} />
    </Animated.View>
  );
}

export function BrandedLoading({ label = 'Getting things ready' }: { label?: string }) {
  return (
    <View style={styles.screen} accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }} testID="yana-branded-loading">
      <BrandLogo variant="light" size="md" showTagline={false} />
      <LoadingRing size={26} />
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

// One subtle opacity pulse, preserving the card shapes and layout.
export function LoadingPlaceholderGroup({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotionPreference();
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    opacity.setValue(1);
    if (reduce) return;
    const options = { duration: 800, easing: Easing.inOut(Easing.sin), useNativeDriver: Platform.OS !== 'web', isInteraction: false };
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { ...options, toValue: 0.72 }),
      Animated.timing(opacity, { ...options, toValue: 1 }),
    ]));
    animation.start();
    return () => { animation.stop(); opacity.setValue(1); };
  }, [reduce, opacity]);
  return <Animated.View testID="yana-loading-placeholders" accessible={false} importantForAccessibility="no-hide-descendants" style={reduce ? undefined : { opacity }}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  ring: { borderWidth: 2, opacity: 0.85 },
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, backgroundColor: '#F3F7F6' },
  label: { color: '#526174', fontSize: 14, fontWeight: '500', textAlign: 'center' },
});
