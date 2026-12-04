import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { aiApi, getLocalDateString } from '../api/ai.api';
import { bodyCompApi } from '../api/bodycomp.api';
import { nutritionApi } from '../api/nutrition.api';
import { workoutApi } from '../api/workout.api';
import { useAuthStore } from '../stores/authStore';
import { colors } from '../theme/colors';

export function DashboardScreen() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const today = getLocalDateString();

  const summaryQuery = useQuery({
    queryKey: ['dailySummary', today],
    queryFn: async () => (await nutritionApi.getDailySummary(today)).data,
  });

  const reportsQuery = useQuery({
    queryKey: ['bodyCompReports'],
    queryFn: async () => (await bodyCompApi.getReports({ page: 0, size: 5, sort: 'reportDate,desc' })).data,
  });

  const sessionsQuery = useQuery({
    queryKey: ['workoutSessions'],
    queryFn: async () => (await workoutApi.getWorkoutSessions({ page: 0, size: 5 })).data,
  });

  const insightsQuery = useQuery({
    queryKey: ['aiInsights'],
    queryFn: async () => await aiApi.getAIInsights(),
  });

  const onRefresh = async () => {
    await Promise.all([
      summaryQuery.refetch(),
      reportsQuery.refetch(),
      sessionsQuery.refetch(),
      insightsQuery.refetch(),
    ]);
  };

  const handleAnalyzeProgress = async () => {
    setAnalyzing(true);
    setAiError(null);
    try {
      await aiApi.analyzeProgress({ timeframeDays: 30 });
      await queryClient.invalidateQueries({ queryKey: ['aiInsights'] });
    } catch (err: any) {
      setAiError(err?.response?.data?.message || 'Log a workout, meal, or body report first.');
    } finally {
      setAnalyzing(false);
    }
  };

  const summary = summaryQuery.data || {};
  const reports = reportsQuery.data?.content || reportsQuery.data || [];
  const latestReport = reports[0];
  const latestMeasurements: Array<{ metricName?: string; metricValue?: number; metricUnit?: string }> =
    latestReport?.measurements || [];
  const weightMetric = latestMeasurements.find((m) => m.metricName === 'weight');
  const fatMetric = latestMeasurements.find((m) => m.metricName === 'body_fat_pct');

  const sessions = sessionsQuery.data?.content || sessionsQuery.data || [];
  const insights: Array<{ id: string; title?: string; content?: string; category?: string }> =
    Array.isArray(insightsQuery.data) ? insightsQuery.data : insightsQuery.data?.content || [];

  const refreshing =
    summaryQuery.isRefetching ||
    reportsQuery.isRefetching ||
    sessionsQuery.isRefetching ||
    insightsQuery.isRefetching;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <Text style={styles.greeting}>Welcome{user?.name ? `, ${user.name}` : ''}</Text>
      <Text style={styles.subtitle}>Today · {today}</Text>

      <View style={styles.row}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>CALORIES</Text>
          <Text style={styles.statValue}>{Math.round(summary.totalCalories || 0)}</Text>
          <Text style={styles.statUnit}>kcal</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>PROTEIN</Text>
          <Text style={styles.statValue}>{Math.round(summary.totalProtein || 0)}g</Text>
          <Text style={styles.statUnit}>
            C {Math.round(summary.totalCarbs || 0)}g · F {Math.round(summary.totalFat || 0)}g
          </Text>
        </View>
      </View>

      <View style={styles.row}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>WEIGHT</Text>
          <Text style={styles.statValue}>
            {weightMetric?.metricValue != null ? `${weightMetric.metricValue}` : '--'}
          </Text>
          <Text style={styles.statUnit}>{weightMetric?.metricUnit || 'kg'}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>BODY FAT</Text>
          <Text style={styles.statValue}>
            {fatMetric?.metricValue != null ? `${fatMetric.metricValue}%` : '--'}
          </Text>
          <Text style={styles.statUnit}>{latestReport?.reportDate || 'No scan yet'}</Text>
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>AI Progress Insights</Text>
          <Pressable
            style={[styles.smallBtn, analyzing && styles.disabled]}
            onPress={handleAnalyzeProgress}
            disabled={analyzing}
          >
            {analyzing ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.smallBtnText}>Analyze 30d</Text>
            )}
          </Pressable>
        </View>
        {aiError ? <Text style={styles.error}>{aiError}</Text> : null}
        {insights.length === 0 ? (
          <Text style={styles.muted}>No insights yet. Tap Analyze 30d after logging data.</Text>
        ) : (
          insights.slice(0, 3).map((item) => (
            <View key={item.id} style={styles.insightItem}>
              <Text style={styles.insightTitle}>{item.title || item.category || 'Insight'}</Text>
              <Text style={styles.insightBody}>{item.content}</Text>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Recent Workouts</Text>
        {sessions.length === 0 ? (
          <Text style={styles.muted}>No workouts logged yet. Start one in the Workouts tab.</Text>
        ) : (
          sessions.slice(0, 4).map((s: any) => (
            <View key={s.id} style={styles.sessionRow}>
              <View style={styles.flex1}>
                <Text style={styles.sessionName}>{s.name || 'Workout Session'}</Text>
                <Text style={styles.muted}>
                  {s.startedAt ? new Date(s.startedAt).toDateString() : ''}
                </Text>
              </View>
              <Text style={styles.sessionMeta}>
                {s.durationMinutes != null ? `${s.durationMinutes} min` : 'Logged'}
              </Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 18 },
  flex1: { flex: 1 },
  greeting: { fontSize: 24, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 13, color: colors.primary, marginTop: 4, marginBottom: 16 },
  row: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.5 },
  statValue: { fontSize: 24, fontWeight: '800', color: colors.text, marginTop: 6 },
  statUnit: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 6 },
  smallBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  disabled: { opacity: 0.6 },
  smallBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  error: { color: '#FCA5A5', fontSize: 12, marginBottom: 8 },
  muted: { color: colors.textMuted, fontSize: 13 },
  insightItem: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    marginTop: 8,
  },
  insightTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  insightBody: { fontSize: 13, color: colors.textMuted, marginTop: 3, lineHeight: 18 },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: 10,
  },
  sessionName: { fontSize: 14, fontWeight: '600', color: colors.text },
  sessionMeta: { fontSize: 13, fontWeight: '700', color: colors.primary },
});
