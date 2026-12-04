import { Platform } from 'react-native';
import { create } from 'zustand';
import { secureStorage } from '../storage/secureStorage';
import { UserSummary } from '../types/auth';

const DEFAULT_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL ||
  (Platform.OS === 'android'
    ? 'http://10.0.2.2:8080/api/v1'
    : 'http://localhost:8080/api/v1');

interface AuthState {
  accessToken: string | null;
  user: UserSummary | null;
  isHydrating: boolean;
  isLocked: boolean;
  biometricEnabled: boolean;
  apiBaseUrl: string;

  setAuth: (accessToken: string, refreshToken: string | null | undefined, user?: UserSummary | null) => Promise<void>;
  setAccessToken: (accessToken: string | null) => void;
  setUser: (user: UserSummary | null) => void;
  clearAuth: () => Promise<void>;
  setHydrating: (hydrating: boolean) => void;
  setLocked: (locked: boolean) => void;
  setBiometricEnabled: (enabled: boolean) => Promise<void>;
  setApiBaseUrl: (url: string) => Promise<void>;
  loadPreferences: () => Promise<{ apiBaseUrl: string; biometricEnabled: boolean }>;
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  isHydrating: true,
  isLocked: false,
  biometricEnabled: false,
  apiBaseUrl: DEFAULT_API_BASE_URL,

  setAuth: async (accessToken, refreshToken, user) => {
    if (refreshToken) {
      await secureStorage.setRefreshToken(refreshToken);
    }
    set((state) => ({
      accessToken,
      user: user !== undefined ? user : state.user,
      isLocked: false,
    }));
  },

  setAccessToken: (accessToken) => set({ accessToken }),

  setUser: (user) => set({ user }),

  clearAuth: async () => {
    await secureStorage.clearRefreshToken();
    set({ accessToken: null, user: null, isLocked: false });
  },

  setHydrating: (isHydrating) => set({ isHydrating }),

  setLocked: (isLocked) => set({ isLocked }),

  setBiometricEnabled: async (enabled) => {
    await secureStorage.setBiometricEnabled(enabled);
    set({ biometricEnabled: enabled });
  },

  setApiBaseUrl: async (url) => {
    const clean = url.trim().replace(/\/+$/, '');
    await secureStorage.setApiBaseUrl(clean);
    set({ apiBaseUrl: clean });
  },

  loadPreferences: async () => {
    const [savedUrl, biometric] = await Promise.all([
      secureStorage.getApiBaseUrl(),
      secureStorage.getBiometricEnabled(),
    ]);
    const effectiveUrl = savedUrl || DEFAULT_API_BASE_URL;
    set({ apiBaseUrl: effectiveUrl, biometricEnabled: biometric });
    return { apiBaseUrl: effectiveUrl, biometricEnabled: biometric };
  },
}));
