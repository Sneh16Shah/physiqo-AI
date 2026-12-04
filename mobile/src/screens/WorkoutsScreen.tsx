import React, { useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { workoutApi } from '../api/workout.api';
import { offlineQueue } from '../storage/offlineQueue';
import { colors } from '../theme/colors';

type SubTab = 'plans' | 'active' | 'history';

export function WorkoutsScreen() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<SubTab>('plans');
  const [activeSession, setActiveSession] = useState<any | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [restSec, setRestSec] = useState(0);

  // Set logger state
  const [selectedExerciseId, setSelectedExerciseId] = useState('');
  const [weightKg, setWeightKg] = useState('20');
  const [reps, setReps] = useState('10');
  const [setNumber, setSetNumber] = useState('1');
  const [loggedSets, setLoggedSets] = useState<any[]>([]);
  const [queuedCount, setQueuedCount] = useState(0);

  // New plan modal
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planName, setPlanName] = useState('');
  const [planFreq, setPlanFreq] = useState('4');

  const plansQuery = useQuery({
    queryKey: ['workoutPlans'],
    queryFn: async () => (await workoutApi.getWorkoutPlans()).data,
  });

  const exercisesQuery = useQuery({
    queryKey: ['exercises'],
    queryFn: async () => (await workoutApi.getExercises({ size: 200 })).data,
  });

  const sessionsQuery = useQuery({
    queryKey: ['workoutSessions'],
    queryFn: async () => (await workoutApi.getWorkoutSessions({ page: 0, size: 30 })).data,
  });

  useEffect(() => {
    offlineQueue.getQueuedSets().then((q) => setQueuedCount(q.length));
  }, []);

  useEffect(() => {
    if (!activeSession) return;
    const id = setInterval(() => {
      setElapsedSec((s) => s + 1);
      setRestSec((r) => (r > 0 ? r - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [activeSession]);

  const exercises: any[] = exercisesQuery.data?.content || exercisesQuery.data || [];
  const plans: any[] = plansQuery.data?.content || plansQuery.data || [];
  const sessions: any[] = sessionsQuery.data?.content || sessionsQuery.data || [];

  useEffect(() => {
    if (!selectedExerciseId && exercises.length > 0) {
      setSelectedExerciseId(exercises[0].id);
    }
  }, [exercises, selectedExerciseId]);

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleCreatePlan = async () => {
    if (!planName.trim()) return;
    try {
      await workoutApi.createWorkoutPlan({
        name: planName.trim(),
        targetFrequencyDays: parseInt(planFreq, 10) || 4,
        active: true,
      });
      setPlanName('');
      setShowPlanModal(false);
      await queryClient.invalidateQueries({ queryKey: ['workoutPlans'] });
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not create workout plan.');
    }
  };

  const handleDeletePlan = (id: string) => {
    Alert.alert('Delete Plan', 'Are you sure you want to delete this plan?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await workoutApi.deleteWorkoutPlan(id);
          await queryClient.invalidateQueries({ queryKey: ['workoutPlans'] });
        },
      },
    ]);
  };

  const handleStartSession = async (name = 'Quick Workout', planId?: string) => {
    try {
      const res = await workoutApi.startWorkoutSession({
        name,
        planId: planId || null,
        startedAt: new Date().toISOString(),
      });
      setActiveSession(res.data);
      setElapsedSec(0);
      setLoggedSets([]);
      setSetNumber('1');
      setTab('active');
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not start workout session.');
    }
  };

  const handleLogSet = async () => {
    if (!activeSession || !selectedExerciseId) return;
    const payload = {
      exerciseId: selectedExerciseId,
      setNumber: parseInt(setNumber, 10) || 1,
      weightKg: parseFloat(weightKg) || 0,
      reps: parseInt(reps, 10) || 0,
      isCompleted: true,
    };

    try {
      const res = await workoutApi.logExerciseSet(activeSession.id, payload);
      setLoggedSets((prev) => [...prev, res.data]);
      setSetNumber((n) => String((parseInt(n, 10) || 1) + 1));
      setRestSec(90);
    } catch {
      await offlineQueue.enqueueSet(activeSession.id, payload);
      const q = await offlineQueue.getQueuedSets();
      setQueuedCount(q.length);
      setLoggedSets((prev) => [...prev, { ...payload, id: `offline-${Date.now()}`, offline: true }]);
      setSetNumber((n) => String((parseInt(n, 10) || 1) + 1));
      Alert.alert('Saved Offline', 'Network unreachable — set queued and will sync when online.');
    }
  };

  const handleSyncOffline = async () => {
    const { synced, remaining } = await offlineQueue.flushQueuedSets();
    setQueuedCount(remaining);
    Alert.alert('Offline Sync', `Synced ${synced} set(s). Remaining in queue: ${remaining}.`);
    await queryClient.invalidateQueries({ queryKey: ['workoutSessions'] });
  };

  const handleFinishSession = async () => {
    if (!activeSession) return;
    try {
      await workoutApi.updateWorkoutSession(activeSession.id, {
        name: activeSession.name,
        startedAt: activeSession.startedAt,
        completedAt: new Date().toISOString(),
        durationMinutes: Math.max(1, Math.round(elapsedSec / 60)),
      });
      setActiveSession(null);
      setTab('history');
      await queryClient.invalidateQueries({ queryKey: ['workoutSessions'] });
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not finish session.');
    }
  };

  const handleDeleteSession = (id: string) => {
    Alert.alert('Delete Session', 'Delete this workout session?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await workoutApi.deleteSession(id);
          await queryClient.invalidateQueries({ queryKey: ['workoutSessions'] });
        },
      },
    ]);
  };

  const handleExportPdf = async (targetSessions: any[] = sessions, reportTitle = 'Summary Exercise Report') => {
    const rowsHtml = targetSessions
      .map((s) => {
        const dt = s.startedAt ? new Date(s.startedAt).toDateString() : 'N/A';
        const setsHtml = (s.sets || [])
          .map(
            (st: any) =>
              `<tr><td>${st.exerciseName || 'Exercise'}</td><td>${st.setNumber ?? '-'}</td><td>${st.reps ?? '-'}</td><td>${st.weightKg ?? '-'} kg</td></tr>`
          )
          .join('');
        return `
          <h3>Type of Workout: ${s.name || 'Workout Session'}</h3>
          <p><strong>Day & Date:</strong> ${dt} · <strong>Duration:</strong> ${s.durationMinutes ?? 1} mins</p>
          <table>
            <thead><tr><th>Exercise</th><th>Set</th><th>Reps</th><th>Weight</th></tr></thead>
            <tbody>${setsHtml || '<tr><td colspan="4">No sets recorded</td></tr>'}</tbody>
          </table>
        `;
      })
      .join('');

    const html = `
      <html><head><style>
        body { font-family: Arial, sans-serif; padding: 24px; color: #111827; }
        h1 { color: #059669; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
        th, td { border: 1px solid #D1D5DB; padding: 6px 8px; text-align: left; font-size: 12px; }
        th { background: #F3F4F6; }
      </style></head><body>
        <h1>PhysiqO-AI — ${reportTitle}</h1>
        ${rowsHtml || '<p>No workout sessions logged yet.</p>'}
      </body></html>
    `;

    const { uri } = await Print.printToFileAsync({ html });
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: reportTitle });
    } else {
      Alert.alert('PDF Generated', `Saved to ${uri}`);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.tabBar}>
        {(['plans', 'active', 'history'] as SubTab[]).map((t) => (
          <Pressable
            key={t}
            style={[styles.tabPill, tab === t && styles.tabPillActive]}
            onPress={() => setTab(t)}
          >
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
              {t === 'plans' ? 'Plans' : t === 'active' ? 'Active' : 'History'}
            </Text>
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {tab === 'plans' ? (
          <>
            <View style={styles.actionsRow}>
              <Pressable style={styles.primaryBtn} onPress={() => handleStartSession('Quick Session')}>
                <Text style={styles.primaryBtnText}>+ Quick Session</Text>
              </Pressable>
              <Pressable style={styles.secondaryBtn} onPress={() => setShowPlanModal(true)}>
                <Text style={styles.secondaryBtnText}>+ New Plan</Text>
              </Pressable>
            </View>

            {plans.map((p) => (
              <View key={p.id} style={styles.card}>
                <View style={styles.cardRow}>
                  <View style={styles.flex1}>
                    <Text style={styles.cardTitle}>{p.name}</Text>
                    <Text style={styles.muted}>{p.targetFrequencyDays || 4} days/week</Text>
                  </View>
                  <Pressable style={styles.deleteBtn} onPress={() => handleDeletePlan(p.id)}>
                    <Text style={styles.deleteBtnText}>Delete</Text>
                  </Pressable>
                </View>
                <Pressable
                  style={styles.startFromPlanBtn}
                  onPress={() => handleStartSession(p.name, p.id)}
                >
                  <Text style={styles.primaryBtnText}>Start Session from Plan</Text>
                </Pressable>
              </View>
            ))}
          </>
        ) : null}

        {tab === 'active' ? (
          activeSession ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{activeSession.name}</Text>
              <View style={styles.timerRow}>
                <Text style={styles.timerText}>Elapsed: {formatDuration(elapsedSec)}</Text>
                <Text style={styles.restText}>Rest: {formatDuration(restSec)}</Text>
              </View>

              {queuedCount > 0 ? (
                <Pressable style={styles.editBtn} onPress={handleSyncOffline}>
                  <Text style={styles.editBtnText}>Sync {queuedCount} Offline Set(s)</Text>
                </Pressable>
              ) : null}

              <Text style={styles.label}>Exercise</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
                {exercises.slice(0, 20).map((ex) => (
                  <Pressable
                    key={ex.id}
                    style={[styles.chip, selectedExerciseId === ex.id && styles.chipActive]}
                    onPress={() => setSelectedExerciseId(ex.id)}
                  >
                    <Text style={styles.chipText}>{ex.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>

              <View style={styles.inputRow}>
                <View style={styles.flex1}>
                  <Text style={styles.label}>Set #</Text>
                  <TextInput style={styles.input} value={setNumber} onChangeText={setSetNumber} keyboardType="numeric" />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.label}>Weight (kg)</Text>
                  <TextInput style={styles.input} value={weightKg} onChangeText={setWeightKg} keyboardType="decimal-pad" />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.label}>Reps</Text>
                  <TextInput style={styles.input} value={reps} onChangeText={setReps} keyboardType="numeric" />
                </View>
              </View>

              <Pressable style={styles.primaryBtn} onPress={handleLogSet}>
                <Text style={styles.primaryBtnText}>+ Log Set (Starts 90s Rest)</Text>
              </Pressable>

              {loggedSets.map((st, idx) => (
                <Text key={st.id || idx} style={styles.loggedSetText}>
                  Set {st.setNumber}: {st.reps} reps @ {st.weightKg} kg {st.offline ? '(Offline Queued)' : ''}
                </Text>
              ))}

              <Pressable style={styles.finishBtn} onPress={handleFinishSession}>
                <Text style={styles.primaryBtnText}>Finish & Save Workout</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>No Active Session</Text>
              <Text style={styles.muted}>Start a quick session or choose a plan from the Plans tab.</Text>
              <Pressable style={[styles.primaryBtn, { marginTop: 14 }]} onPress={() => handleStartSession('Quick Session')}>
                <Text style={styles.primaryBtnText}>+ Start Quick Session</Text>
              </Pressable>
            </View>
          )
        ) : null}

        {tab === 'history' ? (
          <>
            <Pressable
              style={styles.pdfBtn}
              onPress={() => handleExportPdf(sessions, 'All Workouts Summary')}
            >
              <Text style={styles.primaryBtnText}>Export All Sessions PDF</Text>
            </Pressable>

            {sessions.map((s) => (
              <View key={s.id} style={styles.card}>
                <View style={styles.cardRow}>
                  <View style={styles.flex1}>
                    <Text style={styles.cardTitle}>{s.name || 'Workout Session'}</Text>
                    <Text style={styles.muted}>
                      {s.startedAt ? new Date(s.startedAt).toDateString() : ''} · {s.durationMinutes ?? 1} mins
                    </Text>
                  </View>
                  <View style={styles.sessionActions}>
                    <Pressable
                      style={styles.sessionPdfBtn}
                      onPress={() => handleExportPdf([s], s.name || 'Workout Session')}
                    >
                      <Text style={styles.deleteBtnText}>PDF</Text>
                    </Pressable>
                    <Pressable style={styles.deleteBtn} onPress={() => handleDeleteSession(s.id)}>
                      <Text style={styles.deleteBtnText}>Delete</Text>
                    </Pressable>
                  </View>
                </View>
                {(s.sets || []).map((st: any, i: number) => (
                  <Text key={st.id || i} style={styles.loggedSetText}>
                    • {st.exerciseName || 'Exercise'}: Set {st.setNumber} — {st.reps} reps @ {st.weightKg} kg
                  </Text>
                ))}
              </View>
            ))}
          </>
        ) : null}
      </ScrollView>

      <Modal visible={showPlanModal} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.cardTitle}>Create Workout Plan</Text>
            <Text style={styles.label}>Plan Name</Text>
            <TextInput
              style={styles.input}
              value={planName}
              onChangeText={setPlanName}
              placeholder="Push Pull Legs"
              placeholderTextColor={colors.textMuted}
            />
            <Text style={styles.label}>Days / Week</Text>
            <TextInput
              style={styles.input}
              value={planFreq}
              onChangeText={setPlanFreq}
              keyboardType="numeric"
            />
            <View style={styles.actionsRow}>
              <Pressable style={styles.secondaryBtn} onPress={() => setShowPlanModal(false)}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.primaryBtn} onPress={handleCreatePlan}>
                <Text style={styles.primaryBtnText}>Save Plan</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  tabBar: { flexDirection: 'row', padding: 12, gap: 8, backgroundColor: colors.surface },
  tabPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  tabPillActive: { backgroundColor: colors.primary },
  tabText: { color: colors.textMuted, fontWeight: '700', fontSize: 13 },
  tabTextActive: { color: '#FFFFFF' },
  content: { padding: 16 },
  actionsRow: { flexDirection: 'row', gap: 10, marginBottom: 14, marginTop: 10 },
  primaryBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  secondaryBtn: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryBtnText: { color: colors.text, fontWeight: '700', fontSize: 14 },
  startFromPlanBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 12,
  },
  pdfBtn: {
    backgroundColor: colors.info,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 14,
  },
  finishBtn: {
    backgroundColor: colors.primaryDark,
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 16,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  cardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  muted: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  deleteBtn: {
    backgroundColor: colors.danger,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  sessionActions: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  sessionPdfBtn: {
    backgroundColor: colors.info,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  deleteBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  editBtn: {
    backgroundColor: colors.warning,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    marginVertical: 8,
  },
  editBtnText: { color: '#111827', fontWeight: '700', fontSize: 12 },
  timerRow: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 10 },
  timerText: { color: colors.primary, fontWeight: '800', fontSize: 16 },
  restText: { color: colors.warning, fontWeight: '700', fontSize: 15 },
  label: { color: colors.textMuted, fontSize: 12, fontWeight: '600', marginTop: 10, marginBottom: 4 },
  chipScroll: { marginBottom: 8 },
  chip: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 8,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  inputRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: colors.text,
    fontSize: 14,
  },
  loggedSetText: { color: colors.textMuted, fontSize: 13, marginTop: 6 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
