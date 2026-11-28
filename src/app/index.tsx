import React from 'react';
import { Redirect } from 'expo-router';
import { BrandedLoading } from '@/components/common/PremiumLoading';
import { useAuth } from '@/context/AuthContext';

// No mandatory introduction: signed-out users see the existing sign-in screen.
// Wait for persisted authentication before choosing the entry screen.
export default function AppEntry() {
  const { isLoading, isAuthenticated } = useAuth();
  if (isLoading) {
    return <BrandedLoading label="Getting YANA ready" />;
  }
  return <Redirect href={isAuthenticated ? "/(tabs)" : "/welcome"} />;
}

