import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack, useSegments, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { TripProvider } from '@/context/TripContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { ReducedMotionProvider, useSystemReducedMotion } from '@/components/common/MotionFeedback';

function RouteGuard({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    const firstSegment = segments[0] as string | undefined;
    // Public routes that anyone can view
    const isPublicLanding =
      !firstSegment ||
      firstSegment === 'index' ||
      firstSegment === 'onboarding' ||
      firstSegment === 'welcome' ||
      firstSegment === 'location-search' ||
      firstSegment === 'carpool-results' ||
      firstSegment === 'support' ||
      firstSegment === 'privacy-policy' ||
      firstSegment === 'terms-of-service';

    // Tabs are fully explorable by guests without bounce-back loops.
    // Each tab provides contextual guest-friendly state and sign-in prompts.
    const isTabs = firstSegment === '(tabs)';

    // Deep private actions that strictly require an authenticated account
    const isProtectedDeepRoute =
      !isPublicLanding &&
      !isTabs &&
      (firstSegment === 'carpool-ticket' ||
        firstSegment === 'driver-verification' ||
        firstSegment === 'ride-status' ||
        firstSegment === 'chat');

    if (!isAuthenticated && isProtectedDeepRoute) {
      router.replace({
        pathname: '/welcome',
        params: { redirect: `/${segments.join('/')}` },
      });
    }
  }, [isAuthenticated, isLoading, segments, router]);

  return <>{children}</>;
}

export default function RootLayout() {
  const reduceMotion = useSystemReducedMotion();
  // Mobile Web Dynamic Viewport Height & Safe Area Fix
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
      let meta = document.querySelector('meta[name="viewport"]') as HTMLMetaElement | null;
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'viewport';
        document.head.appendChild(meta);
      }
      meta.content = 'width=device-width, initial-scale=1.0, viewport-fit=cover';

      const styleId = 'nexora-global-mobile-viewport-reset';
      let styleTag = document.getElementById(styleId) as HTMLStyleElement | null;
      if (!styleTag) {
        styleTag = document.createElement('style');
        styleTag.id = styleId;
        styleTag.textContent = `
          /* Keep keyboard focus clear, without an inner rectangular box.
             Standalone editable fields retain a rounded focus indicator. */
          :where(select, button, [role="button"], a, [role="radio"], [role="checkbox"]):focus-visible {
            outline: 2px solid #0284C7 !important;
            outline-offset: 2px !important;
          }
          :where(input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea):focus {
            outline: 2px solid #087D72 !important;
            outline-offset: -2px !important;
            border-radius: 8px !important;
          }
          @supports selector(:has(*)) {
            [data-testid="rounded-input-shell"]:has(:where(input, textarea):focus) {
              outline: 2px solid #087D72 !important;
              outline-offset: -2px !important;
            }
            [data-testid="rounded-input-shell"]:has(:where(input, textarea):focus) :where(input, textarea):focus {
              outline: none !important;
            }
          }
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
    <ReducedMotionProvider value={reduceMotion}>
    <SafeAreaProvider>
      <ErrorBoundary>
        <AuthProvider>
          <LanguageProvider>
            <TripProvider>
              <StatusBar style="auto" />
              <RouteGuard>
                <Stack
                  screenOptions={{
                    headerShown: false,
                    animation: reduceMotion ? 'none' : 'fade',
                    contentStyle: { backgroundColor: '#101828' },
                  }}
                >
                  <Stack.Screen name="index" options={{ headerShown: false }} />
                  <Stack.Screen name="onboarding" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right' }} />
                  <Stack.Screen name="welcome" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right' }} />
                  <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'fade' }} />
                  <Stack.Screen name="location-search" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_bottom' }} />
                  <Stack.Screen name="ride-review" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right' }} />
                  <Stack.Screen name="ride-status" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right' }} />
                  <Stack.Screen name="driver-verification" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right' }} />
                  <Stack.Screen name="admin/drivers" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right' }} />
                  <Stack.Screen name="admin/terms" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right' }} />
                  <Stack.Screen name="carpool-results" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right' }} />
                  <Stack.Screen name="carpool-detail" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right' }} />
                  <Stack.Screen name="carpool-ticket" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_bottom' }} />
                  <Stack.Screen name="support" options={{ headerShown: false }} />
                  <Stack.Screen name="privacy-policy" options={{ headerShown: false }} />
                  <Stack.Screen name="terms-of-service" options={{ headerShown: false }} />
                  <Stack.Screen name="chat" options={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right' }} />
                </Stack>
              </RouteGuard>
            </TripProvider>
          </LanguageProvider>
        </AuthProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
    </ReducedMotionProvider>
  );
}

