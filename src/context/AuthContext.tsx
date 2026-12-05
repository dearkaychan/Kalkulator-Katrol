import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  schoolName: string;
  authProvider: string;
  createdAt: string;
}

interface RegisterInput {
  email: string;
  password: string;
  fullName: string;
  role: string;
  schoolName?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  authFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (data: RegisterInput) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  updateProfile: (data: { fullName: string; role: string; schoolName: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  // Session token held strictly in memory (never localStorage or sessionStorage)
  const tokenRef = useRef<string | null>(null);
  const manualSignInPendingRef = useRef<boolean>(false);

  const exchangeGoogleToken = useCallback(async (idToken: string) => {
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Gagal memverifikasi akun Google.');
    }
    tokenRef.current = data.token;
    setUser(data.user);
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (fbUser && !tokenRef.current && !manualSignInPendingRef.current) {
        try {
          const idToken = await fbUser.getIdToken();
          await exchangeGoogleToken(idToken);
        } catch {
          tokenRef.current = null;
          setUser(null);
        }
      }
      if (active) {
        setLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [exchangeGoogleToken]);

  const authFetch = useCallback(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
      headers.set('Content-Type', 'application/json');
    }
    const response = await fetch(input, { ...init, headers });
    if (response.status === 401) {
      tokenRef.current = null;
      setUser(null);
    }
    return response;
  }, []);

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Email atau kata sandi tidak sesuai.');
    }
    tokenRef.current = data.token;
    setUser(data.user);
  }, []);

  const registerWithEmail = useCallback(async (payload: RegisterInput) => {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Gagal mendaftarkan akun.');
    }
    tokenRef.current = data.token;
    setUser(data.user);
  }, []);

  const loginWithGoogle = useCallback(async () => {
    manualSignInPendingRef.current = true;
    try {
      const credential = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await credential.user.getIdToken();
      await exchangeGoogleToken(idToken);
    } catch (error: any) {
      if (error?.code === 'auth/popup-closed-by-user') {
        throw new Error('Jendela masuk Google ditutup sebelum proses selesai.');
      }
      if (error?.code === 'auth/popup-blocked') {
        throw new Error('Popup diblokir peramban. Izinkan popup untuk masuk dengan Google.');
      }
      throw new Error(error?.message || 'Gagal masuk dengan akun Google.');
    } finally {
      manualSignInPendingRef.current = false;
    }
  }, [exchangeGoogleToken]);

  const updateProfile = useCallback(
    async (payload: { fullName: string; role: string; schoolName: string }) => {
      const res = await authFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memperbarui profil.');
      }
      setUser(data.user);
    },
    [authFetch]
  );

  const logout = useCallback(async () => {
    tokenRef.current = null;
    setUser(null);
    try {
      await signOut(auth);
    } catch {
      // Ignore Firebase signOut error for local-only users
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authFetch,
        loginWithEmail,
        registerWithEmail,
        loginWithGoogle,
        updateProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
