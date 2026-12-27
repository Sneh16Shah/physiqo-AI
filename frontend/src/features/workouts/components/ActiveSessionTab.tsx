import React, { useState, useEffect, useMemo } from 'react';
import { workoutApi } from '../../../api/workout.api';
import { toast } from '../../../stores/toastStore';

export type SetType = 'WORKING' | 'WARMUP' | 'ASSISTED';

export interface ActiveSet {
  id?: string;
  setNumber: number;
  setType?: SetType;
  weightKg: number | '';
  reps: number | '';
  inclinePct?: number | '';
  speedKmh?: number | '';
  distanceKm?: number | '';
  durationMinutes?: number | '';
  completed: boolean;
}

const getCardioKind = (name?: string): 'treadmill' | 'runwalk' | 'cycle' | 'step' | null => {
  const n = (name || '').toLowerCase();
  if (n.includes('treadmill')) return 'treadmill';
  if (/\b(run|running|jog|jogging|sprint|walk|walking)\b/.test(n)) return 'runwalk';
  if (n.includes('cycle') || n.includes('cycling') || n.includes('bike')) return 'cycle';
  if (n.includes('step up') || n.includes('step-up') || n.includes('step down') || n.includes('stair')) return 'step';
  return null;
};

const formatLivePace = (speedKmh?: number | '', distKm?: number | '', mins?: number | ''): string | null => {
  let spd = Number(speedKmh) || 0;
  if (spd <= 0 && Number(distKm) > 0 && Number(mins) > 0) {
    spd = Number(distKm) / (Number(mins) / 60);
  }
  if (spd <= 0) return null;
  const totalSec = Math.round(3600 / spd);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, '0')} /km`;
};

const getAutoWidth = (val: number | '' | undefined, minCh = 4): string => {
  const len = val === undefined || val === '' ? 0 : String(val).length;
  return `${Math.max(minCh, len + 2)}ch`;
};

const cycleSetType = (current?: SetType): SetType => {
  if (!current || current === 'WORKING') return 'WARMUP';
  if (current === 'WARMUP') return 'ASSISTED';
  return 'WORKING';
};

export interface ActiveExerciseItem {
  exerciseId: string;
  exerciseName: string;
  sets: ActiveSet[];
}

export interface ActiveSessionData {
  id?: string;
  planId?: string;
  idempotencyKey?: string;
  sessionName: string;
  startedAt: string;
  exercises: ActiveExerciseItem[];
}

const generateIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ws-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

interface Props {
  activeSession: ActiveSessionData | null;
  setActiveSession: React.Dispatch<React.SetStateAction<ActiveSessionData | null>>;
  onSessionFinished: () => void;
  onOpenExercisePicker: () => void;
  onStartFromTemplate?: () => void;
}

export const ActiveSessionTab: React.FC<Props> = ({
  activeSession,
  setActiveSession,
  onSessionFinished,
  onOpenExercisePicker,
  onStartFromTemplate,
}) => {
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [finishing, setFinishing] = useState<boolean>(false);
  const [loadingLastWorkout, setLoadingLastWorkout] = useState<boolean>(false);
  const [unfinishedDialogCount, setUnfinishedDialogCount] = useState<number | null>(null);
  const [prevPerformanceMap, setPrevPerformanceMap] = useState<Record<string, string>>({});
  const [restSecondsLeft, setRestSecondsLeft] = useState<number | null>(null);
  const [restDuration, setRestDuration] = useState<number>(90);
  const [restExerciseIdx, setRestExerciseIdx] = useState<number | null>(null);
  const [restEndAtMs, setRestEndAtMs] = useState<number | null>(null);

  // Timer tick
  useEffect(() => {
    if (!activeSession) {
      setElapsedSeconds(0);
      return;
    }

    const startMs = new Date(activeSession.startedAt).getTime();
    const updateTimer = () => {
      const diff = Math.floor((Date.now() - startMs) / 1000);
      setElapsedSeconds(diff > 0 ? diff : 0);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    const onVisibility = () => updateTimer();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onVisibility);
    };
  }, [activeSession]);

  // Restore rest timer across mobile tab reloads
  useEffect(() => {
    try {
      const raw = localStorage.getItem('physiqlab_rest_timer_v1');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.endAtMs === 'number' && typeof parsed.exerciseIdx === 'number') {
        const remaining = Math.ceil((parsed.endAtMs - Date.now()) / 1000);
        if (remaining > -60) {
          setRestEndAtMs(parsed.endAtMs);
          setRestExerciseIdx(parsed.exerciseIdx);
          setRestSecondsLeft(remaining > 0 ? remaining : 0);
          if (typeof parsed.duration === 'number') setRestDuration(parsed.duration);
        } else {
          localStorage.removeItem('physiqlab_rest_timer_v1');
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Persist rest timer state so sleeping/reloading mobile browser stays accurate
  useEffect(() => {
    try {
      if (restEndAtMs !== null && restExerciseIdx !== null) {
        localStorage.setItem(
          'physiqlab_rest_timer_v1',
          JSON.stringify({ endAtMs: restEndAtMs, exerciseIdx: restExerciseIdx, duration: restDuration })
        );
      } else {
        localStorage.removeItem('physiqlab_rest_timer_v1');
      }
    } catch {
      // Ignore storage errors
    }
  }, [restEndAtMs, restExerciseIdx, restDuration]);

  // Wall-clock rest timer countdown (immune to mobile background throttling)
  useEffect(() => {
    if (restEndAtMs === null) {
      setRestSecondsLeft(null);
      return;
    }
    const syncRemaining = () => {
      const remaining = Math.ceil((restEndAtMs - Date.now()) / 1000);
      setRestSecondsLeft(remaining > 0 ? remaining : 0);
    };
    syncRemaining();
    const interval = setInterval(syncRemaining, 500);
    document.addEventListener('visibilitychange', syncRemaining);
    window.addEventListener('focus', syncRemaining);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', syncRemaining);
      window.removeEventListener('focus', syncRemaining);
    };
  }, [restEndAtMs]);

  // Fetch previous workout weights & reps for each exercise
  useEffect(() => {
    let cancelled = false;
    workoutApi
      .getWorkoutSessions({ size: 25 })
      .then((res) => {
        if (cancelled) return;
        const list = res.data?.content || res.data || [];
        const map: Record<string, string> = {};
        if (Array.isArray(list)) {
          for (const sess of list) {
            const perSession: Record<string, Array<{ setNumber: number; text: string }>> = {};
            for (const s of sess.sets || []) {
              if (!s.completed) continue;
              const name = (s.exercise?.name || s.exerciseName || '').trim().toLowerCase();
              if (!name || map[name]) continue;
              const t = (s.setType || '').toUpperCase();
              if (t === 'WARMUP') continue;

              const cardio = getCardioKind(name);
              let text = '';
              if (cardio) {
                const parts: string[] = [];
                if (s.distanceMeters != null && Number(s.distanceMeters) > 0) {
                  parts.push(`${(Number(s.distanceMeters) / 1000).toFixed(1)} km`);
                } else if (typeof s.notes === 'string') {
                  const dm = s.notes.match(/Distance:\s*([0-9]+(?:\.[0-9]+)?)\s*km/i);
                  if (dm?.[1]) parts.push(`${dm[1]} km`);
                }
                if (s.durationSeconds != null && Number(s.durationSeconds) > 0) {
                  parts.push(`${Math.round(Number(s.durationSeconds) / 60)} min`);
                } else if (typeof s.notes === 'string') {
                  const tm = s.notes.match(/Time:\s*([0-9]+(?:\.[0-9]+)?)\s*min/i);
                  if (tm?.[1]) parts.push(`${tm[1]} min`);
                }
                if (typeof s.notes === 'string') {
                  const sm = s.notes.match(/Speed:\s*([0-9]+(?:\.[0-9]+)?)\s*km\/h/i);
                  if (sm?.[1]) parts.push(`${sm[1]} km/h`);
                }
                text = parts.join(' · ');
              } else {
                const w = Number(s.weightKg) || 0;
                const r = Number(s.reps) || 0;
                if (w > 0 || r > 0) {
                  const suffix = t === 'ASSISTED' ? ' (A)' : '';
                  text = `${w}kg×${r}${suffix}`;
                }
              }

              if (text) {
                if (!perSession[name]) perSession[name] = [];
                perSession[name].push({
                  setNumber: Number(s.setNumber) || perSession[name].length + 1,
                  text,
                });
              }
            }

            // Lock in all non-warmup sets from this most recent session for each exercise
            for (const [name, entries] of Object.entries(perSession)) {
              if (map[name] || entries.length === 0) continue;
              entries.sort((a, b) => a.setNumber - b.setNumber);
              map[name] = entries.map((e) => e.text).join(' · ');
            }
          }
        }
        setPrevPerformanceMap(map);
      })
      .catch(() => {
        // non-critical hint; ignore errors
      });
    return () => {
      cancelled = true;
    };
  }, [activeSession?.idempotencyKey]);

  const liveTotalVolume = useMemo(() => {
    if (!activeSession) return 0;
    let total = 0;
    for (const ex of activeSession.exercises) {
      if (getCardioKind(ex.exerciseName)) continue;
      for (const s of ex.sets) {
        if (s.completed && s.setType !== 'WARMUP' && s.setType !== 'ASSISTED') {
          total += (Number(s.weightKg) || 0) * (Number(s.reps) || 0);
        }
      }
    }
    return Math.round(total);
  }, [activeSession]);

  const formatTimer = (totalSec: number) => {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;

    const pad = (n: number) => n.toString().padStart(2, '0');
    if (hrs > 0) {
      return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
    }
    return `${pad(mins)}:${pad(secs)}`;
  };

  const handleStartNewSession = (name: string = 'Live Workout') => {
    setActiveSession({
      idempotencyKey: generateIdempotencyKey(),
      sessionName: name,
      startedAt: new Date().toISOString(),
      exercises: [],
    });
  };

  const handleRepeatLastWorkout = async () => {
    if (loadingLastWorkout) return;
    setLoadingLastWorkout(true);
    try {
      const res = await workoutApi.getWorkoutSessions({ size: 1 });
      const list = res.data?.content || res.data || [];
      const last = Array.isArray(list) ? list[0] : null;
      if (!last || !Array.isArray(last.sets) || last.sets.length === 0) {
        toast.info('No previous workout found to repeat yet. Add an exercise to start!', 'No History Found');
        return;
      }

      const grouped = new Map<string, ActiveExerciseItem>();
      for (const s of last.sets) {
        const exId = s.exercise?.id || s.exerciseName || s.exercise?.name || `ex-${grouped.size + 1}`;
        const exName = s.exercise?.name || s.exerciseName || 'Exercise';
        const key = String(exId);
        const existing: ActiveExerciseItem = grouped.get(key) || {
          exerciseId: String(s.exercise?.id || exName),
          exerciseName: exName,
          sets: [],
        };
        existing.sets.push({
          setNumber: existing.sets.length + 1,
          setType: (s.setType === 'WARMUP' || s.setType === 'ASSISTED' ? s.setType : 'WORKING') as SetType,
          weightKg: s.weightKg != null ? Number(s.weightKg) : '',
          reps: s.reps != null ? Number(s.reps) : '',
          distanceKm:
            s.distanceMeters != null && Number(s.distanceMeters) > 0
              ? Number((Number(s.distanceMeters) / 1000).toFixed(2))
              : '',
          speedKmh: s.speedKph != null && Number(s.speedKph) > 0 ? Number(s.speedKph) : '',
          inclinePct: s.inclinePercent != null ? Number(s.inclinePercent) : '',
          durationMinutes:
            s.durationSeconds != null && Number(s.durationSeconds) > 0
              ? Number((Number(s.durationSeconds) / 60).toFixed(1))
              : '',
          completed: false,
        });
        grouped.set(key, existing);
      }

      const repeatedExercises = Array.from(grouped.values());
      setActiveSession((prev) => ({
        idempotencyKey: prev?.idempotencyKey || generateIdempotencyKey(),
        sessionName: last.sessionName || 'Repeated Workout',
        startedAt: prev?.startedAt || new Date().toISOString(),
        exercises: repeatedExercises,
      }));
      toast.success(`Loaded ${repeatedExercises.length} exercise${repeatedExercises.length === 1 ? '' : 's'} from your last workout.`, 'Workout Loaded');
    } catch (err) {
      console.error('Failed to load last workout:', err);
      toast.error('Could not load your last workout. Please try again.', 'Load Failed');
    } finally {
      setLoadingLastWorkout(false);
    }
  };

  const handleAddSet = (exerciseIdx: number) => {
    if (!activeSession) return;
    const updatedExercises = [...activeSession.exercises];
    const targetEx = updatedExercises[exerciseIdx];
    if (!targetEx) return;

    const lastSet = targetEx.sets[targetEx.sets.length - 1];

    const newSetNumber = targetEx.sets.length + 1;
    const newWeight = lastSet ? lastSet.weightKg : 50;
    const newReps = lastSet ? lastSet.reps : 10;

    targetEx.sets.push({
      setNumber: newSetNumber,
      weightKg: newWeight,
      reps: newReps,
      completed: false,
    });

    setActiveSession({
      ...activeSession,
      exercises: updatedExercises,
    });
  };

  const handleUpdateSet = (
    exerciseIdx: number,
    setIdx: number,
    field: 'weightKg' | 'reps' | 'inclinePct' | 'speedKmh' | 'distanceKm' | 'durationMinutes' | 'completed' | 'setType',
    val: any
  ) => {
    if (!activeSession) return;
    const updatedExercises = [...activeSession.exercises];
    const targetEx = updatedExercises[exerciseIdx];
    if (!targetEx || !targetEx.sets[setIdx]) return;
    const targetSet = targetEx.sets[setIdx];

    if (field === 'completed') {
      const willComplete = !targetSet.completed;
      targetSet.completed = willComplete;
      if (willComplete) {
        setRestExerciseIdx(exerciseIdx);
        setRestEndAtMs(Date.now() + restDuration * 1000);
        setRestSecondsLeft(restDuration);
      }
    } else if (field === 'setType') {
      targetSet.setType = cycleSetType(targetSet.setType);
    } else if (val === '') {
      targetSet[field] = '';
    } else {
      const parsed = parseFloat(val);
      targetSet[field] = Number.isNaN(parsed) ? '' : Math.max(0, parsed);
    }

    if (getCardioKind(targetEx.exerciseName) === 'runwalk') {
      const dist = Number(targetSet.distanceKm) || 0;
      const mins = Number(targetSet.durationMinutes) || 0;
      const spd = Number(targetSet.speedKmh) || 0;
      if (field === 'distanceKm' && dist > 0 && mins > 0) {
        targetSet.speedKmh = Number((dist / (mins / 60)).toFixed(1));
      } else if (field === 'speedKmh' && spd > 0 && mins > 0) {
        targetSet.distanceKm = Number((spd * (mins / 60)).toFixed(2));
      } else if (field === 'durationMinutes' && mins > 0) {
        if (dist > 0) {
          targetSet.speedKmh = Number((dist / (mins / 60)).toFixed(1));
        } else if (spd > 0) {
          targetSet.distanceKm = Number((spd * (mins / 60)).toFixed(2));
        }
      }
    }

    setActiveSession({
      ...activeSession,
      exercises: updatedExercises,
    });
  };

  const handleDeleteSet = (exerciseIdx: number, setIdx: number) => {
    if (!activeSession) return;
    const updatedExercises = [...activeSession.exercises];
    const targetEx = updatedExercises[exerciseIdx];
    if (!targetEx) return;
    targetEx.sets.splice(setIdx, 1);

    // Re-number sets
    targetEx.sets.forEach((s, i) => {
      s.setNumber = i + 1;
    });

    setActiveSession({
      ...activeSession,
      exercises: updatedExercises,
    });
  };

  const handleDeleteExercise = (exerciseIdx: number) => {
    if (!activeSession) return;
    const updatedExercises = [...activeSession.exercises];
    updatedExercises.splice(exerciseIdx, 1);
    if (restExerciseIdx !== null) {
      if (restExerciseIdx === exerciseIdx) {
        setRestExerciseIdx(null);
        setRestEndAtMs(null);
        setRestSecondsLeft(null);
      } else if (restExerciseIdx > exerciseIdx) {
        setRestExerciseIdx(restExerciseIdx - 1);
      }
    }
    setActiveSession({
      ...activeSession,
      exercises: updatedExercises,
    });
  };

  const persistSession = async (sessionToSave: ActiveSessionData) => {
    if (finishing) return;
    setFinishing(true);

    // Ensure a stable idempotency key is persisted on the local draft before sending,
    // so retries after network/server failures never create duplicate sessions.
    const idempotencyKey = sessionToSave.idempotencyKey || generateIdempotencyKey();
    if (!activeSession?.idempotencyKey) {
      setActiveSession((prev) => (prev ? { ...prev, idempotencyKey } : prev));
    }

    try {
      // Calculate working volume (exclude WARMUP, ASSISTED, and cardio)
      let totalVolumeKg = 0;
      sessionToSave.exercises.forEach((ex) => {
        if (getCardioKind(ex.exerciseName)) return;
        ex.sets.forEach((s) => {
          if (s.completed && s.setType !== 'WARMUP' && s.setType !== 'ASSISTED') {
            totalVolumeKg += (Number(s.weightKg) || 0) * (Number(s.reps) || 0);
          }
        });
      });

      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const setsPayload = sessionToSave.exercises.flatMap((ex) => {
        const exerciseRef = uuidPattern.test(ex.exerciseId)
          ? { id: ex.exerciseId }
          : { name: ex.exerciseName };
        const cardio = getCardioKind(ex.exerciseName);

        return ex.sets.map((s) => {
          const durationSec =
            s.durationMinutes !== undefined && s.durationMinutes !== ''
              ? Math.round(Number(s.durationMinutes) * 60)
              : undefined;
          const distanceMeters =
            cardio && s.distanceKm !== undefined && s.distanceKm !== ''
              ? Math.round(Number(s.distanceKm) * 1000 * 100) / 100
              : undefined;
          const speedKph =
            cardio && s.speedKmh !== undefined && s.speedKmh !== ''
              ? Number(s.speedKmh)
              : undefined;
          const inclinePercent =
            cardio && s.inclinePct !== undefined && s.inclinePct !== ''
              ? Number(s.inclinePct)
              : undefined;

          return {
            exercise: exerciseRef,
            setNumber: s.setNumber,
            setType: s.setType || 'WORKING',
            weightKg: cardio ? 0 : Number(s.weightKg) || 0,
            reps: cardio === 'treadmill' || cardio === 'cycle' ? 0 : Number(s.reps) || 0,
            durationSeconds: durationSec,
            distanceMeters,
            speedKph,
            inclinePercent,
            completed: s.completed,
          };
        });
      });

      const totalCardioMinutes = sessionToSave.exercises.reduce((sum, ex) => {
        if (!getCardioKind(ex.exerciseName)) return sum;
        return (
          sum +
          ex.sets.reduce(
            (sSum, s) => sSum + (s.durationMinutes !== undefined && s.durationMinutes !== '' ? Number(s.durationMinutes) || 0 : 0),
            0
          )
        );
      }, 0);

      const payload = {
        planId: sessionToSave.planId || null,
        idempotencyKey,
        sessionName: sessionToSave.sessionName,
        startedAt: sessionToSave.startedAt,
        completedAt: new Date().toISOString(),
        durationMinutes: Math.max(1, Math.ceil(elapsedSeconds / 60), Math.round(totalCardioMinutes)),
        totalVolumeKg: Math.round(totalVolumeKg),
        notes: `Completed workout session with ${sessionToSave.exercises.length} ${sessionToSave.exercises.length === 1 ? 'exercise' : 'exercises'}.`,
        sets: setsPayload,
      };

      await workoutApi.startWorkoutSession(payload, { idempotencyKey });

      // Clear local draft ONLY after the single transactional save succeeds.
      setUnfinishedDialogCount(null);
      setActiveSession(null);
      toast.success('Workout session saved to history.', 'Workout Complete');
      onSessionFinished();
    } catch (err: any) {
      console.error('Failed to save completed workout session:', err);
      const msg =
        err?.response?.data?.message ||
        'Could not save workout session. Your draft has been kept—please retry.';
      toast.error(msg, 'Save Error');
    } finally {
      setFinishing(false);
    }
  };

  const handleFinishSession = async () => {
    if (!activeSession || finishing) return;
    const totalSets = activeSession.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
    if (activeSession.exercises.length === 0 || totalSets === 0) {
      toast.info('Add at least one exercise before finishing the workout.', 'Empty Session');
      return;
    }
    const unfinishedCount = activeSession.exercises.reduce(
      (count, ex) => count + ex.sets.filter((s) => !s.completed).length,
      0
    );
    if (unfinishedCount > 0) {
      setUnfinishedDialogCount(unfinishedCount);
      return;
    }
    await persistSession(activeSession);
  };

  const handleCompleteUnfinishedAndSave = async () => {
    if (!activeSession) return;
    const completedSession: ActiveSessionData = {
      ...activeSession,
      exercises: activeSession.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => (s.completed ? s : { ...s, completed: true })),
      })),
    };
    setUnfinishedDialogCount(null);
    await persistSession(completedSession);
  };

  const handleDiscardUnfinishedAndSave = async () => {
    if (!activeSession) return;
    const filteredExercises = activeSession.exercises
      .map((ex) => {
        const completedSets = ex.sets
          .filter((s) => s.completed)
          .map((s, idx) => ({ ...s, setNumber: idx + 1 }));
        return { ...ex, sets: completedSets };
      })
      .filter((ex) => ex.sets.length > 0);

    if (filteredExercises.length === 0) {
      setUnfinishedDialogCount(null);
      toast.info(
        'No completed sets remain to save. Continue your workout or discard the session.',
        'Nothing to Save'
      );
      return;
    }

    const filteredSession: ActiveSessionData = {
      ...activeSession,
      exercises: filteredExercises,
    };
    setUnfinishedDialogCount(null);
    await persistSession(filteredSession);
  };

  if (!activeSession) {
    return (
      <div className="py-16 px-4 text-center space-y-5 bg-surface-50 dark:bg-surface-950 rounded-2xl border border-surface-200 dark:border-surface-800">
        <span className="text-4xl">⏱</span>
        <div className="space-y-1.5">
          <h3 className="text-xl font-bold text-surface-900 dark:text-surface-100">No Active Session Running</h3>
          <p className="text-xs text-surface-500 dark:text-surface-400 max-w-sm mx-auto">
            Start with an empty session, repeat your last workout, or launch one of your saved templates.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => handleStartNewSession('Live Workout')}
            className="px-5 py-2.5 bg-brand-600 hover:bg-brand-500 text-white rounded-xl text-xs font-bold transition-all shadow-lg shadow-brand-600/20 cursor-pointer"
          >
            + Start Empty Session
          </button>
          <button
            type="button"
            onClick={handleRepeatLastWorkout}
            disabled={loadingLastWorkout}
            className="px-5 py-2.5 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-100 border border-surface-300 dark:border-surface-700 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
          >
            {loadingLastWorkout ? 'Loading...' : '↻ Repeat Last Workout'}
          </button>
          {onStartFromTemplate && (
            <button
              type="button"
              onClick={onStartFromTemplate}
              className="px-5 py-2.5 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-100 border border-surface-300 dark:border-surface-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
            >
              📋 Start from Template
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Session Top Bar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-surface-50 dark:bg-surface-950 p-4 sm:p-5 rounded-2xl border border-surface-200 dark:border-surface-800 shadow-xl">
        <div>
          <input
            type="text"
            value={activeSession.sessionName}
            onChange={(e) => setActiveSession({ ...activeSession, sessionName: e.target.value })}
            className="text-xl font-bold text-surface-900 dark:text-surface-100 bg-transparent border-b border-transparent hover:border-surface-700 focus:border-brand-500 focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <p className="text-sm text-brand-500 dark:text-brand-400 font-mono font-bold">
                Time: {formatTimer(elapsedSeconds)}
              </p>
            </div>
            <p className="text-sm text-emerald-600 dark:text-emerald-400 font-mono font-bold">
              Volume: {liveTotalVolume.toLocaleString()} kg
            </p>
          </div>
        </div>

        <div className="flex w-full sm:w-auto items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveSession(null);
              toast.info('Active workout session discarded.', 'Session Discarded');
            }}
            disabled={finishing}
            className="px-3.5 py-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
          >
            Discard
          </button>
          <button
            onClick={handleFinishSession}
            disabled={finishing}
            className="flex-1 sm:flex-none px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all shadow-lg shadow-emerald-600/20 cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {finishing ? 'Saving...' : '✓ Finish Workout Session'}
          </button>
        </div>
      </div>

      {/* Exercises Logger List */}
      {activeSession.exercises.length === 0 ? (
        <div className="py-14 px-5 text-center space-y-4 bg-surface-50 dark:bg-surface-950 rounded-2xl border-2 border-dashed border-surface-200 dark:border-surface-800">
          <div className="space-y-1">
            <h4 className="text-base font-bold text-surface-900 dark:text-surface-100">
              Empty Session Ready
            </h4>
            <p className="text-xs text-surface-500 dark:text-surface-400 max-w-sm mx-auto">
              Choose how you&apos;d like to build this workout.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenExercisePicker}
              className="px-5 py-2.5 bg-brand-600 hover:bg-brand-500 text-white rounded-xl text-xs font-bold transition-all shadow-lg shadow-brand-600/20 cursor-pointer"
            >
              ➕ Add Exercise
            </button>
            <button
              type="button"
              onClick={handleRepeatLastWorkout}
              disabled={loadingLastWorkout}
              className="px-5 py-2.5 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-100 border border-surface-300 dark:border-surface-700 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
            >
              {loadingLastWorkout ? 'Loading...' : '↻ Repeat Last Workout'}
            </button>
            {onStartFromTemplate && (
              <button
                type="button"
                onClick={onStartFromTemplate}
                className="px-5 py-2.5 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-100 border border-surface-300 dark:border-surface-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                📋 Start from Template
              </button>
            )}
          </div>
        </div>
      ) : (
      <div className="space-y-5">
        {activeSession.exercises.map((exItem, exIdx) => {
          const exCardio = getCardioKind(exItem.exerciseName);
          const exVolume = exCardio
            ? 0
            : Math.round(
                exItem.sets.reduce((sum, s) => {
                  if (s.completed && s.setType !== 'WARMUP' && s.setType !== 'ASSISTED') {
                    return sum + (Number(s.weightKg) || 0) * (Number(s.reps) || 0);
                  }
                  return sum;
                }, 0)
              );
          const prevPerf = prevPerformanceMap[exItem.exerciseName.trim().toLowerCase()];
          return (
          <div
            key={exIdx}
            className="bg-surface-50 dark:bg-surface-950 rounded-2xl border border-surface-200 dark:border-surface-800 overflow-hidden shadow-lg"
          >
            <div className="p-3 sm:p-4 bg-white dark:bg-surface-900 border-b border-surface-200 dark:border-surface-800 space-y-2.5">
              <div className="flex justify-between items-center gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-base font-bold text-surface-900 dark:text-surface-100">{exItem.exerciseName}</h4>
                    {prevPerf && (
                      <span className="px-2 py-0.5 rounded-md bg-surface-100 dark:bg-surface-800 text-[10px] font-mono font-semibold text-surface-600 dark:text-surface-300 leading-relaxed">
                        Last: {prevPerf}
                      </span>
                    )}
                    {!exCardio && exVolume > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-[10px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        {exVolume.toLocaleString()} kg vol
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteExercise(exIdx)}
                  className="inline-flex items-center justify-center p-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 transition-all cursor-pointer shrink-0"
                  title="Remove exercise"
                  aria-label="Remove exercise"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                    />
                  </svg>
                </button>
              </div>

              {restSecondsLeft !== null && restExerciseIdx === exIdx && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-500/35 bg-brand-500/5 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-lg text-xs ${
                        restSecondsLeft === 0
                          ? 'bg-emerald-500 text-white'
                          : 'bg-brand-600/15 text-brand-600 dark:text-brand-400'
                      }`}
                    >
                      {restSecondsLeft === 0 ? '✓' : '⏱'}
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                      {restSecondsLeft === 0 ? 'Rest Complete' : 'Rest'}
                    </span>
                    <span className="font-mono text-sm font-bold text-surface-900 dark:text-surface-100">
                      {restSecondsLeft === 0 ? 'Go!' : formatTimer(restSecondsLeft)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {[60, 90, 120, 180].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => {
                          const now = Date.now();
                          const nextEnd =
                            restEndAtMs !== null && restEndAtMs > now
                              ? Math.max(now, restEndAtMs + (sec - restDuration) * 1000)
                              : now + sec * 1000;
                          setRestDuration(sec);
                          setRestEndAtMs(nextEnd);
                          const nextLeft = Math.ceil((nextEnd - now) / 1000);
                          setRestSecondsLeft(nextLeft > 0 ? nextLeft : 0);
                        }}
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold cursor-pointer ${
                          restDuration === sec
                            ? 'bg-brand-600 text-white'
                            : 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const base = Math.max(Date.now(), restEndAtMs ?? Date.now());
                        const nextEnd = base + 30000;
                        setRestEndAtMs(nextEnd);
                        setRestSecondsLeft(Math.ceil((nextEnd - Date.now()) / 1000));
                      }}
                      className="px-2 py-0.5 rounded-md bg-surface-100 dark:bg-surface-800 text-[10px] font-bold text-surface-700 dark:text-surface-200 cursor-pointer"
                    >
                      +30s
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRestEndAtMs(null);
                        setRestSecondsLeft(null);
                        setRestExerciseIdx(null);
                      }}
                      className="px-2 py-0.5 rounded-md bg-red-500/15 text-[10px] font-bold text-red-600 dark:text-red-400 cursor-pointer"
                    >
                      Skip
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="p-2.5 sm:p-4 space-y-2.5 sm:space-y-3">
              {(() => {
                const cardio = getCardioKind(exItem.exerciseName);
                if (cardio === 'treadmill') {
                  return (
                    <>
                      <div className="grid grid-cols-[44px_1fr_1fr_1fr_36px_26px] gap-1.5 text-[10px] sm:text-[11px] font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider text-center border-b border-surface-200 dark:border-surface-800 pb-2">
                        <div>Set</div>
                        <div>Incl %</div>
                        <div>km/h</div>
                        <div>Min</div>
                        <div>Done</div>
                        <div></div>
                      </div>
                      {exItem.sets.map((set, setIdx) => (
                        <div
                          key={setIdx}
                          className={`grid grid-cols-[44px_1fr_1fr_1fr_36px_26px] gap-1.5 items-center p-1 rounded-xl transition-colors ${
                            set.completed ? 'bg-emerald-500/10 border border-emerald-500/20' : ''
                          }`}
                        >
                          <div className="text-center font-bold text-surface-600 dark:text-surface-300 text-sm font-mono">
                            {set.setNumber}
                          </div>
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.5"
                            min="0"
                            placeholder="0"
                            value={set.inclinePct ?? ''}
                            onChange={(e) => handleUpdateSet(exIdx, setIdx, 'inclinePct', e.target.value)}
                            className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center text-surface-900 dark:text-surface-100 text-sm font-mono [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.5"
                            min="0"
                            placeholder="0"
                            value={set.speedKmh ?? ''}
                            onChange={(e) => handleUpdateSet(exIdx, setIdx, 'speedKmh', e.target.value)}
                            className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center text-surface-900 dark:text-surface-100 text-sm font-mono [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            placeholder="20"
                            value={set.durationMinutes ?? ''}
                            onChange={(e) => handleUpdateSet(exIdx, setIdx, 'durationMinutes', e.target.value)}
                            className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center text-surface-900 dark:text-surface-100 text-sm font-mono [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => handleUpdateSet(exIdx, setIdx, 'completed', null)}
                              aria-label={set.completed ? 'Mark set incomplete' : 'Mark set complete'}
                              aria-pressed={set.completed}
                              className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs transition-all cursor-pointer border-2 ${
                                set.completed
                                  ? 'bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/30'
                                  : 'bg-white dark:bg-surface-900 border-surface-300 dark:border-surface-600 hover:border-emerald-500'
                              }`}
                            >
                              {set.completed ? '✓' : ''}
                            </button>
                          </div>
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteSet(exIdx, setIdx)}
                              className="px-1.5 py-1 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 text-xs font-bold cursor-pointer"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </>
                  );
                }

                if (cardio === 'runwalk') {
                  return (
                    <>
                      <div className="grid grid-cols-[44px_1fr_1fr_1fr_36px_26px] gap-1.5 text-[10px] sm:text-[11px] font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider text-center border-b border-surface-200 dark:border-surface-800 pb-2">
                        <div>Set</div>
                        <div>km</div>
                        <div>km/h</div>
                        <div>Min</div>
                        <div>Done</div>
                        <div></div>
                      </div>
                      {exItem.sets.map((set, setIdx) => (
                        <div
                          key={setIdx}
                          className={`grid grid-cols-[44px_1fr_1fr_1fr_36px_26px] gap-1.5 items-center p-1 rounded-xl transition-colors ${
                            set.completed ? 'bg-emerald-500/10 border border-emerald-500/20' : ''
                          }`}
                        >
                          <div className="text-center font-bold text-surface-600 dark:text-surface-300 text-sm font-mono">
                            {set.setNumber}
                          </div>
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            placeholder="5.0"
                            value={set.distanceKm ?? ''}
                            onChange={(e) => handleUpdateSet(exIdx, setIdx, 'distanceKm', e.target.value)}
                            className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center text-surface-900 dark:text-surface-100 text-sm font-mono [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.1"
                            min="0"
                            placeholder="8.0"
                            value={set.speedKmh ?? ''}
                            onChange={(e) => handleUpdateSet(exIdx, setIdx, 'speedKmh', e.target.value)}
                            className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center text-surface-900 dark:text-surface-100 text-sm font-mono [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.1"
                            min="0"
                            placeholder="30"
                            value={set.durationMinutes ?? ''}
                            onChange={(e) => handleUpdateSet(exIdx, setIdx, 'durationMinutes', e.target.value)}
                            className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center text-surface-900 dark:text-surface-100 text-sm font-mono [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => handleUpdateSet(exIdx, setIdx, 'completed', null)}
                              aria-label={set.completed ? 'Mark set incomplete' : 'Mark set complete'}
                              aria-pressed={set.completed}
                              className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs transition-all cursor-pointer border-2 ${
                                set.completed
                                  ? 'bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/30'
                                  : 'bg-white dark:bg-surface-900 border-surface-300 dark:border-surface-600 hover:border-emerald-500'
                              }`}
                            >
                              {set.completed ? '✓' : ''}
                            </button>
                          </div>
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteSet(exIdx, setIdx)}
                              className="px-1.5 py-1 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 text-xs font-bold cursor-pointer"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                      {exItem.sets.some((s) => formatLivePace(s.speedKmh, s.distanceKm, s.durationMinutes)) && (
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono text-right pr-2">
                          Pace:{' '}
                          {exItem.sets
                            .map((s) => formatLivePace(s.speedKmh, s.distanceKm, s.durationMinutes))
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </>
                  );
                }

                if (cardio === 'cycle' || cardio === 'step') {
                  return (
                    <>
                      <div className="grid grid-cols-[52px_1fr_1fr_38px_28px] gap-1.5 text-[11px] font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider text-center border-b border-surface-200 dark:border-surface-800 pb-2">
                        <div>Set</div>
                        <div>Time (min)</div>
                        <div>{cardio === 'step' ? 'Steps/Reps' : 'Notes'}</div>
                        <div>Done</div>
                        <div></div>
                      </div>
                      {exItem.sets.map((set, setIdx) => (
                        <div
                          key={setIdx}
                          className={`grid grid-cols-[52px_1fr_1fr_38px_28px] gap-1.5 items-center p-1 rounded-xl transition-colors ${
                            set.completed ? 'bg-emerald-500/10 border border-emerald-500/20' : ''
                          }`}
                        >
                          <div className="text-center font-bold text-surface-600 dark:text-surface-300 text-sm font-mono">
                            {set.setNumber}
                          </div>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            placeholder="15"
                            value={set.durationMinutes ?? ''}
                            onChange={(e) => handleUpdateSet(exIdx, setIdx, 'durationMinutes', e.target.value)}
                            className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1.5 py-1.5 text-center text-surface-900 dark:text-surface-100 text-sm font-mono [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          {cardio === 'step' ? (
                            <input
                              type="number"
                              inputMode="numeric"
                              min="0"
                              placeholder="0"
                              value={set.reps}
                              onChange={(e) => handleUpdateSet(exIdx, setIdx, 'reps', e.target.value)}
                              className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1.5 py-1.5 text-center text-surface-900 dark:text-surface-100 text-sm font-mono [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                          ) : (
                            <div className="text-center text-xs text-surface-400">Cardio</div>
                          )}
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => handleUpdateSet(exIdx, setIdx, 'completed', null)}
                              aria-label={set.completed ? 'Mark set incomplete' : 'Mark set complete'}
                              aria-pressed={set.completed}
                              className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs transition-all cursor-pointer border-2 ${
                                set.completed
                                  ? 'bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/30'
                                  : 'bg-white dark:bg-surface-900 border-surface-300 dark:border-surface-600 hover:border-emerald-500'
                              }`}
                            >
                              {set.completed ? '✓' : ''}
                            </button>
                          </div>
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteSet(exIdx, setIdx)}
                              className="px-1.5 py-1 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 text-xs font-bold cursor-pointer"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </>
                  );
                }

                return (
                  <>
                    {/* Header row */}
                    <div className="grid grid-cols-[46px_1fr_1fr_32px_26px] sm:grid-cols-5 gap-1 sm:gap-2 text-[10px] sm:text-[11px] font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider text-center border-b border-surface-200 dark:border-surface-800 pb-2">
                      <div>Set</div>
                      <div>kg</div>
                      <div>Reps</div>
                      <div>Done</div>
                      <div></div>
                    </div>

                    {/* Set rows */}
                    {exItem.sets.map((set, setIdx) => (
                      <div
                        key={setIdx}
                        className={`grid grid-cols-[46px_1fr_1fr_32px_26px] sm:grid-cols-5 gap-1 sm:gap-2 items-center px-0.5 py-1 sm:p-1 rounded-xl transition-colors ${
                          set.completed ? 'bg-emerald-500/10 border border-emerald-500/20' : ''
                        }`}
                      >
                        <div className="flex flex-col items-center justify-center gap-0.5">
                          <span className="font-bold text-surface-600 dark:text-surface-300 text-sm font-mono">
                            {set.setNumber}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUpdateSet(exIdx, setIdx, 'setType', null)}
                            className={`px-1 py-0.5 rounded text-[8px] sm:text-[9px] font-bold uppercase tracking-wider cursor-pointer ${
                              set.setType === 'WARMUP'
                                ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40'
                                : set.setType === 'ASSISTED'
                                ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                                : 'bg-surface-100 dark:bg-surface-800 text-surface-400 hover:text-surface-200'
                            }`}
                            title="Cycle set type: WORK -> WARMUP -> ASSISTED (assistance weight)"
                          >
                            {set.setType === 'WARMUP'
                              ? 'WARM'
                              : set.setType === 'ASSISTED'
                              ? 'ASST'
                              : 'WORK'}
                          </button>
                        </div>
                        <div className="flex justify-center min-w-0">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.5"
                            min="0"
                            placeholder="0"
                            value={set.weightKg}
                            style={{ width: getAutoWidth(set.weightKg, 5), maxWidth: '100%' }}
                            onChange={(e) => handleUpdateSet(exIdx, setIdx, 'weightKg', e.target.value)}
                            className="bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1 text-center text-surface-900 dark:text-surface-100 text-sm sm:text-base font-semibold font-mono focus:outline-none focus:border-brand-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none transition-[width] duration-100"
                          />
                        </div>
                        <div className="flex justify-center min-w-0">
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            placeholder="0"
                            value={set.reps}
                            style={{ width: getAutoWidth(set.reps, 4), maxWidth: '100%' }}
                            onChange={(e) => handleUpdateSet(exIdx, setIdx, 'reps', e.target.value)}
                            className="bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1 text-center text-surface-900 dark:text-surface-100 text-sm sm:text-base font-semibold font-mono focus:outline-none focus:border-brand-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none transition-[width] duration-100"
                          />
                        </div>
                        <div className="flex justify-center">
                          <button
                            type="button"
                            onClick={() => handleUpdateSet(exIdx, setIdx, 'completed', null)}
                            aria-label={set.completed ? 'Mark set incomplete' : 'Mark set complete'}
                            aria-pressed={set.completed}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs transition-all cursor-pointer border-2 ${
                              set.completed
                                ? 'bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/30'
                                : 'bg-white dark:bg-surface-900 border-surface-300 dark:border-surface-600 hover:border-emerald-500'
                            }`}
                          >
                            {set.completed ? '✓' : ''}
                          </button>
                        </div>
                        <div className="flex justify-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteSet(exIdx, setIdx)}
                            className="w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 text-[11px] font-bold transition-all cursor-pointer"
                            title="Remove set"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    ))}
                  </>
                );
              })()}

              <button
                type="button"
                onClick={() => handleAddSet(exIdx)}
                className="w-full mt-2 py-2 border border-dashed border-surface-700 text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 hover:border-surface-600 rounded-xl text-xs font-semibold transition-all cursor-pointer"
              >
                + Add Set
              </button>
            </div>
          </div>
          );
        })}
      </div>
      )}

      {activeSession.exercises.length > 0 && (
        <button
          onClick={onOpenExercisePicker}
          className="w-full py-3.5 bg-surface-50 dark:bg-surface-950 hover:bg-surface-100 dark:hover:bg-surface-900 text-brand-600 dark:text-brand-400 border border-surface-200 dark:border-surface-800 hover:border-brand-500 rounded-2xl font-bold text-sm transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg"
        >
          <span>➕</span> Add Exercise to Workout
        </button>
      )}

      {unfinishedDialogCount !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unfinished-sets-title"
          onClick={() => setUnfinishedDialogCount(null)}
        >
          <div
            className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-2">
              <h3
                id="unfinished-sets-title"
                className="text-lg font-bold text-surface-900 dark:text-surface-100"
              >
                Unfinished Sets Remaining
              </h3>
              <p className="text-sm text-surface-600 dark:text-surface-300">
                You have{' '}
                <span className="font-bold text-surface-900 dark:text-surface-100">
                  {unfinishedDialogCount} unfinished set{unfinishedDialogCount === 1 ? '' : 's'}
                </span>
                . Would you like to complete them, discard them, or continue with your workout?
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleCompleteUnfinishedAndSave}
                disabled={finishing}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
              >
                Complete Them &amp; Save
              </button>
              <button
                type="button"
                onClick={handleDiscardUnfinishedAndSave}
                disabled={finishing}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
              >
                Discard Unfinished &amp; Save
              </button>
              <button
                type="button"
                onClick={() => setUnfinishedDialogCount(null)}
                disabled={finishing}
                className="w-full py-2.5 px-4 rounded-xl bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-100 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
              >
                Continue Workout
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
