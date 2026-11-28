import React from 'react';
import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useAuth } from '@/context/AuthContext';

// No mandatory introduction: signed-out users see the existing sign-in screen.
// Wait for persisted authentication before choosing the entry screen.
export default function AppEntry() {
  const { isLoading, isAuthenticated } = useAuth();
  if (isLoading) {
    return (
      <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel="Loading YANA">
        <ActivityIndicator size="small" color="#087D72" />
      </View>
    );
  }
  return <Redirect href={isAuthenticated ? "/(tabs)" : "/welcome"} />;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7FAFA' },
});
