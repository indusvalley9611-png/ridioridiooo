import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, type StyleProp, type ViewStyle } from 'react-native';

export function useSystemReducedMotion(): boolean {
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      const update = () => setReduce(query.matches);
      update();
      if (typeof query.addEventListener === 'function') {
        query.addEventListener('change', update);
        return () => query.removeEventListener('change', update);
      }
      if (typeof query.addListener === 'function') {
        query.addListener(update);
        return () => query.removeListener(update);
      }
      return;
    }
    let mounted = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      changed = true;
      if (mounted) setReduce(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (mounted && !changed) setReduce(value);
    }).catch(() => {});
    return () => { mounted = false; subscription.remove(); };
  }, []);
  return reduce;
}

const ReducedMotionContext = createContext(true);
export const ReducedMotionProvider = ReducedMotionContext.Provider;
export function useReducedMotionPreference() { return useContext(ReducedMotionContext); }

type Props = {
  children: React.ReactNode;
  kind?: 'entrance' | 'selection' | 'swap';
  trigger?: number | string | boolean;
  active?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

// One-shot transform/opacity only. No loops, timers or navigation delay.
export function MotionFeedback({ children, kind = 'selection', trigger = 0, active = true, style, testID }: Props) {
  const reduce = useContext(ReducedMotionContext);
  const [progress] = useState(() => new Animated.Value(1));
  const previous = useRef<{ trigger: Props['trigger']; active: boolean } | null>(null);

  useEffect(() => {
    if (reduce) {
      previous.current = null;
      progress.stopAnimation();
      progress.setValue(1);
      return;
    }
    const last = previous.current;
    previous.current = { trigger, active };
    const shouldAnimate = active && (kind === 'entrance' ? !last : !!last && (!last.active || last.trigger !== trigger));
    progress.stopAnimation();
    progress.setValue(1);
    if (!shouldAnimate) return;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: kind === 'entrance' ? 220 : 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    animation.start();
    return () => { animation.stop(); progress.setValue(1); };
  }, [reduce, progress, kind, trigger, active]);

  const transform = kind === 'swap'
    ? [{ rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }]
    : [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [kind === 'entrance' ? 0.97 : 0.9, 1] }) }];
  const opacity = kind === 'entrance' ? progress.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) : 1;
  return <Animated.View testID={testID} style={[style, reduce ? undefined : { transform, opacity }]}>{children}</Animated.View>;
}
