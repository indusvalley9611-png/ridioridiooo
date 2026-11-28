import React, { useMemo } from 'react';
import { Tabs } from 'expo-router';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, borderRadius } from '@/theme/tokens';
import { useLanguage } from '@/context/LanguageContext';
import { MotionFeedback } from '@/components/common/MotionFeedback';

export default function TabLayout() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();

  const tabBarStyle = useMemo(() => {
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
  }, [insets.bottom]);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#075D59',
        tabBarInactiveTintColor: '#64748B',
        tabBarShowLabel: true,
        tabBarStyle,
        tabBarItemStyle: styles.tabBarItem,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('find_ride'),
          tabBarLabel: ({ focused }) => (
            <Text style={[styles.tabLabelText, focused && styles.tabLabelTextActive]} numberOfLines={1}>
              {t('find_ride')}
            </Text>
          ),
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconContainer, focused && styles.iconContainerActive]}>
              <MotionFeedback active={focused} trigger={focused} testID={focused ? 'motion-active-tab' : undefined}>
              <Ionicons
                name={focused ? 'search' : 'search-outline'}
                size={20}
                color="#075D59"
              />
              </MotionFeedback>
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="publish"
        options={{
          title: t('publish_ride'),
          tabBarLabel: ({ focused }) => (
            <Text style={[styles.tabLabelText, focused && styles.tabLabelTextActive]} numberOfLines={1}>
              {t('publish_ride')}
            </Text>
          ),
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconContainer, styles.publishContainer, focused && styles.iconContainerActive]}>
              <MotionFeedback active={focused} trigger={focused} testID={focused ? 'motion-active-tab' : undefined}>
              <Ionicons
                name={focused ? 'add-circle' : 'add-circle-outline'}
                size={22}
                color={focused ? '#075D59' : '#087D72'}
              />
              </MotionFeedback>
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="rides"
        options={{
          title: t('my_rides'),
          tabBarLabel: ({ focused }) => (
            <Text style={[styles.tabLabelText, focused && styles.tabLabelTextActive]} numberOfLines={1}>
              {t('my_rides')}
            </Text>
          ),
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconContainer, focused && styles.iconContainerActive]}>
              <MotionFeedback active={focused} trigger={focused} testID={focused ? 'motion-active-tab' : undefined}>
              <MaterialCommunityIcons
                name={focused ? 'ticket' : 'ticket-outline'}
                size={20}
                color={focused ? '#075D59' : '#64748B'}
              />
              </MotionFeedback>
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('profile'),
          tabBarLabel: ({ focused }) => (
            <Text style={[styles.tabLabelText, focused && styles.tabLabelTextActive]} numberOfLines={1}>
              {t('profile')}
            </Text>
          ),
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconContainer, focused && styles.iconContainerActive]}>
              <MotionFeedback active={focused} trigger={focused} testID={focused ? 'motion-active-tab' : undefined}>
              <Ionicons
                name={focused ? 'person' : 'person-outline'}
                size={20}
                color={focused ? '#075D59' : '#64748B'}
              />
              </MotionFeedback>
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
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 2,
    textAlign: 'center',
  },
  tabLabelTextActive: {
    color: '#075D59',
    fontWeight: '800',
  },
  iconContainer: {
    width: 48,
    height: 28,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconContainerActive: {
    backgroundColor: '#BCECE2', // approved teal active pill
  },
  publishContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
  },
});
