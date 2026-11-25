import React, { useMemo } from 'react';
import { Tabs } from 'expo-router';
import { View, Text, StyleSheet, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors } from '@/theme/tokens';
import { useLanguage } from '@/context/LanguageContext';

export default function TabLayout() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const desktop = Platform.OS === 'web' && width >= 1024;

  const tabBarStyle = useMemo(() => {
    if (desktop) {
      return [styles.tabBar, { width: 192, paddingTop: 24, paddingBottom: 16, borderRightWidth: 1, borderRightColor: colors.border }];
    }
    if (Platform.OS === 'web') {
      return [
        styles.tabBar,
        {
          height: 68,
          paddingTop: 4,
          paddingBottom: 8,
        },
      ];
    }
    const safeBottom = Math.max(insets.bottom, Platform.OS === 'ios' ? 24 : 8);
    const height = Platform.OS === 'ios' ? 84 : 64 + safeBottom;
    return [
      styles.tabBar,
      {
        height,
        paddingBottom: safeBottom,
      },
    ];
  }, [insets.bottom, desktop]);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#0F172A',
        tabBarInactiveTintColor: '#64748B',
        tabBarShowLabel: true,
        tabBarStyle,
        tabBarPosition: desktop ? 'left' : 'bottom',
        tabBarItemStyle: styles.tabBarItem,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('find_ride'),
          tabBarLabel: ({ focused }) => (
            <Text style={[styles.tabLabelText, focused && styles.tabLabelTextActive]} numberOfLines={2}>
              {t('find_ride')}
            </Text>
          ),
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconContainer, focused && styles.iconContainerActive]}>
              <Ionicons
                name={focused ? 'search' : 'search-outline'}
                size={20}
                color="#0F172A"
              />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="publish"
        options={{
          title: t('publish_ride'),
          tabBarLabel: ({ focused }) => (
            <Text style={[styles.tabLabelText, focused && styles.tabLabelTextActive]} numberOfLines={2}>
              {t('publish_ride')}
            </Text>
          ),
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconContainer, styles.publishContainer, focused && styles.iconContainerActive]}>
              <Ionicons
                name={focused ? 'add-circle' : 'add-circle-outline'}
                size={22}
                color={focused ? colors.primary : colors.textSecondary}
              />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="rides"
        options={{
          title: t('my_rides'),
          tabBarLabel: ({ focused }) => (
            <Text style={[styles.tabLabelText, focused && styles.tabLabelTextActive]} numberOfLines={2}>
              {t('my_rides')}
            </Text>
          ),
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconContainer, focused && styles.iconContainerActive]}>
              <MaterialCommunityIcons
                name={focused ? 'ticket' : 'ticket-outline'}
                size={20}
                color={focused ? '#0F172A' : '#64748B'}
              />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('profile'),
          tabBarLabel: ({ focused }) => (
            <Text style={[styles.tabLabelText, focused && styles.tabLabelTextActive]} numberOfLines={2}>
              {t('profile')}
            </Text>
          ),
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconContainer, focused && styles.iconContainerActive]}>
              <Ionicons
                name={focused ? 'person' : 'person-outline'}
                size={20}
                color={focused ? '#0F172A' : '#64748B'}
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
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
  },
  tabBarItem: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 2,
  },
  tabLabelText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 2,
    textAlign: 'center',
  },
  tabLabelTextActive: {
    color: '#0F172A',
    fontWeight: '800',
  },
  iconContainer: {
    width: 44,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconContainerActive: {
    backgroundColor: colors.accent,
  },
  publishContainer: {
    backgroundColor: colors.accentSoft,
    borderRadius: 13,
  },
});
