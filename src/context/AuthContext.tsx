import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService, SendOtpResult, VerifyOtpResult } from '@/services/authService';
import { dbService, DbUser } from '@/services/dbService';
import { supabase, isSupabaseConfigured } from '@/services/supabaseClient';

interface AuthContextType {
  user: DbUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  sendOtp: (phone: string, countryCode?: string) => Promise<SendOtpResult>;
  verifyOtp: (
    phone: string,
    code: string,
    userName?: string,
    countryCode?: string
  ) => Promise<VerifyOtpResult>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateProfile: (details: {
    fullName?: string;
    email?: string;
    avatarUrl?: string;
  }) => Promise<DbUser | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<DbUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const current = await authService.getCurrentUser();
      setUser(current);
    } catch {
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const current = await authService.getCurrentUser();
        if (isMounted) setUser(current);
      } catch {
        if (isMounted) setUser(null);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    })();

    // Listen to Supabase auth state change if live
    if (isSupabaseConfigured()) {
      const { data: authListener } = supabase.auth.onAuthStateChange(
        async (event, session) => {
          if (session?.user) {
            const profile = await dbService.getUserProfile(session.user.id);
            if (profile) {
              setUser(profile);
            } else if (session.user.phone) {
              setUser({
                id: session.user.id,
                phone: session.user.phone,
                fullName: session.user.user_metadata?.full_name || 'Passenger',
                isPhoneVerified: true,
              });
            }
          } else if (event === 'SIGNED_OUT') {
            setUser(null);
          }
        }
      );

      return () => {
        authListener.subscription.unsubscribe();
      };
    }
  }, [refreshUser]);

  const sendOtp = async (phone: string, countryCode = '+91'): Promise<SendOtpResult> => {
    return authService.sendOtp(phone, countryCode);
  };

  const verifyOtp = async (
    phone: string,
    code: string,
    userName?: string,
    countryCode = '+91'
  ): Promise<VerifyOtpResult> => {
    const res = await authService.verifyOtp(phone, code, userName, countryCode);
    if (res.verified && res.user) {
      setUser(res.user);
    }
    return res;
  };

  const signOut = async () => {
    await authService.signOut();
    setUser(null);
  };

  const updateProfile = async (details: {
    fullName?: string;
    email?: string;
    avatarUrl?: string;
  }): Promise<DbUser | null> => {
    if (!user) return null;
    const updated = await dbService.upsertUserProfile({
      id: user.id,
      phone: user.phone, // Phone is read-only and preserved
      fullName: details.fullName !== undefined ? details.fullName : user.fullName,
      email: details.email !== undefined ? details.email : user.email,
      avatarUrl: details.avatarUrl !== undefined ? details.avatarUrl : user.avatarUrl,
      country: user.country,
    });
    setUser(updated);
    return updated;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: Boolean(user && user.phone),
        sendOtp,
        verifyOtp,
        signOut,
        refreshUser,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
