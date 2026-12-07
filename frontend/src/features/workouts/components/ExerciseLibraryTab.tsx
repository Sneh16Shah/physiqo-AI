import React, { useState, useEffect, useMemo } from 'react';
import { workoutApi } from '../../../api/workout.api';
import { toast } from '../../../stores/toastStore';

const EXERCISES_CACHE_KEY = 'physiqlab_exercises_cache_v1';

const readCachedExercises = (): Exercise[] => {
  try {
    const raw = localStorage.getItem(EXERCISES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeCachedExercises = (items: Exercise[]) => {
  try {
    localStorage.setItem(EXERCISES_CACHE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
};

export interface Exercise {
  id: string;
  name: string;
  category?: string;
  equipment?: string;
  instructions?: string;
  custom?: boolean;
  isCustom?: boolean;
}

interface Props {
  onSelectForActiveSession?: (exercise: Exercise) => void;
}

export const ExerciseLibraryTab: React.FC<Props> = ({ onSelectForActiveSession }) => {
  const [allExercises, setAllExercises] = useState<Exercise[]>(() => readCachedExercises());
  const [loading, setLoading] = useState<boolean>(() => readCachedExercises().length === 0);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingExercise, setEditingExercise] = useState<Exercise | null>(null);
  const [deleteConfirmExercise, setDeleteConfirmExercise] = useState<Exercise | null>(null);

  const [newName, setNewName] = useState<string>('');
  const [newCategory, setNewCategory] = useState<string>('COMPOUND');
  const [newEquipment, setNewEquipment] = useState<string>('BARBELL');
  const [newInstructions, setNewInstructions] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  const fetchExercises = async (forceSpinner = false) => {
    if (forceSpinner || allExercises.length === 0) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await workoutApi.getExercises({ size: 200 });
      const items: Exercise[] = res.data.content || res.data || [];
      setAllExercises(items);
      writeCachedExercises(items);
    } catch (err) {
      console.error('Failed to fetch exercises:', err);
      if (allExercises.length === 0) {
        setError('Could not load exercise library. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchExercises(false);
  }, []);

  const exercises = useMemo(() => {
    const q = search.trim().toLowerCase();
    const cat = categoryFilter.trim().toUpperCase();
    return allExercises.filter((ex) => {
      if (cat) {
        const exCat = (ex.category || '').toUpperCase();
        const exEquip = (ex.equipment || '').toUpperCase();
        if (exCat !== cat && exEquip !== cat) return false;
      }
      if (q) {
        const hay = `${ex.name || ''} ${ex.category || ''} ${ex.equipment || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allExercises, search, categoryFilter]);

  const openCreateModal = () => {
    setEditingExercise(null);
    setNewName('');
    setNewCategory('COMPOUND');
    setNewEquipment('BARBELL');
    setNewInstructions('');
    setIsModalOpen(true);
  };

  const openEditModal = (ex: Exercise) => {
    setEditingExercise(ex);
    setNewName(ex.name || '');
    setNewCategory(ex.category || 'COMPOUND');
    setNewEquipment(ex.equipment || 'BARBELL');
    setNewInstructions(ex.instructions || '');
    setIsModalOpen(true);
  };

  const handleSaveExercise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    setSaving(true);
    try {
      const payload = {
        name: newName.trim(),
        category: newCategory,
        equipment: newEquipment,
        instructions: newInstructions.trim(),
      };
      if (editingExercise) {
        await workoutApi.updateCustomExercise(editingExercise.id, payload);
        toast.success('Custom exercise updated.', 'Exercise Saved');
      } else {
        await workoutApi.createCustomExercise({ ...payload, isCustom: true });
        toast.success('Custom exercise added.', 'Exercise Created');
      }
      setIsModalOpen(false);
      setEditingExercise(null);
      await fetchExercises();
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to save custom exercise.';
      toast.error(msg, 'Save Failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExercise = async () => {
    if (!deleteConfirmExercise) return;
    try {
      await workoutApi.deleteCustomExercise(deleteConfirmExercise.id);
      toast.success('Custom exercise deleted.', 'Deleted');
      setDeleteConfirmExercise(null);
      await fetchExercises();
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to delete custom exercise.';
      toast.error(msg, 'Delete Failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex-1 w-full sm:w-auto flex flex-wrap items-center gap-3">
          <input
            type="text"
            placeholder="Search exercises by name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full sm:max-w-md px-4 py-2.5 bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 rounded-xl text-surface-900 dark:text-surface-100 text-sm focus:outline-none focus:border-brand-500"
          />

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:border-brand-500"
          >
            <option value="">All Categories & Equipment</option>
            <option value="COMPOUND">Compound</option>
            <option value="ISOLATION">Isolation</option>
            <option value="CARDIO">Cardio</option>
            <option value="FLEXIBILITY">Flexibility</option>
            <option value="BARBELL">Barbell</option>
            <option value="DUMBBELL">Dumbbell</option>
            <option value="MACHINE">Machine</option>
            <option value="BODYWEIGHT">Bodyweight</option>
            <option value="CABLE">Cable</option>
          </select>
        </div>

        <button
          onClick={openCreateModal}
          className="px-4 py-2.5 bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold rounded-xl shadow-lg shadow-brand-600/20 transition-all cursor-pointer whitespace-nowrap"
        >
          + Custom Exercise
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
          <p className="text-xs text-surface-500 dark:text-surface-400">Loading exercise library...</p>
        </div>
      ) : exercises.length === 0 ? (
        <div className="py-16 text-center space-y-3 bg-surface-50 dark:bg-surface-950 rounded-2xl border border-surface-200 dark:border-surface-800">
          <span className="text-3xl">🏋️‍♂️</span>
          <p className="text-sm font-medium text-surface-600 dark:text-surface-300">No exercises found</p>
          <p className="text-xs text-surface-400 dark:text-surface-500">
            Try adjusting your search query or add a custom exercise.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {exercises.map((ex) => {
            const isCustomEx = Boolean(ex.custom ?? ex.isCustom);
            return (
              <div
                key={ex.id}
                className="bg-surface-50 dark:bg-surface-950 p-4 rounded-xl border border-surface-200 dark:border-surface-800 hover:border-surface-300 dark:hover:border-surface-700 transition-all flex flex-col justify-between space-y-3 group"
              >
                <div>
                  <div className="flex justify-between items-start gap-2">
                    <h4 className="font-bold text-surface-900 dark:text-surface-100 text-base group-hover:text-brand-500 transition-colors">
                      {ex.name}
                    </h4>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isCustomEx && (
                        <>
                          <span className="px-2 py-0.5 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold rounded-full border border-indigo-500/30">
                            Custom
                          </span>
                          <button
                            type="button"
                            onClick={() => openEditModal(ex)}
                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-yellow-500/15 border border-yellow-500/40 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/25 text-[10px] font-semibold cursor-pointer"
                            title="Edit Custom Exercise"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmExercise(ex)}
                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 text-[10px] font-semibold cursor-pointer"
                            title="Delete Custom Exercise"
                          >
                            ✕
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {ex.category && (
                      <span className="px-2 py-0.5 bg-surface-100 dark:bg-surface-900 text-surface-700 dark:text-surface-300 text-[11px] font-medium rounded-md border border-surface-200 dark:border-surface-800">
                        {ex.category}
                      </span>
                    )}
                    {ex.equipment && (
                      <span className="px-2 py-0.5 bg-surface-100 dark:bg-surface-900 text-surface-600 dark:text-surface-400 text-[11px] rounded-md border border-surface-200 dark:border-surface-800">
                        {ex.equipment}
                      </span>
                    )}
                  </div>
                  {ex.instructions && (
                    <p className="text-xs text-surface-500 dark:text-surface-400 mt-2 line-clamp-2">{ex.instructions}</p>
                  )}
                </div>

                {onSelectForActiveSession && (
                  <button
                    onClick={() => onSelectForActiveSession(ex)}
                    className="w-full py-2 bg-white dark:bg-surface-900 hover:bg-brand-600 text-surface-700 dark:text-surface-300 hover:text-white rounded-lg text-xs font-semibold transition-all cursor-pointer border border-surface-200 dark:border-surface-800 hover:border-brand-500"
                  >
                    + Add to Active Session
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setIsModalOpen(false)}
              className="absolute top-3.5 right-3.5 text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 cursor-pointer"
            >
              ✕
            </button>
            <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">
              {editingExercise ? 'Edit Custom Exercise' : 'Create Custom Exercise'}
            </h3>

            <form onSubmit={handleSaveExercise} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1">
                  Exercise Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Incline Cable Flyes"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1">
                    Category
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                  >
                    <option value="COMPOUND">Compound</option>
                    <option value="ISOLATION">Isolation</option>
                    <option value="CARDIO">Cardio</option>
                    <option value="FLEXIBILITY">Flexibility</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1">
                    Equipment
                  </label>
                  <select
                    value={newEquipment}
                    onChange={(e) => setNewEquipment(e.target.value)}
                    className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                  >
                    <option value="BARBELL">Barbell</option>
                    <option value="DUMBBELL">Dumbbell</option>
                    <option value="MACHINE">Machine</option>
                    <option value="CABLE">Cable</option>
                    <option value="BODYWEIGHT">Bodyweight</option>
                    <option value="BAND">Band</option>
                    <option value="NONE">None</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1">
                  Instructions / Tips
                </label>
                <textarea
                  rows={3}
                  placeholder="Form guidance or setup notes..."
                  value={newInstructions}
                  onChange={(e) => setNewInstructions(e.target.value)}
                  className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-surface-200 dark:border-surface-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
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
                  {saving ? 'Saving...' : editingExercise ? 'Save Changes' : 'Save Exercise'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteConfirmExercise && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeleteConfirmExercise(null)}
        >
          <div
            className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">Delete Custom Exercise</h3>
            <p className="text-sm text-surface-600 dark:text-surface-300">
              Delete custom exercise <strong>{deleteConfirmExercise.name}</strong>? Exercises referenced by past sessions or plans cannot be removed.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmExercise(null)}
                className="px-4 py-2 rounded-xl bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteExercise}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer"
              >
                Delete Exercise
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
