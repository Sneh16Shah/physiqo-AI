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
  const [setType, setSetType] = useState<'WORKING' | 'WARMUP' | 'ASSISTED'>('WORKING');
  const [inclinePct, setInclinePct] = useState('');
  const [speedKmh, setSpeedKmh] = useState('');
  const [durationMin, setDurationMin] = useState('20');
  const [loggedSets, setLoggedSets] = useState<any[]>([]);
  const [queuedCount, setQueuedCount] = useState(0);

  // New plan modal
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planName, setPlanName] = useState('');
  const [planFreq, setPlanFreq] = useState('4');

  // Edit session modal
  const [editingSession, setEditingSession] = useState<any | null>(null);
  const [editName, setEditName] = useState('');
  const [editDuration, setEditDuration] = useState('30');
  const [editSets, setEditSets] = useState<Array<{ id: string; exerciseName: string; setNumber: number; setType: string; weightKg: string; reps: string }>>([]);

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

  const selectedExercise = exercises.find((ex) => ex.id === selectedExerciseId);
  const selectedExNameLower = (selectedExercise?.name || '').toLowerCase();
  const cardioKind: 'treadmill' | 'cycle' | 'step' | null = selectedExNameLower.includes('treadmill')
    ? 'treadmill'
    : selectedExNameLower.includes('cycle') || selectedExNameLower.includes('bike')
    ? 'cycle'
    : selectedExNameLower.includes('step up') || selectedExNameLower.includes('step down')
    ? 'step'
    : null;

  const handleLogSet = async () => {
    if (!activeSession || !selectedExerciseId) return;
    const noteParts: string[] = [];
    if (cardioKind === 'treadmill') {
      if (inclinePct.trim()) noteParts.push(`Incline: ${inclinePct.trim()}%`);
      if (speedKmh.trim()) noteParts.push(`Speed: ${speedKmh.trim()} km/h`);
      if (durationMin.trim()) noteParts.push(`Time: ${durationMin.trim()} min`);
    } else if (cardioKind) {
      if (durationMin.trim()) noteParts.push(`Time: ${durationMin.trim()} min`);
    }

    const payload: Record<string, unknown> = {
      exerciseId: selectedExerciseId,
      setNumber: parseInt(setNumber, 10) || 1,
      setType: cardioKind ? 'WORKING' : setType,
      weightKg: cardioKind ? 0 : parseFloat(weightKg) || 0,
      reps: cardioKind === 'treadmill' || cardioKind === 'cycle' ? 0 : parseInt(reps, 10) || 0,
      durationSeconds: cardioKind ? Math.round((parseFloat(durationMin) || 0) * 60) : undefined,
      notes: noteParts.length > 0 ? noteParts.join(' | ') : undefined,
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

  const openEditSession = (s: any) => {
    setEditingSession(s);
    setEditName(s.name || 'Workout Session');
    setEditDuration(String(s.durationMinutes ?? 1));
    setEditSets(
      (s.sets || []).map((st: any) => ({
        id: st.id,
        exerciseName: st.exerciseName || 'Exercise',
        setNumber: st.setNumber ?? 1,
        setType: (st.setType || 'WORKING').toUpperCase(),
        weightKg: st.weightKg != null ? String(st.weightKg) : '',
        reps: st.reps != null ? String(st.reps) : '',
      }))
    );
  };

  const handleSaveEditSession = async () => {
    if (!editingSession) return;
    try {
      await workoutApi.updateWorkoutSession(editingSession.id, {
        name: editName.trim() || 'Workout Session',
        startedAt: editingSession.startedAt,
        durationMinutes: Math.max(1, parseInt(editDuration, 10) || 1),
      });
      for (const st of editSets) {
        if (!st.id) continue;
        await workoutApi.updateExerciseSet(editingSession.id, st.id, {
          setNumber: st.setNumber,
          setType: st.setType || 'WORKING',
          weightKg: parseFloat(st.weightKg) || 0,
          reps: parseInt(st.reps, 10) || 0,
        });
      }
      setEditingSession(null);
      await queryClient.invalidateQueries({ queryKey: ['workoutSessions'] });
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not update session.');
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
        const rawSets = s.sets || [];
        const buckets = new Map<string, any[]>();
        for (const st of rawSets) {
          const exName = st.exerciseName || st.exercise?.name || 'Exercise';
          const arr = buckets.get(exName) || [];
          arr.push(st);
          buckets.set(exName, arr);
        }
        const groupedSets: any[] = [];
        for (const arr of buckets.values()) {
          arr.sort((a, b) => (a.setNumber ?? 0) - (b.setNumber ?? 0));
          groupedSets.push(...arr);
        }
        const workingSets = groupedSets.filter((st) => {
          const t = (st.setType || '').toUpperCase();
          return t !== 'WARMUP';
        });
        const warmupCount = groupedSets.length - workingSets.length;
        const workingVolume = Math.round(
          workingSets.reduce((sum, st) => {
            const t = (st.setType || '').toUpperCase();
            if (t === 'ASSISTED') return sum;
            return sum + (Number(st.weightKg) || 0) * (Number(st.reps) || 0);
          }, 0)
        );
        const setsHtml = groupedSets
          .map((st: any) => {
            const t = (st.setType || '').toUpperCase();
            const isWarmup = t === 'WARMUP';
            const isAssisted = t === 'ASSISTED';
            const typeBadge = isWarmup
              ? '<span style="color:#B45309;font-weight:700;">WARMUP</span>'
              : isAssisted
              ? '<span style="color:#0284C7;font-weight:700;">ASSISTED</span>'
              : 'WORKING';
            const weightCell = st.notes ? st.notes : isAssisted ? `-${st.weightKg ?? 0} kg` : `${st.weightKg ?? '-'} kg`;
            return `<tr><td>${st.exerciseName || st.exercise?.name || 'Exercise'}</td><td>${st.setNumber ?? '-'}</td><td>${typeBadge}</td><td>${st.reps ?? '-'}</td><td>${weightCell}</td></tr>`;
          })
          .join('');
        return `
          <h3>Type of Workout: ${s.name || 'Workout Session'}</h3>
          <p><strong>Day & Date:</strong> ${dt} · <strong>Duration:</strong> ${s.durationMinutes ?? 1} mins · <strong>Working Sets:</strong> ${workingSets.length} (${warmupCount} warm-up) · <strong>Working Volume:</strong> ${workingVolume.toLocaleString()} kg</p>
          <table>
            <thead><tr><th>Exercise</th><th>Set</th><th>Type</th><th>Reps</th><th>Weight</th></tr></thead>
            <tbody>${setsHtml || '<tr><td colspan="5">No sets recorded</td></tr>'}</tbody>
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
        <h1>PhysiqLab — ${reportTitle}</h1>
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

              {cardioKind ? (
                <View style={styles.inputRow}>
                  {cardioKind === 'treadmill' ? (
                    <>
                      <View style={styles.flex1}>
                        <Text style={styles.label}>Incline %</Text>
                        <TextInput style={styles.input} value={inclinePct} onChangeText={setInclinePct} keyboardType="decimal-pad" placeholder="5" placeholderTextColor={colors.textMuted} />
                      </View>
                      <View style={styles.flex1}>
                        <Text style={styles.label}>Speed km/h</Text>
                        <TextInput style={styles.input} value={speedKmh} onChangeText={setSpeedKmh} keyboardType="decimal-pad" placeholder="8" placeholderTextColor={colors.textMuted} />
                      </View>
                    </>
                  ) : null}
                  <View style={styles.flex1}>
                    <Text style={styles.label}>Time (min)</Text>
                    <TextInput style={styles.input} value={durationMin} onChangeText={setDurationMin} keyboardType="decimal-pad" placeholder="20" placeholderTextColor={colors.textMuted} />
                  </View>
                  {cardioKind === 'step' ? (
                    <View style={styles.flex1}>
                      <Text style={styles.label}>Steps / Reps</Text>
                      <TextInput style={styles.input} value={reps} onChangeText={setReps} keyboardType="numeric" placeholder="0" placeholderTextColor={colors.textMuted} />
                    </View>
                  ) : null}
                </View>
              ) : (
                <>
                  <View style={styles.inputRow}>
                    <View style={styles.flex1}>
                      <Text style={styles.label}>Set #</Text>
                      <TextInput style={styles.input} value={setNumber} onChangeText={setSetNumber} keyboardType="numeric" />
                    </View>
                    <View style={styles.flex1}>
                      <Text style={styles.label}>{setType === 'ASSISTED' ? 'Assist (kg)' : 'Weight (kg)'}</Text>
                      <TextInput style={styles.input} value={weightKg} onChangeText={setWeightKg} keyboardType="decimal-pad" />
                    </View>
                    <View style={styles.flex1}>
                      <Text style={styles.label}>Reps</Text>
                      <TextInput style={styles.input} value={reps} onChangeText={setReps} keyboardType="numeric" />
                    </View>
                  </View>

                  <View style={styles.actionsRow}>
                    <Pressable
                      style={[styles.chip, setType === 'WORKING' && styles.chipActive]}
                      onPress={() => setSetType('WORKING')}
                    >
                      <Text style={styles.chipText}>Working</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.chip, setType === 'WARMUP' && { backgroundColor: colors.warning, borderColor: colors.warning }]}
                      onPress={() => setSetType('WARMUP')}
                    >
                      <Text style={[styles.chipText, setType === 'WARMUP' && { color: '#111827' }]}>WARMUP</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.chip, setType === 'ASSISTED' && { backgroundColor: colors.info, borderColor: colors.info }]}
                      onPress={() => setSetType('ASSISTED')}
                    >
                      <Text style={styles.chipText}>ASSISTED</Text>
                    </Pressable>
                  </View>
                </>
              )}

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
                      style={styles.sessionEditBtn}
                      onPress={() => openEditSession(s)}
                    >
                      <Text style={styles.editBtnText}>Edit</Text>
                    </Pressable>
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

      <Modal visible={Boolean(editingSession)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View style={styles.modalCard}>
              <Text style={styles.cardTitle}>Edit Workout Session</Text>
              <Text style={styles.label}>Session Name</Text>
              <TextInput
                style={styles.input}
                value={editName}
                onChangeText={setEditName}
                placeholder="Workout Session"
                placeholderTextColor={colors.textMuted}
              />
              <Text style={styles.label}>Duration (mins)</Text>
              <TextInput
                style={styles.input}
                value={editDuration}
                onChangeText={setEditDuration}
                keyboardType="numeric"
                placeholder="30"
                placeholderTextColor={colors.textMuted}
              />
              {editSets.map((st, idx) => (
                <View key={st.id || idx} style={{ marginTop: 10 }}>
                  <View style={[styles.cardRow, { marginBottom: 4 }]}>
                    <Text style={styles.muted}>
                      {st.exerciseName} · Set {st.setNumber}
                    </Text>
                    <Pressable
                      style={[
                        styles.chip,
                        st.setType === 'WARMUP' && { backgroundColor: colors.warning, borderColor: colors.warning },
                      ]}
                      onPress={() =>
                        setEditSets((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, setType: item.setType === 'WARMUP' ? 'WORKING' : 'WARMUP' } : item
                          )
                        )
                      }
                    >
                      <Text style={[styles.chipText, st.setType === 'WARMUP' && { color: '#111827' }]}>
                        {st.setType === 'WARMUP' ? 'WARMUP' : 'WORK'}
                      </Text>
                    </Pressable>
                  </View>
                  <View style={styles.inputRow}>
                    <View style={styles.flex1}>
                      <Text style={styles.label}>Weight (kg)</Text>
                      <TextInput
                        style={styles.input}
                        value={st.weightKg}
                        onChangeText={(v) =>
                          setEditSets((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, weightKg: v } : item))
                          )
                        }
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                    <View style={styles.flex1}>
                      <Text style={styles.label}>Reps</Text>
                      <TextInput
                        style={styles.input}
                        value={st.reps}
                        onChangeText={(v) =>
                          setEditSets((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, reps: v } : item))
                          )
                        }
                        keyboardType="numeric"
                        placeholder="0"
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                  </View>
                </View>
              ))}
              <View style={styles.actionsRow}>
                <Pressable style={styles.secondaryBtn} onPress={() => setEditingSession(null)}>
                  <Text style={styles.secondaryBtnText}>Cancel</Text>
                </Pressable>
                <Pressable style={styles.primaryBtn} onPress={handleSaveEditSession}>
                  <Text style={styles.primaryBtnText}>Save Changes</Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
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
  sessionEditBtn: {
    backgroundColor: colors.warning,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  modalScroll: {
    flexGrow: 1,
    justifyContent: 'center',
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
