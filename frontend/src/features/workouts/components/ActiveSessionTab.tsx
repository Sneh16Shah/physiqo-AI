import React, { useState, useEffect } from 'react';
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
}

export const ActiveSessionTab: React.FC<Props> = ({
  activeSession,
  setActiveSession,
  onSessionFinished,
  onOpenExercisePicker,
}) => {
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [finishing, setFinishing] = useState<boolean>(false);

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
    return () => clearInterval(interval);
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

  const handleStartNewSession = (name: string = 'Custom Workout') => {
    setActiveSession({
      idempotencyKey: generateIdempotencyKey(),
      sessionName: name,
      startedAt: new Date().toISOString(),
      exercises: [
        {
          exerciseId: 'default-bench',
          exerciseName: 'Bench Press',
          sets: [
            { setNumber: 1, weightKg: 60, reps: 10, completed: false },
            { setNumber: 2, weightKg: 70, reps: 8, completed: false },
            { setNumber: 3, weightKg: 80, reps: 6, completed: false },
          ],
        },
      ],
    });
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
      targetSet.completed = !targetSet.completed;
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
    setActiveSession({
      ...activeSession,
      exercises: updatedExercises,
    });
  };

  const handleFinishSession = async () => {
    if (!activeSession || finishing) return;
    setFinishing(true);

    // Ensure a stable idempotency key is persisted on the local draft before sending,
    // so retries after network/server failures never create duplicate sessions.
    const idempotencyKey = activeSession.idempotencyKey || generateIdempotencyKey();
    if (!activeSession.idempotencyKey) {
      setActiveSession((prev) => (prev ? { ...prev, idempotencyKey } : prev));
    }

    try {
      // Calculate working volume (exclude WARMUP, ASSISTED, and cardio)
      let totalVolumeKg = 0;
      activeSession.exercises.forEach((ex) => {
        if (getCardioKind(ex.exerciseName)) return;
        ex.sets.forEach((s) => {
          if (s.completed && s.setType !== 'WARMUP' && s.setType !== 'ASSISTED') {
            totalVolumeKg += (Number(s.weightKg) || 0) * (Number(s.reps) || 0);
          }
        });
      });

      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const setsPayload = activeSession.exercises.flatMap((ex) => {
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

      const payload = {
        planId: activeSession.planId || null,
        idempotencyKey,
        sessionName: activeSession.sessionName,
        startedAt: activeSession.startedAt,
        completedAt: new Date().toISOString(),
        durationMinutes: Math.max(1, Math.ceil(elapsedSeconds / 60)),
        totalVolumeKg: Math.round(totalVolumeKg),
        notes: `Completed workout session with ${activeSession.exercises.length} exercises.`,
        sets: setsPayload,
      };

      await workoutApi.startWorkoutSession(payload, { idempotencyKey });

      // Clear local draft ONLY after the single transactional save succeeds.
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

  if (!activeSession) {
    return (
      <div className="py-20 text-center space-y-4 bg-surface-50 dark:bg-surface-950 rounded-2xl border border-surface-200 dark:border-surface-800">
        <span className="text-4xl">⏱</span>
        <h3 className="text-xl font-bold text-surface-900 dark:text-surface-100">No Active Session Running</h3>
        <p className="text-xs text-surface-500 dark:text-surface-400 max-w-sm mx-auto">
          Start a new workout session from your routines or kick off an empty session now.
        </p>
        <button
          onClick={() => handleStartNewSession('Live Workout')}
          className="px-6 py-3 bg-brand-600 hover:bg-brand-500 text-white rounded-xl text-xs font-bold transition-all shadow-lg shadow-brand-600/20 cursor-pointer"
        >
          + Start Empty Session
        </button>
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
          <div className="flex items-center gap-2 mt-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <p className="text-sm text-brand-400 font-mono font-bold">
              Time: {formatTimer(elapsedSeconds)}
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
      <div className="space-y-5">
        {activeSession.exercises.map((exItem, exIdx) => (
          <div
            key={exIdx}
            className="bg-surface-50 dark:bg-surface-950 rounded-2xl border border-surface-200 dark:border-surface-800 overflow-hidden shadow-lg"
          >
            <div className="p-4 bg-white dark:bg-surface-900 border-b border-surface-200 dark:border-surface-800 flex justify-between items-center">
              <h4 className="text-base font-bold text-surface-900 dark:text-surface-100">{exItem.exerciseName}</h4>
              <button
                type="button"
                onClick={() => handleDeleteExercise(exIdx)}
                className="inline-flex items-center justify-center p-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 transition-all cursor-pointer"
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

            <div className="p-4 space-y-3">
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
                              className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs cursor-pointer ${
                                set.completed
                                  ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/30'
                                  : 'bg-surface-100 dark:bg-surface-800 text-surface-500'
                              }`}
                            >
                              ✓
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
                              className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs cursor-pointer ${
                                set.completed
                                  ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/30'
                                  : 'bg-surface-100 dark:bg-surface-800 text-surface-500'
                              }`}
                            >
                              ✓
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
                              className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs cursor-pointer ${
                                set.completed
                                  ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/30'
                                  : 'bg-surface-100 dark:bg-surface-800 text-surface-500'
                              }`}
                            >
                              ✓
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
                    <div className="grid grid-cols-[58px_minmax(64px,1fr)_minmax(52px,1fr)_38px_28px] sm:grid-cols-5 gap-1.5 sm:gap-2 text-[11px] font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider text-center border-b border-surface-200 dark:border-surface-800 pb-2">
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
                        className={`grid grid-cols-[58px_minmax(64px,1fr)_minmax(52px,1fr)_38px_28px] sm:grid-cols-5 gap-1.5 sm:gap-2 items-center p-1 rounded-xl transition-colors ${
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
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider cursor-pointer ${
                              set.setType === 'WARMUP'
                                ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40'
                                : set.setType === 'ASSISTED'
                                ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                                : 'bg-surface-100 dark:bg-surface-800 text-surface-400 hover:text-surface-200'
                            }`}
                            title="Cycle set type: WORK -> WARMUP -> ASSISTED (assistance weight)"
                          >
                            {set.setType === 'WARMUP'
                              ? 'WARMUP'
                              : set.setType === 'ASSISTED'
                              ? 'ASSISTED'
                              : 'WORK'}
                          </button>
                        </div>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.5"
                          min="0"
                          placeholder="0"
                          value={set.weightKg}
                          onChange={(e) => handleUpdateSet(exIdx, setIdx, 'weightKg', e.target.value)}
                          className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1.5 py-1.5 text-center text-surface-900 dark:text-surface-100 text-sm font-mono focus:outline-none focus:border-brand-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          placeholder="0"
                          value={set.reps}
                          onChange={(e) => handleUpdateSet(exIdx, setIdx, 'reps', e.target.value)}
                          className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1.5 py-1.5 text-center text-surface-900 dark:text-surface-100 text-sm font-mono focus:outline-none focus:border-brand-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <div className="flex justify-center">
                          <button
                            type="button"
                            onClick={() => handleUpdateSet(exIdx, setIdx, 'completed', null)}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs transition-all cursor-pointer ${
                              set.completed
                                ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/30'
                                : 'bg-surface-100 dark:bg-surface-800 text-surface-500 dark:text-surface-400 hover:bg-surface-200 dark:hover:bg-surface-700 hover:text-surface-900 dark:hover:text-surface-100'
                            }`}
                          >
                            ✓
                          </button>
                        </div>
                        <div className="flex justify-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteSet(exIdx, setIdx)}
                            className="px-2 py-1 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 text-xs font-bold transition-all cursor-pointer"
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
        ))}
      </div>

      <button
        onClick={onOpenExercisePicker}
        className="w-full py-3.5 bg-surface-50 dark:bg-surface-950 hover:bg-surface-100 dark:hover:bg-surface-900 text-brand-600 dark:text-brand-400 border border-surface-200 dark:border-surface-800 hover:border-brand-500 rounded-2xl font-bold text-sm transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg"
      >
        <span>➕</span> Add Exercise to Workout
      </button>
    </div>
  );
};
