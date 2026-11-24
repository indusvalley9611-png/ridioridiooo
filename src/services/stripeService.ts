/**
 * NEXORA RIDE — Stripe Payments Service (France Market Only).
 *
 * Implements client-side Stripe integrations:
 * - Payment confirmation with backend service role
 * - Hosted Stripe Checkout & Apple Pay / Google Pay via WebBrowser
 * - Fallback direct PaymentIntent confirmation for test environments
 */

import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabaseClient';

const DEFAULT_STRIPE_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
  'pk_test_51UelHf2Rs7lyO9GE31KXpdoqtFSHxmksU1XqChvyYbYEeWy8jRQx5Gfc4OEbhIOCCQ3BoqDQR2cMFwBHeWAZvCYS003m5nYIkx';

export interface StripePaymentSession {
  bookingId: string;
  clientSecret?: string;
  paymentIntentId?: string;
  checkoutUrl?: string;
  advanceAmount: number;
  totalAmount: number;
  remainingDue: number;
}

export interface PaymentConfirmResult {
  success: boolean;
  bookingId: string;
  status: string;
  paymentStatus: string;
  advanceAmount: number;
  message: string;
}

export class StripeService {
  /**
   * Returns the active Stripe publishable key.
   */
  static getPublishableKey(): string {
    return DEFAULT_STRIPE_PUBLISHABLE_KEY;
  }

  /**
   * Checks whether Stripe publishable key is present.
   */
  static isConfigured(): boolean {
    const key = this.getPublishableKey();
    return Boolean(key && key.startsWith('pk_'));
  }

  /**
   * Opens the hosted Stripe Checkout page in native web browser or browser tab.
   */
  static async openCheckout(checkoutUrl: string, returnUrl = 'rapidri://checkout-return'): Promise<boolean> {
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') {
          window.location.href = checkoutUrl;
          return true;
        }
      } else {
        const result = await WebBrowser.openAuthSessionAsync(checkoutUrl, returnUrl);
        return result.type === 'success';
      }
    } catch (err) {
      console.warn('[StripeService] Failed to open checkout session:', err);
    }
    return false;
  }

  /**
   * Synchronously verifies the PaymentIntent with the backend and updates the booking.
   */
  static async confirmPaymentWithBackend(
    bookingId: string,
    paymentIntentId?: string
  ): Promise<PaymentConfirmResult> {
    const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL || 'https://ridioridiooo.onrender.com';
    const session = (await supabase.auth.getSession()).data.session;
    let authToken = session?.access_token;
    if (!authToken) {
      authToken = (await AsyncStorage.getItem('@nexora_auth_session_token')) || undefined;
    }

    const res = await fetch(`${backendUrl}/api/v1/france/carpool/confirm-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        booking_id: bookingId,
        payment_intent_id: paymentIntentId,
      }),
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.detail || "La validation du paiement Stripe a échoué.");
    }

    return await res.json();
  }

  /**
   * Directly confirms a test PaymentIntent via Stripe API using the standard test card.
   * Useful for immediate sandbox testing without redirection.
   */
  static async confirmTestPayment(clientSecret: string): Promise<boolean> {
    try {
      const intentId = clientSecret.split('_secret_')[0];
      if (!intentId) return false;

      // In Stripe test mode, we can confirm the PaymentIntent with the standard test payment method pm_card_visa
      const response = await fetch(`https://api.stripe.com/v1/payment_intents/${intentId}/confirm`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.getPublishableKey()}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          payment_method: 'pm_card_visa',
          client_secret: clientSecret,
        }).toString(),
      });

      const json = await response.json();
      return json.status === 'succeeded' || json.status === 'processing';
    } catch (e) {
      console.warn('[StripeService] Test card confirmation skipped:', e);
      return false;
    }
  }
}
