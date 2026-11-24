/**
 * NEXORA RIDE — Stripe Payments Service (France Market Only).
 *
 * Implements client-side Stripe integrations:
 * - Payment confirmation with backend service role
 * - Payment state is confirmed only by a verified server-side Stripe webhook
 */

import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabaseClient';

const DEFAULT_STRIPE_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';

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
    const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL;
    if (!backendUrl) throw new Error('Le service de paiement France n’est pas configuré.');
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
   * Client-side test confirmation is intentionally unavailable. Test payments must
   * use Stripe test mode through the approved payment UI and verified webhook.
   */
  static async confirmTestPayment(clientSecret: string): Promise<boolean> {
    void clientSecret;
    return false;
  }
}

