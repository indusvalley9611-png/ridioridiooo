import React from 'react';
import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useAuth } from '@/context/AuthContext';

// Let visitors browse without a mandatory introduction or sign-in.
// Wait for persisted authentication to resolve before entering the tabs.
export default function AppEntry() {
  const { isLoading } = useAuth();
  if (isLoading) {
    return (
      <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel="Loading YANA">
        <ActivityIndicator size="small" color="#087D72" />
      </View>
    );
  }
  return <Redirect href="/(tabs)" />;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7FAFA' },
});
