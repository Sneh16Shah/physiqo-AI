import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { authApi } from '../api/auth.api';
import { secureStorage } from '../storage/secureStorage';
import { useAuthStore } from '../stores/authStore';
import { colors } from '../theme/colors';

export function SettingsScreen() {
  const {
    user,
    apiBaseUrl,
    setApiBaseUrl,
    biometricEnabled,
    setBiometricEnabled,
    clearAuth,
  } = useAuthStore();
  const [urlInput, setUrlInput] = useState(apiBaseUrl);

  const handleToggleBiometric = async (next: boolean) => {
    if (next) {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      if (!hasHardware || !enrolled) {
        Alert.alert(
          'Biometrics Unavailable',
          'Set up Face ID, Touch ID, or Fingerprint on your device first.'
        );
        return;
      }
    }
    await setBiometricEnabled(next);
  };

  const handleSaveUrl = async () => {
    if (!urlInput.trim().startsWith('http')) {
      Alert.alert('Invalid URL', 'API URL must start with http:// or https://');
      return;
    }
    await setApiBaseUrl(urlInput.trim());
    Alert.alert('Saved', 'API Server URL updated.');
  };

  const handleLogout = async () => {
    try {
      const token = await secureStorage.getRefreshToken();
      await authApi.logout(token);
    } catch {
      // Clear local auth even if server is unreachable
    } finally {
      await clearAuth();
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Account</Text>
        <Text style={styles.rowText}>{user?.name || 'PhysiqLab User'}</Text>
        <Text style={styles.muted}>{user?.email || 'Signed in'}</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={styles.switchInfo}>
            <Text style={styles.cardTitle}>Biometric Lock</Text>
            <Text style={styles.muted}>Require Face ID / Fingerprint on app launch</Text>
          </View>
          <Switch
            value={biometricEnabled}
            onValueChange={handleToggleBiometric}
            trackColor={{ false: colors.surfaceAlt, true: colors.primary }}
          />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>API Server URL</Text>
        <TextInput
          style={styles.input}
          value={urlInput}
          onChangeText={setUrlInput}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="http://100.x.x.x:8080/api/v1"
          placeholderTextColor={colors.textMuted}
        />
        <Pressable style={styles.saveBtn} onPress={handleSaveUrl}>
          <Text style={styles.saveBtnText}>Save Server URL</Text>
        </Pressable>
      </View>

      <Pressable style={styles.logoutBtn} onPress={handleLogout}>
        <Text style={styles.logoutText}>Sign Out</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 4 },
  rowText: { fontSize: 15, color: colors.text, marginTop: 4 },
  muted: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchInfo: { flex: 1, paddingRight: 12 },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    marginTop: 10,
    fontSize: 14,
  },
  saveBtn: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 12,
  },
  saveBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  logoutBtn: {
    backgroundColor: colors.danger,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  logoutText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
});
