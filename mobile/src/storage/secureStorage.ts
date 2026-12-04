import * as SecureStore from 'expo-secure-store';

const REFRESH_TOKEN_KEY = 'physiqo_refresh_token';
const API_URL_KEY = 'physiqo_api_base_url';
const BIOMETRIC_KEY = 'physiqo_biometric_enabled';

/**
 * Hardware-backed secure storage wrapper.
 * Refresh tokens are stored in Keychain (iOS) / EncryptedSharedPreferences (Android).
 * Access tokens are NEVER persisted to disk and stay strictly in memory.
 */
export const secureStorage = {
  async getRefreshToken(): Promise<string | null> {
    try {
      return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
    } catch {
      return null;
    }
  },

  async setRefreshToken(token: string): Promise<void> {
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  },

  async clearRefreshToken(): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
    } catch {
      // Ignore if absent
    }
  },

  async getApiBaseUrl(): Promise<string | null> {
    try {
      return await SecureStore.getItemAsync(API_URL_KEY);
    } catch {
      return null;
    }
  },

  async setApiBaseUrl(url: string): Promise<void> {
    await SecureStore.setItemAsync(API_URL_KEY, url);
  },

  async getBiometricEnabled(): Promise<boolean> {
    try {
      return (await SecureStore.getItemAsync(BIOMETRIC_KEY)) === 'true';
    } catch {
      return false;
    }
  },

  async setBiometricEnabled(enabled: boolean): Promise<void> {
    await SecureStore.setItemAsync(BIOMETRIC_KEY, enabled ? 'true' : 'false');
  },
};
