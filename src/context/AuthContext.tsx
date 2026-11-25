import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { authService, SendOtpResult, VerifyOtpResult, OtpChannel } from '@/services/authService';
import { dbService, DbUser } from '@/services/dbService';
import { supabase, isSupabaseConfigured } from '@/services/supabaseClient';

interface AuthContextType {
  user: DbUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  sendOtp: (phone: string, countryCode?: string, channel?: OtpChannel) => Promise<SendOtpResult>;
  verifyOtp: (
    phone: string,
    code: string,
    userName?: string,
    countryCode?: string,
    channel?: OtpChannel,
    contactPhone?: string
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

  const generation = useRef(0);
  const verifying = useRef(false);

  const refreshUser = useCallback(async () => {
    const ticket = ++generation.current;
    const current = await authService.getCurrentUser().catch(() => null);
    if (ticket === generation.current && !verifying.current) {
      setUser(current);
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { if (!verifying.current) void refreshUser(); }, 0);
    };
    schedule();
    const listener = isSupabaseConfigured() ? supabase.auth.onAuthStateChange((event, session) => {
      // Never await Supabase calls from inside its auth callback.
      if (event === 'SIGNED_OUT' || !session) {
        generation.current++;
        if (timer) clearTimeout(timer);
        setUser(null);
        setIsLoading(false);
      } else if (!verifying.current) {
        schedule();
      }
    }) : null;
    return () => {
      generation.current++;
      if (timer) clearTimeout(timer);
      listener?.data.subscription.unsubscribe();
    };
  }, [refreshUser]);

  const sendOtp = async (phone: string, countryCode = '+91', channel: OtpChannel = 'email'): Promise<SendOtpResult> => {
    return channel === 'email' ? authService.sendEmailOtp(phone) : authService.sendOtp(phone, countryCode);
  };

  const verifyOtp = async (
    phone: string,
    code: string,
    userName?: string,
    countryCode = '+91',
    channel: OtpChannel = 'email',
    contactPhone?: string
  ): Promise<VerifyOtpResult> => {
    if (verifying.current) return { verified: false, error: 'Verification already in progress.' };
    verifying.current = true;
    generation.current++;
    try {
      const res = channel === 'email' ? await authService.verifyEmailOtp(phone, code, userName, countryCode, contactPhone) : await authService.verifyOtp(phone, code, userName, countryCode);
      setUser(res.verified && res.user ? res.user : null);
      return res;
    } finally {
      verifying.current = false;
      setIsLoading(false);
    }
  };

  const signOut = async () => {
    generation.current++;
    setUser(null);
    await authService.signOut();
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
        isAuthenticated: Boolean(user && (user.country === 'IN' ? user.isEmailVerified : user.isPhoneVerified)),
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
