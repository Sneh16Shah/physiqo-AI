import React, { useState, useEffect } from 'react';
import { workoutApi } from '../../../api/workout.api';
import { toast } from '../../../stores/toastStore';

export interface PlanExerciseItem {
  id?: string;
  orderIndex?: number;
  exercise?: {
    id: string;
    name?: string;
    category?: string;
    equipment?: string;
  };
  exerciseId?: string;
  exerciseName?: string;
  targetSets?: number;
  targetReps?: string;
  restSeconds?: number;
}

const WEEKDAYS = [
  { value: 'MONDAY', label: 'Monday' },
  { value: 'TUESDAY', label: 'Tuesday' },
  { value: 'WEDNESDAY', label: 'Wednesday' },
  { value: 'THURSDAY', label: 'Thursday' },
  { value: 'FRIDAY', label: 'Friday' },
  { value: 'SATURDAY', label: 'Saturday' },
  { value: 'SUNDAY', label: 'Sunday' },
] as const;

const JS_DAY_TO_WEEKDAY = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;

const getTodayWeekday = (): string => JS_DAY_TO_WEEKDAY[new Date().getDay()] ?? 'MONDAY';

const formatWeekdayLabel = (weekday?: string): string => {
  if (!weekday) return '';
  const match = WEEKDAYS.find((w) => w.value === weekday.toUpperCase());
  return match ? match.label : weekday;
};

export interface PlanDayItem {
  id?: string;
  dayNumber: number;
  name?: string;
  dayName?: string;
  weekday?: string;
  notes?: string;
  exercises?: PlanExerciseItem[];
}

export interface WorkoutPlan {
  id: string;
  name: string;
  description?: string;
  goal?: string;
  difficulty?: string;
  targetFrequencyDays?: number;
  active?: boolean;
  days?: PlanDayItem[];
}

interface LibraryExercise {
  id: string;
  name: string;
  category?: string;
  equipment?: string;
}

interface DraftPlanExercise {
  exerciseId: string;
  exerciseName: string;
  targetSets: number;
  targetReps: string;
}

interface DraftPlanDay {
  name: string;
  weekday: string;
  exercises: DraftPlanExercise[];
}

interface Props {
  onStartPlanSession: (plan: WorkoutPlan, dayIndex?: number) => void;
}

export const WorkoutPlansTab: React.FC<Props> = ({ onStartPlanSession }) => {
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);
  const [libraryExercises, setLibraryExercises] = useState<LibraryExercise[]>([]);
  const [selectedDayMap, setSelectedDayMap] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingPlan, setEditingPlan] = useState<WorkoutPlan | null>(null);
  const [deleteConfirmPlan, setDeleteConfirmPlan] = useState<WorkoutPlan | null>(null);
  const [schedulePrompt, setSchedulePrompt] = useState<{ plan: WorkoutPlan; selectedIdx: number } | null>(null);

  const [name, setName] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [targetFrequencyDays, setTargetFrequencyDays] = useState<number>(4);
  const [goal, setGoal] = useState<string>('');
  const [difficulty, setDifficulty] = useState<string>('');
  const [active, setActive] = useState<boolean>(true);
  const [draftDays, setDraftDays] = useState<DraftPlanDay[]>([]);
  const [saving, setSaving] = useState<boolean>(false);

  const [customExDayIdx, setCustomExDayIdx] = useState<number | null>(null);
  const [customExName, setCustomExName] = useState<string>('');
  const [customExCategory, setCustomExCategory] = useState<string>('ISOLATION');
  const [customExEquipment, setCustomExEquipment] = useState<string>('DUMBBELL');
  const [savingCustomEx, setSavingCustomEx] = useState<boolean>(false);
  const [customExError, setCustomExError] = useState<string | null>(null);

  const [multiSelectDayIdx, setMultiSelectDayIdx] = useState<number | null>(null);
  const [multiSelectSearch, setMultiSelectSearch] = useState<string>('');
  const [multiSelectIds, setMultiSelectIds] = useState<string[]>([]);

  const copyExercisesFromDay = (targetDayIdx: number, sourceDayIdx: number) => {
    const source = draftDays[sourceDayIdx];
    if (!source || sourceDayIdx === targetDayIdx) return;
    const cloned = source.exercises.map((ex) => ({ ...ex }));
    setDraftDays((prev) =>
      prev.map((d, idx) => (idx === targetDayIdx ? { ...d, exercises: cloned } : d))
    );
    toast.success(
      `Copied ${cloned.length} exercise${cloned.length === 1 ? '' : 's'} from ${source.name || `Day ${sourceDayIdx + 1}`}.`,
      'Day Copied'
    );
  };

  const toggleMultiSelectExercise = (id: string) => {
    setMultiSelectIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const addSelectedExercisesToDay = (targetDayIdx: number) => {
    if (multiSelectIds.length === 0) return;
    const chosen = multiSelectIds
      .map((id) => libraryExercises.find((l) => l.id === id))
      .filter((l): l is LibraryExercise => Boolean(l))
      .map((lib) => ({
        exerciseId: lib.id,
        exerciseName: lib.name,
        targetSets: 3,
        targetReps: '8-12',
      }));
    if (chosen.length === 0) return;

    setDraftDays((prev) =>
      prev.map((d, idx) =>
        idx === targetDayIdx ? { ...d, exercises: [...d.exercises, ...chosen] } : d
      )
    );
    setMultiSelectIds([]);
    setMultiSelectSearch('');
    setMultiSelectDayIdx(null);
  };

  const handleCreateCustomExercise = async () => {
    const trimmed = customExName.trim();
    if (!trimmed || customExDayIdx === null) return;
    setSavingCustomEx(true);
    setCustomExError(null);
    try {
      const res = await workoutApi.createCustomExercise({
        name: trimmed,
        category: customExCategory,
        equipment: customExEquipment,
        isCustom: true,
      });
      const created: LibraryExercise = res.data;
      setLibraryExercises((prev) => {
        const next = [created, ...prev];
        try {
          if (localStorage.getItem('physiqlab_exercises_cache_v1')) {
            localStorage.setItem('physiqlab_exercises_cache_v1', JSON.stringify(next));
          }
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
      const targetDay = customExDayIdx;
      setDraftDays((prev) =>
        prev.map((d, idx) =>
          idx === targetDay
            ? {
                ...d,
                exercises: [
                  ...d.exercises,
                  {
                    exerciseId: created.id,
                    exerciseName: created.name,
                    targetSets: 3,
                    targetReps: '8-12',
                  },
                ],
              }
            : d
        )
      );
      setCustomExName('');
      setCustomExDayIdx(null);
    } catch (err: any) {
      setCustomExError(err?.response?.data?.message || 'Failed to create custom exercise.');
    } finally {
      setSavingCustomEx(false);
    }
  };

  const fetchPlansAndExercises = async () => {
    setLoading(true);
    setError(null);
    try {
      const [plansRes, exRes] = await Promise.all([
        workoutApi.getWorkoutPlans(),
        workoutApi.getExercises({ size: 200 }),
      ]);
      const items = plansRes.data.content || plansRes.data || [];
      setPlans(items);
      const today = getTodayWeekday();
      setSelectedDayMap((prev) => {
        const next = { ...prev };
        for (const p of items as WorkoutPlan[]) {
          if (next[p.id] === undefined && p.days && p.days.length > 0) {
            const todayIdx = p.days.findIndex((d) => d.weekday?.toUpperCase() === today);
            if (todayIdx !== -1) {
              next[p.id] = todayIdx;
            }
          }
        }
        return next;
      });
      const exItems = exRes.data.content || exRes.data || [];
      setLibraryExercises(exItems);
    } catch (err) {
      console.error('Failed to fetch workout plans:', err);
      setError('Could not load workout plans. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlansAndExercises();
  }, []);

  const openCreateModal = () => {
    setEditingPlan(null);
    setName('');
    setDescription('');
    setTargetFrequencyDays(4);
    setGoal('');
    setDifficulty('');
    setActive(true);
    setDraftDays([{ name: 'Day 1', weekday: '', exercises: [] }]);
    setIsModalOpen(true);
  };

  const openEditModal = (plan: WorkoutPlan) => {
    setEditingPlan(plan);
    setName(plan.name || '');
    setDescription(plan.description || '');
    setTargetFrequencyDays(plan.targetFrequencyDays ?? 4);
    setGoal(plan.goal || '');
    setDifficulty(plan.difficulty || '');
    setActive(plan.active ?? true);

    const mappedDays: DraftPlanDay[] = (plan.days || []).map((d, dIdx) => ({
      name: d.name || d.dayName || `Day ${d.dayNumber ?? dIdx + 1}`,
      weekday: d.weekday ? d.weekday.toUpperCase() : '',
      exercises: (d.exercises || []).map((ex) => ({
        exerciseId: ex.exercise?.id || ex.exerciseId || '',
        exerciseName: ex.exercise?.name || ex.exerciseName || 'Exercise',
        targetSets: ex.targetSets ?? 3,
        targetReps: ex.targetReps || '8-12',
      })),
    }));
    setDraftDays(mappedDays.length > 0 ? mappedDays : [{ name: 'Day 1', weekday: '', exercises: [] }]);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setIsModalOpen(false);
    setEditingPlan(null);
  };

  const addDraftDay = () => {
    setDraftDays((prev) => [...prev, { name: `Day ${prev.length + 1}`, weekday: '', exercises: [] }]);
  };

  const removeDraftDay = (dayIdx: number) => {
    setDraftDays((prev) => prev.filter((_, i) => i !== dayIdx));
  };

  const updateDraftDayName = (dayIdx: number, val: string) => {
    setDraftDays((prev) => prev.map((d, i) => (i === dayIdx ? { ...d, name: val } : d)));
  };

  const updateDraftDayWeekday = (dayIdx: number, val: string) => {
    setDraftDays((prev) => prev.map((d, i) => (i === dayIdx ? { ...d, weekday: val } : d)));
  };

  const addExerciseToDraftDay = (dayIdx: number) => {
    const firstEx = libraryExercises[0];
    if (!firstEx) {
      toast.info('Add exercises in Exercise Library first.', 'No Exercises Found');
      return;
    }
    setDraftDays((prev) =>
      prev.map((d, i) =>
        i === dayIdx
          ? {
              ...d,
              exercises: [
                ...d.exercises,
                {
                  exerciseId: firstEx.id,
                  exerciseName: firstEx.name,
                  targetSets: 3,
                  targetReps: '8-12',
                },
              ],
            }
          : d
      )
    );
  };

  const updateDraftExercise = (
    dayIdx: number,
    exIdx: number,
    patch: Partial<DraftPlanExercise>
  ) => {
    setDraftDays((prev) =>
      prev.map((d, i) =>
        i === dayIdx
          ? {
              ...d,
              exercises: d.exercises.map((ex, j) => (j === exIdx ? { ...ex, ...patch } : ex)),
            }
          : d
      )
    );
  };

  const removeDraftExercise = (dayIdx: number, exIdx: number) => {
    setDraftDays((prev) =>
      prev.map((d, i) =>
        i === dayIdx
          ? { ...d, exercises: d.exercises.filter((_, j) => j !== exIdx) }
          : d
      )
    );
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setSaving(true);
    try {
      const daysPayload = draftDays
        .filter((d) => d.name.trim() || d.exercises.length > 0)
        .map((d, dIdx) => ({
          dayNumber: dIdx + 1,
          name: d.name.trim() || `Day ${dIdx + 1}`,
          weekday: d.weekday || null,
          exercises: d.exercises
            .filter((ex) => ex.exerciseId)
            .map((ex, exIdx) => ({
              orderIndex: exIdx,
              exercise: { id: ex.exerciseId },
              targetSets: Math.max(1, Number(ex.targetSets) || 3),
              targetReps: ex.targetReps.trim() || '8-12',
              restSeconds: 90,
            })),
        }));

      const payload = {
        name: name.trim(),
        description: description.trim(),
        targetFrequencyDays,
        goal: goal.trim() || null,
        difficulty: difficulty || null,
        active,
        days: daysPayload,
      };

      if (editingPlan) {
        await workoutApi.updateWorkoutPlan(editingPlan.id, payload);
        toast.success('Workout plan updated.', 'Plan Saved');
      } else {
        await workoutApi.createWorkoutPlan(payload);
        toast.success('Workout plan created.', 'Plan Created');
      }

      setIsModalOpen(false);
      setEditingPlan(null);
      await fetchPlansAndExercises();
    } catch (err: any) {
      console.error('Failed to save plan:', err);
      const msg = err?.response?.data?.message || 'Failed to save workout plan.';
      toast.error(msg, 'Save Error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteConfirmPlan) return;
    try {
      await workoutApi.deleteWorkoutPlan(deleteConfirmPlan.id);
      toast.success('Workout plan deleted.', 'Deleted');
      setDeleteConfirmPlan(null);
      await fetchPlansAndExercises();
    } catch (err) {
      console.error('Failed to delete plan:', err);
      toast.error('Failed to delete workout plan.', 'Error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center border-b border-surface-200 dark:border-surface-800 pb-4">
        <div>
          <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">Your Workout Routines</h3>
          <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
            Organize training splits, workout days, target rep ranges, and frequency schedules
          </p>
        </div>
        <button
          onClick={openCreateModal}
          className="px-4 py-2 bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold rounded-xl shadow-lg shadow-brand-600/20 transition-all cursor-pointer"
        >
          + New Plan
        </button>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-500 dark:text-red-400 p-4 rounded-xl text-xs">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center space-y-3">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-500 mx-auto"></div>
          <p className="text-xs text-surface-500 dark:text-surface-400">Loading workout plans...</p>
        </div>
      ) : plans.length === 0 ? (
        <div className="py-16 text-center space-y-3 bg-surface-50 dark:bg-surface-950 rounded-2xl border border-surface-200 dark:border-surface-800">
          <span className="text-3xl">📋</span>
          <p className="text-sm font-medium text-surface-600 dark:text-surface-300">No workout plans created yet</p>
          <p className="text-xs text-surface-400 dark:text-surface-500 max-w-sm mx-auto">
            Create your first routine split (e.g. Push Pull Legs, Upper Lower) with specific exercises to kick off your sessions.
          </p>
          <button
            onClick={openCreateModal}
            className="mt-2 px-4 py-2 bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold rounded-xl shadow-md transition-all cursor-pointer"
          >
            Create Workout Plan
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {plans.map((plan) => {
            const planDays = plan.days || [];
            const selectedDayIdx = selectedDayMap[plan.id] ?? 0;
            const totalExercises = planDays.reduce((acc, d) => acc + (d.exercises?.length || 0), 0);

            return (
              <div
                key={plan.id}
                className="bg-surface-50 dark:bg-surface-950 p-5 rounded-2xl border border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700 transition-all flex flex-col justify-between space-y-4 group shadow-lg"
              >
                <div className="space-y-2.5">
                  <div className="flex justify-between items-start gap-2">
                    <h4 className="text-lg font-bold text-surface-900 dark:text-surface-100 group-hover:text-brand-500 transition-colors">
                      {plan.name}
                    </h4>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(plan)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-yellow-500/15 border border-yellow-500/40 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/25 text-xs font-semibold transition-all cursor-pointer"
                        title="Edit plan"
                      >
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10"
                          />
                        </svg>
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmPlan(plan)}
                        className="inline-flex items-center justify-center p-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 transition-all cursor-pointer"
                        title="Delete plan"
                        aria-label="Delete plan"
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
                  </div>
                  <p className="text-xs text-surface-500 dark:text-surface-400">
                    {plan.description || 'Custom workout routine split'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="px-2.5 py-1 bg-surface-100 dark:bg-surface-900 text-surface-700 dark:text-surface-300 text-[11px] font-medium rounded-lg border border-surface-200 dark:border-surface-800">
                      ⏱ {plan.targetFrequencyDays ?? 4} days/week
                    </span>
                    <span className="px-2.5 py-1 bg-surface-100 dark:bg-surface-900 text-surface-700 dark:text-surface-300 text-[11px] font-medium rounded-lg border border-surface-200 dark:border-surface-800">
                      {planDays.length} {planDays.length === 1 ? 'Day' : 'Days'} · {totalExercises} Exercises
                    </span>
                    {plan.active ? (
                      <span className="px-2.5 py-1 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium rounded-lg border border-emerald-500/30">
                        Active
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 bg-surface-200 dark:bg-surface-800 text-surface-600 dark:text-surface-400 text-[11px] font-medium rounded-lg border border-surface-300 dark:border-surface-700">
                        Inactive
                      </span>
                    )}
                    {plan.difficulty && (
                      <span className="px-2.5 py-1 bg-brand-500/15 text-brand-700 dark:text-brand-300 text-[11px] font-medium rounded-lg border border-brand-500/25">
                        {plan.difficulty}
                      </span>
                    )}
                  </div>

                  {planDays.length > 0 && (
                    <div className="pt-2">
                      <label className="block text-[10px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400 mb-1">
                        Select Routine Day
                      </label>
                      <select
                        value={selectedDayIdx}
                        onChange={(e) =>
                          setSelectedDayMap((prev) => ({ ...prev, [plan.id]: Number(e.target.value) }))
                        }
                        className="w-full bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 text-surface-900 dark:text-surface-100 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-500"
                      >
                        {planDays.map((d, idx) => (
                          <option key={d.id || idx} value={idx}>
                            {d.weekday ? `${formatWeekdayLabel(d.weekday)} — ` : ''}
                            {d.name || d.dayName || `Day ${d.dayNumber}`} ({d.exercises?.length || 0} exercises)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <button
                  onClick={() => {
                    if (planDays.length === 0) {
                      onStartPlanSession(plan, 0);
                      return;
                    }
                    const today = getTodayWeekday();
                    const todayIdx = planDays.findIndex((d) => d.weekday?.toUpperCase() === today);
                    setSchedulePrompt({
                      plan,
                      selectedIdx: todayIdx !== -1 ? todayIdx : selectedDayIdx,
                    });
                  }}
                  className="w-full py-2.5 bg-brand-600 hover:bg-brand-500 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-brand-600/20 cursor-pointer flex items-center justify-center gap-2"
                >
                  <span>▶</span> Start Session from Plan
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Plan Modal with Days & Exercises Builder */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeModal}
        >
          <div
            className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={closeModal}
              disabled={saving}
              className="absolute top-3.5 right-3.5 text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">
              {editingPlan ? 'Edit Workout Plan' : 'Create Workout Plan'}
            </h3>

            <form onSubmit={handleSavePlan} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1">
                  Plan Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Push Pull Legs 6-Day Split"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1">
                    Days Per Week
                  </label>
                  <select
                    value={targetFrequencyDays}
                    onChange={(e) => setTargetFrequencyDays(parseInt(e.target.value, 10))}
                    className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                  >
                    {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                      <option key={d} value={d}>
                        {d} {d === 1 ? 'Day' : 'Days'} / Week
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1">
                    Difficulty
                  </label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                    className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                  >
                    <option value="">Not specified</option>
                    <option value="BEGINNER">Beginner</option>
                    <option value="INTERMEDIATE">Intermediate</option>
                    <option value="ADVANCED">Advanced</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1">
                  Goal (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Hypertrophy, Strength, Recomposition"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1">
                  Description / Focus
                </label>
                <textarea
                  rows={2}
                  placeholder="Hypertrophy focused split with progressive overload..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                />
              </div>

              {/* Workout Days & Exercises Builder */}
              <div className="space-y-3 pt-2 border-t border-surface-200 dark:border-surface-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-surface-700 dark:text-surface-300 uppercase tracking-wider">
                    Training Days & Exercises
                  </label>
                  <button
                    type="button"
                    onClick={addDraftDay}
                    className="px-2.5 py-1 rounded-lg bg-brand-500/15 border border-brand-500/30 text-brand-700 dark:text-brand-400 hover:bg-brand-500/25 text-xs font-semibold cursor-pointer"
                  >
                    + Add Day
                  </button>
                </div>

                {draftDays.map((day, dayIdx) => (
                  <div
                    key={dayIdx}
                    className="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <input
                        type="text"
                        value={day.name}
                        onChange={(e) => updateDraftDayName(dayIdx, e.target.value)}
                        placeholder={`Day ${dayIdx + 1} (e.g. Push Day)`}
                        className="flex-1 min-w-[140px] bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-semibold rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-500"
                      />
                      <select
                        value={day.weekday}
                        onChange={(e) => updateDraftDayWeekday(dayIdx, e.target.value)}
                        className="bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-medium rounded-lg px-2 py-1.5 focus:outline-none focus:border-brand-500"
                        title="Assign weekday for this training day"
                      >
                        <option value="">Any Day</option>
                        {WEEKDAYS.map((w) => (
                          <option key={w.value} value={w.value}>
                            {w.label}
                          </option>
                        ))}
                      </select>
                      {draftDays.some((other, idx) => idx !== dayIdx && other.exercises.length > 0) && (
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value !== '') {
                              copyExercisesFromDay(dayIdx, Number(e.target.value));
                            }
                          }}
                          className="bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-700 dark:text-surface-300 text-xs font-medium rounded-lg px-2 py-1.5 focus:outline-none focus:border-brand-500 cursor-pointer"
                          title="Copy all exercises from another day"
                        >
                          <option value="">Same as...</option>
                          {draftDays.map((other, idx) =>
                            idx !== dayIdx && other.exercises.length > 0 ? (
                              <option key={idx} value={idx}>
                                {other.name || `Day ${idx + 1}`} ({other.exercises.length})
                              </option>
                            ) : null
                          )}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => addExerciseToDraftDay(dayIdx)}
                        className="px-2.5 py-1.5 rounded-lg bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-200 text-xs font-semibold border border-surface-200 dark:border-surface-700 cursor-pointer"
                      >
                        + Exercise
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomExDayIdx(null);
                          setMultiSelectSearch('');
                          setMultiSelectIds([]);
                          setMultiSelectDayIdx((prev) => (prev === dayIdx ? null : dayIdx));
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                          multiSelectDayIdx === dayIdx
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-200 border-surface-200 dark:border-surface-700'
                        }`}
                        title="Select and add multiple exercises at once"
                      >
                        + Multi
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMultiSelectDayIdx(null);
                          setCustomExError(null);
                          setCustomExName('');
                          setCustomExDayIdx((prev) => (prev === dayIdx ? null : dayIdx));
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-brand-500/10 hover:bg-brand-500/20 text-brand-700 dark:text-brand-400 text-xs font-semibold border border-brand-500/30 cursor-pointer"
                        title="Create a new custom exercise and add it to this day"
                      >
                        + Custom
                      </button>
                      {draftDays.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeDraftDay(dayIdx)}
                          className="px-2 py-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 text-xs font-bold cursor-pointer"
                          title="Remove Day"
                        >
                          ✕
                        </button>
                      )}
                    </div>

                    {multiSelectDayIdx === dayIdx && (() => {
                      const q = multiSelectSearch.trim().toLowerCase();
                      const filtered = libraryExercises.filter((lib) =>
                        q ? lib.name.toLowerCase().includes(q) || (lib.equipment || '').toLowerCase().includes(q) : true
                      );
                      const existingIds = new Set(day.exercises.map((e) => e.exerciseId));
                      return (
                        <div className="rounded-lg border border-brand-500/30 bg-brand-500/5 p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-brand-700 dark:text-brand-400">
                              Multi-Select Exercises ({multiSelectIds.length} selected)
                            </span>
                            <div className="flex items-center gap-2">
                              {multiSelectIds.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setMultiSelectIds([])}
                                  className="text-[11px] text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 cursor-pointer"
                                >
                                  Clear
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setMultiSelectDayIdx(null);
                                  setMultiSelectIds([]);
                                }}
                                className="text-[11px] text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                          <input
                            type="text"
                            value={multiSelectSearch}
                            onChange={(e) => setMultiSelectSearch(e.target.value)}
                            placeholder="Search exercises..."
                            className="w-full bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-500"
                          />
                          <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                            {filtered.map((lib) => {
                              const checked = multiSelectIds.includes(lib.id);
                              const alreadyAdded = existingIds.has(lib.id);
                              return (
                                <label
                                  key={lib.id}
                                  className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                    checked
                                      ? 'border-brand-500 bg-brand-500/15 text-surface-900 dark:text-surface-100'
                                      : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 text-surface-700 dark:text-surface-300 hover:border-brand-400'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleMultiSelectExercise(lib.id)}
                                    className="rounded border-surface-400 text-brand-600 focus:ring-brand-500"
                                  />
                                  <span className="truncate flex-1">{lib.name}</span>
                                  {alreadyAdded && (
                                    <span className="text-[9px] font-semibold text-surface-400 shrink-0">Added</span>
                                  )}
                                </label>
                              );
                            })}
                            {filtered.length === 0 && (
                              <p className="col-span-2 text-center text-[11px] text-surface-500 py-3">
                                No matching exercises found.
                              </p>
                            )}
                          </div>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              disabled={multiSelectIds.length === 0}
                              onClick={() => addSelectedExercisesToDay(dayIdx)}
                              className="px-3 py-1 rounded-lg bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                            >
                              Add Selected ({multiSelectIds.length})
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {customExDayIdx === dayIdx && (
                      <div className="rounded-lg border border-brand-500/30 bg-brand-500/5 p-2.5 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-brand-700 dark:text-brand-400">
                            New Custom Exercise
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setCustomExDayIdx(null);
                              setCustomExError(null);
                            }}
                            className="text-[11px] text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                        {customExError && (
                          <p className="text-[11px] text-red-600 dark:text-red-400">{customExError}</p>
                        )}
                        <div className="grid grid-cols-12 gap-2">
                          <input
                            type="text"
                            value={customExName}
                            onChange={(e) => setCustomExName(e.target.value)}
                            placeholder="Exercise name (e.g. Bayesian Curl)"
                            className="col-span-12 sm:col-span-6 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-500"
                          />
                          <select
                            value={customExCategory}
                            onChange={(e) => setCustomExCategory(e.target.value)}
                            className="col-span-6 sm:col-span-3 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-lg px-2 py-1.5 focus:outline-none focus:border-brand-500"
                          >
                            <option value="COMPOUND">Compound</option>
                            <option value="ISOLATION">Isolation</option>
                            <option value="CARDIO">Cardio</option>
                            <option value="MOBILITY">Mobility</option>
                          </select>
                          <select
                            value={customExEquipment}
                            onChange={(e) => setCustomExEquipment(e.target.value)}
                            className="col-span-6 sm:col-span-3 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-lg px-2 py-1.5 focus:outline-none focus:border-brand-500"
                          >
                            <option value="BARBELL">Barbell</option>
                            <option value="DUMBBELL">Dumbbell</option>
                            <option value="CABLE">Cable</option>
                            <option value="MACHINE">Machine</option>
                            <option value="BODYWEIGHT">Bodyweight</option>
                            <option value="KETTLEBELL">Kettlebell</option>
                          </select>
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={savingCustomEx || !customExName.trim()}
                            onClick={handleCreateCustomExercise}
                            className="px-3 py-1 rounded-lg bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            {savingCustomEx ? 'Creating...' : 'Create & Add to Day'}
                          </button>
                        </div>
                      </div>
                    )}

                    {day.exercises.length === 0 ? (
                      <p className="text-[11px] text-surface-500 dark:text-surface-400 italic">
                        No exercises assigned to this day yet. Click &ldquo;+ Exercise&rdquo; to add one.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {day.exercises.map((ex, exIdx) => (
                          <div key={exIdx} className="grid grid-cols-12 gap-2 items-center">
                            <select
                              value={ex.exerciseId}
                              onChange={(e) => {
                                const selected = libraryExercises.find((l) => l.id === e.target.value);
                                updateDraftExercise(dayIdx, exIdx, {
                                  exerciseId: e.target.value,
                                  exerciseName: selected?.name || '',
                                });
                              }}
                              className="col-span-6 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-lg px-2 py-1.5 focus:outline-none focus:border-brand-500"
                            >
                              {libraryExercises.map((lib) => (
                                <option key={lib.id} value={lib.id}>
                                  {lib.name}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min={1}
                              max={20}
                              value={ex.targetSets}
                              onChange={(e) =>
                                updateDraftExercise(dayIdx, exIdx, {
                                  targetSets: parseInt(e.target.value, 10) || 3,
                                })
                              }
                              title="Target Sets"
                              className="col-span-2 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs text-center rounded-lg px-1.5 py-1.5 focus:outline-none focus:border-brand-500"
                            />
                            <input
                              type="text"
                              value={ex.targetReps}
                              onChange={(e) => updateDraftExercise(dayIdx, exIdx, { targetReps: e.target.value })}
                              placeholder="8-12"
                              title="Target Reps"
                              className="col-span-3 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs text-center rounded-lg px-1.5 py-1.5 focus:outline-none focus:border-brand-500"
                            />
                            <button
                              type="button"
                              onClick={() => removeDraftExercise(dayIdx, exIdx)}
                              className="col-span-1 py-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 text-xs font-bold cursor-pointer"
                              title="Remove Exercise"
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {editingPlan && (
                <label className="flex items-center gap-2 text-xs font-semibold text-surface-700 dark:text-surface-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="rounded border-surface-400 text-brand-600 focus:ring-brand-500"
                  />
                  <span>Active Routine</span>
                </label>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-surface-200 dark:border-surface-800">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="px-4 py-2 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold rounded-xl shadow-lg shadow-brand-600/20 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingPlan ? 'Save Changes' : 'Save Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Start Session Schedule Confirmation Modal */}
      {schedulePrompt && (() => {
        const promptPlan = schedulePrompt.plan;
        const promptDays = promptPlan.days || [];
        const todayCode = getTodayWeekday();
        const todayLabel = formatWeekdayLabel(todayCode);
        const todayScheduledIdx = promptDays.findIndex((d) => d.weekday?.toUpperCase() === todayCode);
        const todayScheduledDay = todayScheduledIdx !== -1 ? promptDays[todayScheduledIdx] : null;
        const chosenDay = promptDays[schedulePrompt.selectedIdx] || promptDays[0];
        const chosenDayName = chosenDay?.name || chosenDay?.dayName || `Day ${chosenDay?.dayNumber ?? 1}`;

        return (
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setSchedulePrompt(null)}
          >
            <div
              className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div>
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-brand-500/15 text-brand-700 dark:text-brand-400 text-[11px] font-bold uppercase tracking-wider mb-2">
                  Today is {todayLabel}
                </span>
                <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">
                  Confirm Today&apos;s Workout
                </h3>
                <p className="text-xs text-surface-600 dark:text-surface-300 mt-1">
                  {todayScheduledDay ? (
                    <>
                      Your scheduled workout for <strong>{todayLabel}</strong> is{' '}
                      <strong>{todayScheduledDay.name || todayScheduledDay.dayName || `Day ${todayScheduledDay.dayNumber}`}</strong>.
                      Proceed with it or switch to another day in your schedule?
                    </>
                  ) : (
                    <>
                      No workout is assigned specifically to <strong>{todayLabel}</strong> in{' '}
                      <strong>{promptPlan.name}</strong>. Pick a day to run today or update your schedule.
                    </>
                  )}
                </p>
              </div>

              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {promptDays.map((d, idx) => {
                  const isToday = d.weekday?.toUpperCase() === todayCode;
                  const isSelected = idx === schedulePrompt.selectedIdx;
                  const dName = d.name || d.dayName || `Day ${d.dayNumber}`;
                  return (
                    <button
                      key={d.id || idx}
                      type="button"
                      onClick={() => setSchedulePrompt({ ...schedulePrompt, selectedIdx: idx })}
                      className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-all cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'border-brand-500 bg-brand-500/10 text-surface-900 dark:text-surface-100'
                          : 'border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 text-surface-700 dark:text-surface-300 hover:border-surface-300 dark:hover:border-surface-700'
                      }`}
                    >
                      <div>
                        <div className="font-semibold flex items-center gap-2">
                          <span>{dName}</span>
                          {isToday && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                              Today
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-surface-500 dark:text-surface-400">
                          {d.weekday ? formatWeekdayLabel(d.weekday) : 'Flexible Day'} · {d.exercises?.length || 0} exercises
                        </div>
                      </div>
                      {isSelected && <span className="text-brand-600 dark:text-brand-400 font-bold">✓</span>}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-surface-200 dark:border-surface-800">
                <button
                  type="button"
                  onClick={() => setSchedulePrompt(null)}
                  className="px-3 py-2 rounded-xl bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const p = schedulePrompt.plan;
                    setSchedulePrompt(null);
                    openEditModal(p);
                  }}
                  className="px-3 py-2 rounded-xl bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-200 border border-surface-300 dark:border-surface-700 text-xs font-semibold cursor-pointer"
                >
                  Edit Schedule
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const { plan: p, selectedIdx } = schedulePrompt;
                    setSelectedDayMap((prev) => ({ ...prev, [p.id]: selectedIdx }));
                    setSchedulePrompt(null);
                    onStartPlanSession(p, selectedIdx);
                  }}
                  className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold shadow-md shadow-brand-600/20 cursor-pointer"
                >
                  Proceed ({chosenDayName})
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Delete Plan Confirmation Modal */}
      {deleteConfirmPlan && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeleteConfirmPlan(null)}
        >
          <div
            className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">Delete Workout Plan</h3>
            <p className="text-sm text-surface-600 dark:text-surface-300">
              Delete <strong>{deleteConfirmPlan.name}</strong>? Historical workout sessions will remain intact.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmPlan(null)}
                className="px-4 py-2 rounded-xl bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer"
              >
                Delete Plan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
