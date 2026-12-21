import React, { useState, useEffect } from 'react';
import { WorkoutPlansTab, WorkoutPlan } from './components/WorkoutPlansTab';
import { ActiveSessionTab, ActiveSessionData } from './components/ActiveSessionTab';
import { WorkoutHistoryTab } from './components/WorkoutHistoryTab';
import { ExerciseLibraryTab, Exercise } from './components/ExerciseLibraryTab';
import { WorkoutTrendsTab } from './components/WorkoutTrendsTab';
import { workoutApi } from '../../api/workout.api';
import { downloadWorkoutSummaryPdf } from '../../utils/workoutPdfReport';
import { toast } from '../../stores/toastStore';

const ACTIVE_SESSION_STORAGE_KEY = 'physiqo_active_workout_session';

const parseTargetReps = (repsStr?: string): number => {
  if (!repsStr) return 10;
  const match = repsStr.match(/(\d+)/);
  return match?.[1] ? Math.max(1, parseInt(match[1], 10)) : 10;
};

const createIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ws-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

const WorkoutsPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'plans' | 'active' | 'history' | 'trends' | 'library'>('plans');
  const [activeSession, setActiveSession] = useState<ActiveSessionData | null>(() => {
    try {
      const saved = localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [isExercisePickerOpen, setIsExercisePickerOpen] = useState<boolean>(false);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  useEffect(() => {
    try {
      if (activeSession) {
        localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(activeSession));
      } else {
        localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota failures
    }
  }, [activeSession]);

  const handleExportSummaryPdf = async () => {
    setExportingPdf(true);
    try {
      const [sessions, plansRes] = await Promise.all([
        workoutApi.getAllWorkoutSessions(),
        workoutApi.getWorkoutPlans(),
      ]);
      const plans = plansRes.data?.content || plansRes.data || [];
      downloadWorkoutSummaryPdf({ sessions, plans });
      toast.success('Exercise summary PDF report downloaded.', 'PDF Exported');
    } catch (err) {
      console.error('Failed to export workout summary PDF:', err);
      toast.error('Could not generate the exercise summary PDF report.', 'Export Failed');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleStartPlanSession = (plan: WorkoutPlan, dayIndex = 0) => {
    const selectedDay = plan.days?.[dayIndex] || plan.days?.[0];
    const planExercises =
      selectedDay?.exercises && selectedDay.exercises.length > 0
        ? selectedDay.exercises.map((ex, idx) => ({
            exerciseId: ex.exercise?.id || ex.exerciseId || `plan-ex-${idx + 1}`,
            exerciseName: ex.exercise?.name || ex.exerciseName || 'Exercise',
            sets: Array.from({ length: ex.targetSets || 3 }, (_, sIdx) => ({
              setNumber: sIdx + 1,
              weightKg: 50,
              reps: parseTargetReps(ex.targetReps),
              completed: false,
            })),
          }))
        : [
            {
              exerciseId: 'plan-ex-1',
              exerciseName: 'Bench Press',
              sets: [
                { setNumber: 1, weightKg: 60, reps: 10, completed: false },
                { setNumber: 2, weightKg: 70, reps: 8, completed: false },
                { setNumber: 3, weightKg: 80, reps: 6, completed: false },
              ],
            },
            {
              exerciseId: 'plan-ex-2',
              exerciseName: 'Incline Dumbbell Press',
              sets: [
                { setNumber: 1, weightKg: 24, reps: 10, completed: false },
                { setNumber: 2, weightKg: 28, reps: 8, completed: false },
              ],
            },
          ];

    const daySuffix = selectedDay?.name || selectedDay?.dayName ? ` — ${selectedDay.name || selectedDay.dayName}` : '';
    setActiveSession({
      planId: plan.id,
      idempotencyKey: createIdempotencyKey(),
      sessionName: `${plan.name}${daySuffix}`,
      startedAt: new Date().toISOString(),
      exercises: planExercises,
    });
    setActiveTab('active');
  };

  const handleAddExerciseToActiveSession = (exercise: Exercise) => {
    if (!activeSession) {
      setActiveSession({
        idempotencyKey: createIdempotencyKey(),
        sessionName: 'Live Workout',
        startedAt: new Date().toISOString(),
        exercises: [
          {
            exerciseId: exercise.id,
            exerciseName: exercise.name,
            sets: [{ setNumber: 1, weightKg: 50, reps: 10, completed: false }],
          },
        ],
      });
    } else {
      setActiveSession({
        ...activeSession,
        exercises: [
          ...activeSession.exercises,
          {
            exerciseId: exercise.id,
            exerciseName: exercise.name,
            sets: [{ setNumber: 1, weightKg: 50, reps: 10, completed: false }],
          },
        ],
      });
    }
    setIsExercisePickerOpen(false);
    setActiveTab('active');
  };

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-surface-900 dark:text-surface-100 tracking-tight">Workout Tracker</h1>
          <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
            Build workout routines, track live sets, and review historical performance
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportSummaryPdf}
            disabled={exportingPdf}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-100 border border-surface-300 dark:border-surface-700 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer disabled:opacity-50"
            title="Download structured exercise summary PDF report for AI analysis"
          >
            <svg className="w-4 h-4 text-brand-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
              />
            </svg>
            <span>{exportingPdf ? 'Generating PDF...' : 'Summary Exercise PDF'}</span>
          </button>

          <button
            onClick={() => {
              if (!activeSession) {
                setActiveSession({
                  sessionName: 'Live Workout',
                  startedAt: new Date().toISOString(),
                  exercises: [
                    {
                      exerciseId: 'default-ex',
                      exerciseName: 'Squat',
                      sets: [{ setNumber: 1, weightKg: 80, reps: 8, completed: false }],
                    },
                  ],
                });
              }
              setActiveTab('active');
            }}
            className="px-5 py-2.5 bg-brand-600 hover:bg-brand-500 text-white rounded-xl text-xs font-bold transition-all shadow-lg shadow-brand-600/20 cursor-pointer"
          >
            {activeSession ? '▶ View Active Session' : '+ Start Quick Session'}
          </button>
        </div>
      </div>

      <div className="flex space-x-2 border-b border-surface-200 dark:border-surface-800 pb-2 overflow-x-auto custom-scrollbar">
        <button
          onClick={() => setActiveTab('plans')}
          className={`px-4 py-2 font-semibold text-xs rounded-xl whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'plans'
              ? 'bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100 shadow-md'
              : 'text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100'
          }`}
        >
          📋 Workout Plans
        </button>

        <button
          onClick={() => setActiveTab('active')}
          className={`px-4 py-2 font-semibold text-xs rounded-xl whitespace-nowrap transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'active'
              ? 'bg-brand-600 text-white shadow-md'
              : 'text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100'
          }`}
        >
          <span>⏱ Active Session</span>
          {activeSession && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>}
        </button>

        <button
          onClick={() => setActiveTab('history')}
          className={`px-4 py-2 font-semibold text-xs rounded-xl whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'history'
              ? 'bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100 shadow-md'
              : 'text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100'
          }`}
        >
          📜 History
        </button>

        <button
          onClick={() => setActiveTab('trends')}
          className={`px-4 py-2 font-semibold text-xs rounded-xl whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'trends'
              ? 'bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100 shadow-md'
              : 'text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100'
          }`}
        >
          📈 Trends &amp; Cardio
        </button>

        <button
          onClick={() => setActiveTab('library')}
          className={`px-4 py-2 font-semibold text-xs rounded-xl whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'library'
              ? 'bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100 shadow-md'
              : 'text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100'
          }`}
        >
          🏋️‍♂️ Exercise Library
        </button>
      </div>

      <div className="bg-white dark:bg-surface-900 p-5 sm:p-6 rounded-2xl border border-surface-200 dark:border-surface-800 min-h-[500px] shadow-2xl">
        {activeTab === 'plans' && <WorkoutPlansTab onStartPlanSession={handleStartPlanSession} />}

        {activeTab === 'active' && (
          <ActiveSessionTab
            activeSession={activeSession}
            setActiveSession={setActiveSession}
            onSessionFinished={() => setActiveTab('history')}
            onOpenExercisePicker={() => setIsExercisePickerOpen(true)}
          />
        )}

        {activeTab === 'history' && <WorkoutHistoryTab />}

        {activeTab === 'trends' && <WorkoutTrendsTab />}

        {activeTab === 'library' && (
          <ExerciseLibraryTab onSelectForActiveSession={handleAddExerciseToActiveSession} />
        )}
      </div>

      {isExercisePickerOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col p-6 space-y-4 shadow-2xl relative">
            <button
              onClick={() => setIsExercisePickerOpen(false)}
              className="absolute top-4 right-4 text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-xl font-bold text-surface-900 dark:text-surface-100">Select Exercise to Add</h3>
            <div className="flex-1 overflow-y-auto pr-1">
              <ExerciseLibraryTab onSelectForActiveSession={handleAddExerciseToActiveSession} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WorkoutsPage;
