import React, { useMemo } from 'react';
import { Tabs } from 'expo-router';
import { View, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, typography, borderRadius } from '@/theme/tokens';
import { useLanguage } from '@/context/LanguageContext';

export default function TabLayout() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();

  const tabBarStyle = useMemo(() => {
    if (Platform.OS === 'web') {
      return [
        styles.tabBar,
        {
          height: 86,
          paddingTop: 6,
          paddingBottom: 28,
        },
      ];
    }
    const safeBottom = Math.max(insets.bottom, Platform.OS === 'ios' ? 28 : 16);
    const height = Platform.OS === 'ios' ? 88 : 72 + safeBottom;
    return [
      styles.tabBar,
      {
        height,
        paddingBottom: safeBottom,
      },
    ];
  }, [insets.bottom]);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarStyle,
        tabBarLabelStyle: styles.tabBarLabel,
        tabBarItemStyle: styles.tabBarItem,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('find_ride'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconContainer, focused && styles.iconContainerActive]}>
              <Ionicons
                name={focused ? 'search' : 'search-outline'}
                size={21}
                color={focused ? colors.primary : String(color || colors.textTertiary)}
              />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="publish"
        options={{
          title: t('publish_ride'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconContainer, styles.publishContainer, focused && styles.iconContainerActive]}>
              <Ionicons
                name={focused ? 'add-circle' : 'add-circle-outline'}
                size={23}
                color={focused ? colors.primary : '#0284C7'}
              />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="rides"
        options={{
          title: t('my_rides'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconContainer, focused && styles.iconContainerActive]}>
              <MaterialCommunityIcons
                name={focused ? 'ticket' : 'ticket-outline'}
                size={21}
                color={focused ? colors.primary : String(color || colors.textTertiary)}
              />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('profile'),
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconContainer, focused && styles.iconContainerActive]}>
              <Ionicons
                name={focused ? 'person' : 'person-outline'}
                size={22}
                color={focused ? colors.primary : String(color || colors.textTertiary)}
              />
            </View>
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
  },
  tabBarLabel: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
    marginBottom: 0,
    lineHeight: 14,
  },
  tabBarItem: {
    paddingTop: 6,
    paddingBottom: 16,
    justifyContent: 'flex-start',
    alignItems: 'center',
  },
  iconContainer: {
    width: 36,
    height: 26,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: borderRadius.md,
  },
  iconContainerActive: {
    backgroundColor: colors.accent,
  },
  publishContainer: {
    backgroundColor: '#EFF6FF',
    borderRadius: borderRadius.lg,
  },
});
