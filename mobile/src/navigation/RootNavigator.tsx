import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { authApi } from '../api/auth.api';
import { secureStorage } from '../storage/secureStorage';
import { useAuthStore } from '../stores/authStore';
import { colors } from '../theme/colors';
import { BiometricLockScreen } from '../screens/BiometricLockScreen';
import { DashboardScreen } from '../screens/DashboardScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { NutritionScreen } from '../screens/NutritionScreen';
import { RegisterScreen } from '../screens/RegisterScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { WorkoutsScreen } from '../screens/WorkoutsScreen';

const AuthStack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const AppTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
    primary: colors.primary,
  },
};

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarIcon: ({ color, size }) => {
          const iconMap: Record<string, keyof typeof Ionicons.glyphMap> = {
            Dashboard: 'home-outline',
            Workouts: 'barbell-outline',
            Nutrition: 'nutrition-outline',
            Settings: 'settings-outline',
          };
          return <Ionicons name={iconMap[route.name] || 'ellipse-outline'} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Dashboard" component={DashboardScreen} />
      <Tab.Screen name="Workouts" component={WorkoutsScreen} />
      <Tab.Screen name="Nutrition" component={NutritionScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const {
    accessToken,
    isHydrating,
    isLocked,
    loadPreferences,
    setAuth,
    clearAuth,
    setHydrating,
    setLocked,
  } = useAuthStore();

  useEffect(() => {
    let mounted = true;
    async function bootstrap() {
      try {
        const { biometricEnabled } = await loadPreferences();
        const refreshToken = await secureStorage.getRefreshToken();
        if (refreshToken) {
          const res = await authApi.refresh(refreshToken);
          if (mounted && res?.accessToken) {
            await setAuth(res.accessToken, res.refreshToken, res.user);
            if (biometricEnabled) {
              setLocked(true);
            }
          }
        }
      } catch {
        await clearAuth();
      } finally {
        if (mounted) {
          setHydrating(false);
        }
      }
    }
    bootstrap();
    return () => {
      mounted = false;
    };
  }, []);

  if (isHydrating) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer theme={AppTheme}>
      {!accessToken ? (
        <AuthStack.Navigator screenOptions={{ headerShown: false }}>
          <AuthStack.Screen name="Login" component={LoginScreen} />
          <AuthStack.Screen name="Register" component={RegisterScreen} />
        </AuthStack.Navigator>
      ) : isLocked ? (
        <BiometricLockScreen />
      ) : (
        <MainTabs />
      )}
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
