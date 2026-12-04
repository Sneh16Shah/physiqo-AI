import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore } from '../stores/authStore';
import { colors } from '../theme/colors';

export function BiometricLockScreen() {
  const { setLocked, clearAuth } = useAuthStore();
  const [error, setError] = useState<string | null>(null);

  const authenticate = async () => {
    setError(null);
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock PhysiqO-AI',
      fallbackLabel: 'Use Device Passcode',
    });
    if (result.success) {
      setLocked(false);
    } else {
      setError('Authentication cancelled or failed.');
    }
  };

  useEffect(() => {
    authenticate();
  }, []);

  return (
    <View style={styles.container}>
      <Ionicons name="lock-closed" size={56} color={colors.primary} />
      <Text style={styles.title}>PhysiqO-AI Locked</Text>
      <Text style={styles.subtitle}>Verify your identity to continue</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable style={styles.button} onPress={authenticate}>
        <Text style={styles.buttonText}>Unlock with Biometrics</Text>
      </Pressable>

      <Pressable style={styles.signOutBtn} onPress={clearAuth}>
        <Text style={styles.signOutText}>Sign out instead</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: { fontSize: 24, fontWeight: '800', color: colors.text, marginTop: 16 },
  subtitle: { fontSize: 14, color: colors.textMuted, marginTop: 6, marginBottom: 24 },
  error: { color: '#FCA5A5', marginBottom: 16, fontSize: 13 },
  button: {
    backgroundColor: colors.primary,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 12,
  },
  buttonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  signOutBtn: { marginTop: 18 },
  signOutText: { color: colors.textMuted, fontSize: 14 },
});
