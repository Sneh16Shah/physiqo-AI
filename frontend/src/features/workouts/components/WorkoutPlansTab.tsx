import React, { useState, useEffect } from 'react';
import { workoutApi } from '../../../api/workout.api';
import { toast } from '../../../stores/toastStore';

export interface WorkoutPlan {
  id: string;
  name: string;
  description?: string;
  goal?: string;
  difficulty?: string;
  targetFrequencyDays?: number;
  active?: boolean;
  days?: Array<{
    id?: string;
    dayName: string;
    dayNumber: number;
    exercises?: Array<{
      exerciseId: string;
      exerciseName?: string;
      targetSets?: number;
      targetRepsMin?: number;
      targetRepsMax?: number;
    }>;
  }>;
}

interface Props {
  onStartPlanSession: (plan: WorkoutPlan) => void;
}

export const WorkoutPlansTab: React.FC<Props> = ({ onStartPlanSession }) => {
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingPlan, setEditingPlan] = useState<WorkoutPlan | null>(null);
  const [name, setName] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [targetFrequencyDays, setTargetFrequencyDays] = useState<number>(4);
  const [goal, setGoal] = useState<string>('');
  const [difficulty, setDifficulty] = useState<string>('');
  const [active, setActive] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);

  const fetchPlans = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await workoutApi.getWorkoutPlans();
      const items = res.data.content || res.data || [];
      setPlans(items);
    } catch (err: any) {
      console.error('Failed to fetch workout plans:', err);
      setError('Could not load workout plans. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
  }, []);

  const openCreateModal = () => {
    setEditingPlan(null);
    setName('');
    setDescription('');
    setTargetFrequencyDays(4);
    setGoal('');
    setDifficulty('');
    setActive(true);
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
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setIsModalOpen(false);
    setEditingPlan(null);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        targetFrequencyDays,
        goal: goal.trim() || null,
        difficulty: difficulty || null,
        active,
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
      setName('');
      setDescription('');
      await fetchPlans();
    } catch (err: any) {
      console.error('Failed to save plan:', err);
      toast.error('Failed to save workout plan.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePlan = async (id: string) => {
    if (!confirm('Are you sure you want to delete this workout plan?')) return;
    try {
      await workoutApi.deleteWorkoutPlan(id);
      toast.success('Workout plan deleted.', 'Deleted');
      fetchPlans();
    } catch (err: any) {
      console.error('Failed to delete plan:', err);
      toast.error('Failed to delete workout plan.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="flex justify-between items-center border-b border-surface-200 dark:border-surface-800 pb-4">
        <div>
          <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">Your Workout Routines</h3>
          <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
            Organize training splits, target rep ranges, and frequency schedules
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
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 p-4 rounded-xl text-xs">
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
            Create your first routine split (e.g. Push Pull Legs, Upper Lower) to kick off your sessions.
          </p>
          <button
            onClick={openCreateModal}
            className="mt-2 px-4 py-2 bg-surface-900 hover:bg-brand-600 text-white text-xs font-semibold rounded-xl border border-surface-700 hover:border-brand-500 transition-all cursor-pointer"
          >
            Create Workout Plan
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className="bg-surface-50 dark:bg-surface-950 p-5 rounded-2xl border border-surface-200 dark:border-surface-800 hover:border-surface-700 transition-all flex flex-col justify-between space-y-4 group shadow-lg"
            >
              <div className="space-y-2">
                <div className="flex justify-between items-start gap-2">
                  <h4 className="text-lg font-bold text-surface-900 dark:text-surface-100 group-hover:text-brand-400 transition-colors">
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
                      onClick={() => handleDeletePlan(plan.id)}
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
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <span className="px-2.5 py-1 bg-surface-100 dark:bg-surface-900 text-surface-700 dark:text-surface-300 text-[11px] font-medium rounded-lg border border-surface-200 dark:border-surface-800">
                    ⏱ {plan.targetFrequencyDays ?? 4} days/week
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
              </div>

              <button
                onClick={() => onStartPlanSession(plan)}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-500 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-brand-600/20 cursor-pointer flex items-center justify-center gap-2"
              >
                <span>▶</span> Start Session from Plan
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Plan Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeModal}
        >
          <div
            className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl animate-in fade-in zoom-in-95 duration-150 relative"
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
                    <option value={1}>1 Day / Week</option>
                    <option value={2}>2 Days / Week</option>
                    <option value={3}>3 Days / Week</option>
                    <option value={4}>4 Days / Week</option>
                    <option value={5}>5 Days / Week</option>
                    <option value={6}>6 Days / Week</option>
                    <option value={7}>7 Days / Week</option>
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
                  rows={3}
                  placeholder="Hypertrophy focused split with progressive overload..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                />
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
                  className="px-4 py-2 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-300 text-xs font-semibold rounded-xl cursor-pointer"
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
    </div>
  );
};
