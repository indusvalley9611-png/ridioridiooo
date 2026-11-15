import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { TripProvider } from '@/context/TripContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';

export default function RootLayout() {
  // Mobile Web Dynamic Viewport Height & Safe Area Fix
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
      // 1. Ensure viewport-fit=cover so mobile browsers handle safe area bottom
      let meta = document.querySelector('meta[name="viewport"]') as HTMLMetaElement | null;
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'viewport';
        document.head.appendChild(meta);
      }
      meta.content = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';

      // 2. Inject global mobile viewport height reset to prevent bottom overflow/cutoff
      const styleId = 'nexora-global-mobile-viewport-reset';
      let styleTag = document.getElementById(styleId) as HTMLStyleElement | null;
      if (!styleTag) {
        styleTag = document.createElement('style');
        styleTag.id = styleId;
        styleTag.textContent = `
          :root {
            --app-height: 100dvh;
          }
          html {
            height: 100%;
            height: 100dvh;
            height: -webkit-fill-available;
            overflow: hidden;
            -webkit-text-size-adjust: 100%;
          }
          body {
            height: 100%;
            height: 100dvh;
            height: -webkit-fill-available;
            min-height: 100dvh;
            min-height: -webkit-fill-available;
            max-height: 100dvh;
            max-height: -webkit-fill-available;
            margin: 0;
            padding: 0;
            overflow: hidden;
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            width: 100%;
            touch-action: manipulation;
          }
          #root {
            height: 100% !important;
            height: 100dvh !important;
            height: -webkit-fill-available !important;
            min-height: 100dvh !important;
            max-height: 100dvh !important;
            width: 100% !important;
            display: flex !important;
            flex-direction: column !important;
            overflow: hidden !important;
          }
        `;
        document.head.appendChild(styleTag);
      }

      // 3. Dynamic height synchronization with window & visualViewport
      const updateViewportHeight = () => {
        const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        document.documentElement.style.setProperty('--app-height', `${h}px`);
        document.documentElement.style.height = `${h}px`;
        document.body.style.height = `${h}px`;
        const root = document.getElementById('root');
        if (root) {
          root.style.height = `${h}px`;
          root.style.maxHeight = `${h}px`;
        }
      };

      window.addEventListener('resize', updateViewportHeight);
      window.addEventListener('orientationchange', updateViewportHeight);
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', updateViewportHeight);
      }
      updateViewportHeight();

      return () => {
        window.removeEventListener('resize', updateViewportHeight);
        window.removeEventListener('orientationchange', updateViewportHeight);
        if (window.visualViewport) {
          window.visualViewport.removeEventListener('resize', updateViewportHeight);
        }
      };
    }
  }, []);

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <LanguageProvider>
          <TripProvider>
            <StatusBar style="auto" />
            <Stack
              screenOptions={{
                headerShown: false,
                animation: 'fade',
                contentStyle: { backgroundColor: '#101828' },
              }}
            >
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="onboarding" options={{ headerShown: false, animation: 'slide_from_right' }} />
              <Stack.Screen name="welcome" options={{ headerShown: false, animation: 'slide_from_right' }} />
              <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: 'fade' }} />
              <Stack.Screen name="location-search" options={{ headerShown: false, animation: 'slide_from_bottom' }} />
              <Stack.Screen name="ride-review" options={{ headerShown: false, animation: 'slide_from_right' }} />
              <Stack.Screen name="ride-status" options={{ headerShown: false, animation: 'slide_from_right' }} />
              <Stack.Screen name="carpool-results" options={{ headerShown: false, animation: 'slide_from_right' }} />
              <Stack.Screen name="carpool-detail" options={{ headerShown: false, animation: 'slide_from_right' }} />
              <Stack.Screen name="carpool-ticket" options={{ headerShown: false, animation: 'slide_from_bottom' }} />
              <Stack.Screen name="chat" options={{ headerShown: false, animation: 'slide_from_right' }} />
            </Stack>
          </TripProvider>
        </LanguageProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
