import React, { useState, useEffect } from 'react';
import { workoutApi } from '../../../api/workout.api';
import { toast } from '../../../stores/toastStore';
import { downloadWorkoutSummaryPdf } from '../../../utils/workoutPdfReport';

export interface SessionSetItem {
  id: string;
  exercise?: {
    id?: string;
    name: string;
  };
  setNumber: number;
  setType?: string;
  weightKg?: number;
  reps?: number;
  durationSeconds?: number;
  distanceMeters?: number | null;
  speedKph?: number | null;
  inclinePercent?: number | null;
  completed: boolean;
  notes?: string;
  isNew?: boolean;
  cardioDistanceKm?: number | '';
  cardioSpeedKmh?: number | '';
  cardioInclinePct?: number | '';
  cardioDurationMin?: number | '';
}

const getHistoryCardioKind = (name?: string): 'treadmill' | 'runwalk' | 'cycle' | 'step' | null => {
  const n = (name || '').toLowerCase();
  if (n.includes('treadmill')) return 'treadmill';
  if (/\b(run|running|jog|jogging|sprint|walk|walking)\b/.test(n)) return 'runwalk';
  if (n.includes('cycle') || n.includes('cycling') || n.includes('bike')) return 'cycle';
  if (n.includes('step up') || n.includes('step-up') || n.includes('step down') || n.includes('stair')) return 'step';
  return null;
};

const hydrateCardioEditFields = (s: SessionSetItem): SessionSetItem => {
  const durMin =
    s.durationSeconds != null && s.durationSeconds > 0
      ? Number((s.durationSeconds / 60).toFixed(1))
      : '';

  return {
    ...s,
    cardioDistanceKm:
      s.distanceMeters != null && Number(s.distanceMeters) > 0
        ? Number((Number(s.distanceMeters) / 1000).toFixed(2))
        : '',
    cardioSpeedKmh:
      s.speedKph != null && Number(s.speedKph) > 0 ? Number(s.speedKph) : '',
    cardioInclinePct:
      s.inclinePercent != null ? Number(s.inclinePercent) : '',
    cardioDurationMin: durMin,
  };
};

const formatHistoryPace = (speedKmh?: number | '', distKm?: number | '', mins?: number | ''): string | null => {
  let spd = Number(speedKmh) || 0;
  if (spd <= 0 && Number(distKm) > 0 && Number(mins) > 0) {
    spd = Number(distKm) / (Number(mins) / 60);
  }
  if (spd <= 0) return null;
  const totalSec = Math.round(3600 / spd);
  const m = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${m}:${sec.toString().padStart(2, '0')} /km`;
};

export interface CompletedSession {
  id: string;
  sessionName?: string;
  startedAt?: string;
  completedAt?: string;
  endedAt?: string;
  durationMinutes?: number;
  totalVolumeKg?: number;
  notes?: string;
  rating?: number | null;
  sets?: SessionSetItem[];
}

interface ExerciseOption {
  id: string;
  name: string;
}

const ExerciseComboBox: React.FC<{
  value: string;
  onChange: (val: string) => void;
  options: ExerciseOption[];
  placeholder?: string;
  inputClassName?: string;
}> = ({ value, onChange, options, placeholder = 'Search or type exercise...', inputClassName }) => {
  const [open, setOpen] = useState(false);

  const filtered = React.useMemo(() => {
    const q = value.trim().toLowerCase();
    // If empty or exact match to an option, show all exercises so users can easily switch!
    if (!q || options.some((o) => o.name.toLowerCase() === q)) {
      return options;
    }
    return options.filter((o) => o.name.toLowerCase().includes(q));
  }, [value, options]);

  return (
    <div className="relative w-full">
      <div className="relative flex items-center">
        <input
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            // Delay close so clicking a dropdown item fires before unmount
            setTimeout(() => setOpen(false), 150);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
          className={
            inputClassName ||
            'w-full bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg pl-2.5 pr-7 py-1.5 text-xs text-surface-900 dark:text-surface-100 focus:outline-none focus:border-brand-500'
          }
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle exercise list"
          onMouseDown={(e) => {
            e.preventDefault();
            setOpen((prev) => !prev);
          }}
          className="absolute right-1.5 text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 px-1 cursor-pointer"
        >
          ▾
        </button>
      </div>
      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full mt-1 z-50 max-h-48 overflow-y-auto rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-xl py-1"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-surface-500 dark:text-surface-400">
              No matches — press + Add Set to use &ldquo;{value.trim()}&rdquo;
            </div>
          ) : (
            filtered.slice(0, 80).map((ex) => (
              <button
                key={ex.id}
                type="button"
                role="option"
                aria-selected={value.toLowerCase() === ex.name.toLowerCase()}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(ex.name);
                  setOpen(false);
                }}
                className={`w-full text-left px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                  value.toLowerCase() === ex.name.toLowerCase()
                    ? 'bg-brand-500/15 text-brand-700 dark:text-brand-300 font-semibold'
                    : 'text-surface-800 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800'
                }`}
              >
                {ex.name}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};

const toLocalDateTimeInput = (isoString?: string): string => {
  const date = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => n.toString().padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
};

const computeSetsVolume = (sets?: SessionSetItem[]): number => {
  if (!sets || sets.length === 0) return 0;
  return sets.reduce((sum, s) => {
    const t = (s.setType || '').toUpperCase();
    if (!s.completed || t === 'WARMUP' || t === 'ASSISTED') return sum;
    const weight = Number(s.weightKg) || 0;
    const reps = Number(s.reps) || 0;
    return sum + weight * reps;
  }, 0);
};

export const WorkoutHistoryTab: React.FC = () => {
  const [sessions, setSessions] = useState<CompletedSession[]>([]);
  const [exerciseOptions, setExerciseOptions] = useState<ExerciseOption[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  // Edit modal state
  const [editingSession, setEditingSession] = useState<CompletedSession | null>(null);
  const [editSessionName, setEditSessionName] = useState<string>('');
  const [editStartedAt, setEditStartedAt] = useState<string>('');
  const [editDurationMinutes, setEditDurationMinutes] = useState<string>('');
  const [editTotalVolumeKg, setEditTotalVolumeKg] = useState<string>('');
  const [editRating, setEditRating] = useState<number>(0);
  const [editNotes, setEditNotes] = useState<string>('');
  const [editSets, setEditSets] = useState<SessionSetItem[]>([]);
  const [newSetExerciseName, setNewSetExerciseName] = useState<string>('');
  const [newSetWeightKg, setNewSetWeightKg] = useState<string>('50');
  const [newSetReps, setNewSetReps] = useState<string>('10');
  const [newSetDistanceKm, setNewSetDistanceKm] = useState<string>('');
  const [newSetDurationMin, setNewSetDurationMin] = useState<string>('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState<boolean>(false);
  const [deleteSessionId, setDeleteSessionId] = useState<string | null>(null);

  const HISTORY_PAGE_SIZE = 50;

  const fetchHistory = async (append = false) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const params: Record<string, any> = { size: HISTORY_PAGE_SIZE };
      if (append) {
        if (nextCursor) {
          params.cursor = nextCursor;
        } else {
          params.page = currentPage + 1;
        }
      }
      const res = await workoutApi.getWorkoutSessions(params);
      const data = res.data;
      const items = data.content || data || [];
      const more =
        typeof data?.hasMore === 'boolean'
          ? data.hasMore
          : typeof data?.last === 'boolean'
          ? !data.last
          : items.length === HISTORY_PAGE_SIZE;

      setSessions((prev) => {
        if (!append) return items;
        const seen = new Set(prev.map((s) => s.id));
        return [...prev, ...items.filter((s: CompletedSession) => !seen.has(s.id))];
      });
      setHasMore(more);
      setNextCursor(data?.nextCursor || null);
      setCurrentPage(append ? currentPage + 1 : 0);
    } catch (err: any) {
      console.error('Failed to fetch workout history:', err);
      setError('Could not load workout history. Please try again.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    fetchHistory();
    workoutApi
      .getExercises({ size: 200 })
      .then((res) => {
        const list = res.data?.content || res.data || [];
        setExerciseOptions(list);
      })
      .catch((err) => console.warn('Could not preload exercises list:', err));
  }, []);

  const handleExportAllPdf = async () => {
    setExportingPdf(true);
    try {
      const [allSessions, plansRes] = await Promise.all([
        workoutApi.getAllWorkoutSessions(),
        workoutApi.getWorkoutPlans().catch(() => null),
      ]);
      const plans = plansRes?.data?.content || plansRes?.data || [];
      downloadWorkoutSummaryPdf({ sessions: allSessions, plans });
      toast.success('Summary exercise PDF report downloaded.', 'PDF Exported');
    } catch (err) {
      console.error('Failed to export workout PDF:', err);
      toast.error('Could not export complete workout history PDF.', 'Export Failed');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportSingleSessionPdf = (sess: CompletedSession) => {
    const datePart = sess.startedAt ? new Date(sess.startedAt).toISOString().split('T')[0] : 'session';
    downloadWorkoutSummaryPdf(
      { sessions: [sess] },
      `physiqlab-workout-${datePart}.pdf`
    );
    toast.success('Workout session PDF downloaded.', 'PDF Exported');
  };

  const handleOpenEditModal = (sess: CompletedSession) => {
    const fallbackVolume = computeSetsVolume(sess.sets);
    const effectiveVolume =
      sess.totalVolumeKg != null && Number(sess.totalVolumeKg) > 0
        ? Number(sess.totalVolumeKg)
        : fallbackVolume > 0
          ? Math.round(fallbackVolume)
          : null;

    setEditingSession(sess);
    setEditSessionName(sess.sessionName || 'Workout Session');
    setEditStartedAt(toLocalDateTimeInput(sess.startedAt));
    setEditDurationMinutes(sess.durationMinutes != null ? String(sess.durationMinutes) : '0');
    setEditTotalVolumeKg(effectiveVolume != null ? String(effectiveVolume) : '');
    setEditRating(sess.rating ?? 0);
    setEditNotes(sess.notes || '');
    setEditSets(sess.sets ? sess.sets.map((s) => hydrateCardioEditFields({ ...s })) : []);
    setNewSetExerciseName('');
    setNewSetWeightKg('50');
    setNewSetReps('10');
    setNewSetDistanceKm('');
    setNewSetDurationMin('');
    setEditError(null);
  };

  const handleCloseEditModal = () => {
    if (savingEdit) return;
    setEditingSession(null);
    setEditError(null);
  };

  const handleEditSetChange = (
    setId: string,
    field:
      | 'exerciseName'
      | 'weightKg'
      | 'reps'
      | 'completed'
      | 'setType'
      | 'cardioDistanceKm'
      | 'cardioSpeedKmh'
      | 'cardioInclinePct'
      | 'cardioDurationMin',
    value: string | boolean
  ) => {
    setEditSets((prev) => {
      const updated = prev.map((s) => {
        if (s.id !== setId) return s;
        if (field === 'completed') {
          return { ...s, completed: Boolean(value) };
        }
        if (field === 'setType') {
          const cur = (s.setType || 'WORKING').toUpperCase();
          const next = cur === 'WORKING' ? 'WARMUP' : cur === 'WARMUP' ? 'ASSISTED' : 'WORKING';
          return { ...s, setType: next };
        }
        if (field === 'exerciseName') {
          const nameVal = String(value);
          const matchedOption = exerciseOptions.find(
            (o) => o.name.toLowerCase() === nameVal.trim().toLowerCase()
          );
          return {
            ...s,
            exercise: matchedOption
              ? { id: matchedOption.id, name: matchedOption.name }
              : { name: nameVal },
          };
        }
        const isCardioField =
          field === 'cardioDistanceKm' ||
          field === 'cardioSpeedKmh' ||
          field === 'cardioInclinePct' ||
          field === 'cardioDurationMin';

        let nextSet: SessionSetItem;
        if (value === '') {
          nextSet = { ...s, [field]: isCardioField ? '' : undefined };
        } else {
          const parsed = Number(value);
          nextSet = { ...s, [field]: Number.isNaN(parsed) ? (isCardioField ? '' : undefined) : Math.max(0, parsed) };
        }

        if (getHistoryCardioKind(nextSet.exercise?.name) === 'runwalk') {
          const dist = Number(nextSet.cardioDistanceKm) || 0;
          const mins = Number(nextSet.cardioDurationMin) || 0;
          const spd = Number(nextSet.cardioSpeedKmh) || 0;
          if (field === 'cardioDistanceKm' && dist > 0 && mins > 0) {
            nextSet.cardioSpeedKmh = Number((dist / (mins / 60)).toFixed(1));
          } else if (field === 'cardioSpeedKmh' && spd > 0 && mins > 0) {
            nextSet.cardioDistanceKm = Number((spd * (mins / 60)).toFixed(2));
          } else if (field === 'cardioDurationMin' && mins > 0) {
            if (dist > 0) {
              nextSet.cardioSpeedKmh = Number((dist / (mins / 60)).toFixed(1));
            } else if (spd > 0) {
              nextSet.cardioDistanceKm = Number((spd * (mins / 60)).toFixed(2));
            }
          }
        }
        return nextSet;
      });
      const recomputed = Math.round(computeSetsVolume(updated));
      setEditTotalVolumeKg(recomputed > 0 ? String(recomputed) : '');
      return updated;
    });
  };

  const handleAddSetInModal = () => {
    const trimmedEx = newSetExerciseName.trim();
    if (!trimmedEx) {
      setEditError('Please choose or type an exercise name before adding a set.');
      return;
    }
    setEditError(null);

    const matchedOption = exerciseOptions.find(
      (o) => o.name.toLowerCase() === trimmedEx.toLowerCase()
    );
    const sameExerciseCount = editSets.filter(
      (s) => (s.exercise?.name || '').toLowerCase() === trimmedEx.toLowerCase()
    ).length;

    const cardio = getHistoryCardioKind(trimmedEx);
    const w = Number(newSetWeightKg);
    const r = Number(newSetReps);
    const distKm = Number(newSetDistanceKm);
    const durMin = Number(newSetDurationMin);
    const speedKmh =
      cardio && distKm > 0 && durMin > 0 ? Number((distKm / (durMin / 60)).toFixed(1)) : '';

    const newItem: SessionSetItem = {
      id: `new-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      exercise: matchedOption ? { id: matchedOption.id, name: matchedOption.name } : { name: trimmedEx },
      setNumber: sameExerciseCount + 1,
      setType: 'WORKING',
      weightKg: cardio ? 0 : Number.isNaN(w) ? 0 : Math.max(0, w),
      reps: cardio ? 0 : Number.isNaN(r) ? 0 : Math.max(0, Math.round(r)),
      durationSeconds: cardio && durMin > 0 ? Math.round(durMin * 60) : undefined,
      distanceMeters: cardio && distKm > 0 ? Math.round(distKm * 1000 * 100) / 100 : undefined,
      speedKph: speedKmh !== '' ? speedKmh : undefined,
      cardioDistanceKm: cardio && distKm > 0 ? distKm : '',
      cardioDurationMin: cardio && durMin > 0 ? durMin : '',
      cardioSpeedKmh: speedKmh,
      completed: true,
      isNew: true,
    };

    setEditSets((prev) => {
      const next = [...prev, newItem];
      const recomputed = Math.round(computeSetsVolume(next));
      setEditTotalVolumeKg(recomputed > 0 ? String(recomputed) : '');
      return next;
    });
    setNewSetDistanceKm('');
    setNewSetDurationMin('');
  };

  const handleRemoveSetInModal = (setItem: SessionSetItem) => {
    setEditSets((prev) => {
      const next = prev.filter((s) => s.id !== setItem.id);
      const recomputed = Math.round(computeSetsVolume(next));
      setEditTotalVolumeKg(recomputed > 0 ? String(recomputed) : '');
      return next;
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSession) return;

    const trimmedName = editSessionName.trim();
    if (!trimmedName) {
      setEditError('Session name is required.');
      return;
    }

    const parsedDuration = editDurationMinutes.trim() === '' ? 0 : Number(editDurationMinutes);
    if (Number.isNaN(parsedDuration) || parsedDuration < 0) {
      setEditError('Duration must be 0 or greater.');
      return;
    }

    let parsedVolume = -1;
    if (editTotalVolumeKg.trim() !== '') {
      const vol = Number(editTotalVolumeKg);
      if (Number.isNaN(vol) || vol < 0) {
        setEditError('Total volume must be 0 or greater.');
        return;
      }
      parsedVolume = vol;
    }

    let startedAtIso = editingSession.startedAt;
    if (editStartedAt) {
      const parsedDate = new Date(editStartedAt);
      if (Number.isNaN(parsedDate.getTime())) {
        setEditError('Please enter a valid date and time.');
        return;
      }
      startedAtIso = parsedDate.toISOString();
    }

    setSavingEdit(true);
    setEditError(null);

    try {
      const setsPayload = editSets.map((s) => {
        const cardio = getHistoryCardioKind(s.exercise?.name);
        const durationSec =
          cardio && s.cardioDurationMin !== undefined && s.cardioDurationMin !== ''
            ? Math.round(Number(s.cardioDurationMin) * 60)
            : s.durationSeconds;
        const distanceMeters =
          cardio && s.cardioDistanceKm !== undefined && s.cardioDistanceKm !== ''
            ? Math.round(Number(s.cardioDistanceKm) * 1000 * 100) / 100
            : undefined;
        const speedKph =
          cardio && s.cardioSpeedKmh !== undefined && s.cardioSpeedKmh !== ''
            ? Number(s.cardioSpeedKmh)
            : undefined;
        const inclinePercent =
          cardio && s.cardioInclinePct !== undefined && s.cardioInclinePct !== ''
            ? Number(s.cardioInclinePct)
            : undefined;
        return {
          ...(s.isNew ? {} : { id: s.id }),
          exercise: s.exercise?.id
            ? { id: s.exercise.id }
            : { name: s.exercise?.name?.trim() || 'Exercise' },
          setNumber: s.setNumber,
          setType: s.setType || 'WORKING',
          weightKg: cardio ? 0 : s.weightKg ?? 0,
          reps: cardio ? 0 : s.reps ?? 0,
          durationSeconds: durationSec,
          distanceMeters,
          speedKph,
          inclinePercent,
          notes: s.notes,
          completed: s.completed,
        };
      });

      await workoutApi.updateWorkoutSession(editingSession.id, {
        sessionName: trimmedName,
        startedAt: startedAtIso,
        durationMinutes: Math.round(parsedDuration),
        totalVolumeKg: parsedVolume,
        rating: editRating > 0 ? editRating : null,
        notes: editNotes.trim(),
        sets: setsPayload,
      });

      toast.success('Workout session updated.', 'Session Saved');
      setEditingSession(null);
      await fetchHistory();
    } catch (err: any) {
      console.error('Failed to update workout session:', err);
      const msg = err?.response?.data?.message || 'Failed to save workout session changes.';
      setEditError(msg);
      toast.error(msg, 'Update Failed');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteSession = (id: string) => {
    setDeleteSessionId(id);
  };

  const confirmDeleteSession = async () => {
    if (!deleteSessionId) return;
    try {
      await workoutApi.deleteSession(deleteSessionId);
      toast.success('Workout session removed.', 'Deleted');
      setDeleteSessionId(null);
      fetchHistory();
    } catch (err: any) {
      console.error('Failed to delete session:', err);
      toast.error('Failed to delete workout session record.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-surface-200 dark:border-surface-800 pb-4">
        <div>
          <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">Workout Session History</h3>
          <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
            Review completed training sessions, duration, and total volume metrics
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportAllPdf}
          disabled={exportingPdf || loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-brand-600/15 border border-brand-500/40 text-brand-700 dark:text-brand-300 hover:bg-brand-600/25 text-xs font-semibold transition-all cursor-pointer disabled:opacity-50"
          title="Download structured PDF summary of all workout sessions for AI analysis"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
          <span>{exportingPdf ? 'Generating...' : 'Download Summary PDF'}</span>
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
          <p className="text-xs text-surface-500 dark:text-surface-400">Loading workout history...</p>
        </div>
      ) : sessions.length === 0 ? (
        <div className="py-16 text-center space-y-3 bg-surface-50 dark:bg-surface-950 rounded-2xl border border-surface-200 dark:border-surface-800">
          <span className="text-3xl">📜</span>
          <p className="text-sm font-medium text-surface-600 dark:text-surface-300">No workout history logged yet</p>
          <p className="text-xs text-surface-400 dark:text-surface-500 max-w-sm mx-auto">
            Complete your active workout sessions to build up your training history timeline.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {sessions.map((sess) => {
            const dateStr = sess.startedAt
              ? new Date(sess.startedAt).toLocaleDateString(undefined, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })
              : 'Recorded Session';

            const setsVol = computeSetsVolume(sess.sets);
            const displayVolume =
              sess.totalVolumeKg != null && Number(sess.totalVolumeKg) > 0
                ? Number(sess.totalVolumeKg)
                : setsVol;

            return (
              <div
                key={sess.id}
                className="bg-surface-50 dark:bg-surface-950 p-5 rounded-2xl border border-surface-200 dark:border-surface-800 hover:border-surface-700 transition-all flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shadow-lg group"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <h4 className="text-base font-bold text-surface-900 dark:text-surface-100 group-hover:text-brand-400 transition-colors">
                      {sess.sessionName || 'Workout Session'}
                    </h4>
                    <span className="text-xs text-surface-500 dark:text-surface-400 font-mono">{dateStr}</span>
                    {sess.sets && sess.sets.length > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-brand-500/15 text-brand-700 dark:text-brand-300 text-[11px] font-semibold border border-brand-500/25">
                        {sess.sets.length} set{sess.sets.length > 1 ? 's' : ''}
                      </span>
                    )}
                    {sess.rating != null && sess.rating > 0 && (
                      <span
                        className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[11px] font-semibold border border-amber-500/20"
                        title={`Rated ${sess.rating} out of 5`}
                      >
                        ★ {sess.rating}/5
                      </span>
                    )}
                  </div>
                  {sess.notes && <p className="text-xs text-surface-500 dark:text-surface-400">{sess.notes}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-4 w-full md:w-auto justify-between md:justify-end border-t md:border-t-0 border-surface-200 dark:border-surface-800 pt-3 md:pt-0">
                  <div className="text-right">
                    <span className="text-[10px] text-surface-500 dark:text-surface-400 uppercase tracking-wider block">
                      Duration
                    </span>
                    <span className="text-sm font-bold text-surface-900 dark:text-surface-100 font-mono">
                      {sess.durationMinutes ?? 0} {(sess.durationMinutes ?? 0) === 1 ? 'minute' : 'minutes'}
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="text-[10px] text-surface-500 dark:text-surface-400 uppercase tracking-wider block">
                      Total Volume
                    </span>
                    <span className="text-sm font-bold text-emerald-500 dark:text-emerald-400 font-mono">
                      {displayVolume > 0 ? `${Math.round(displayVolume).toLocaleString()} kg` : 'N/A'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 ml-2">
                    <button
                      type="button"
                      onClick={() => handleExportSingleSessionPdf(sess)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-500/15 border border-brand-500/40 text-brand-700 dark:text-brand-300 hover:bg-brand-500/25 text-xs font-semibold transition-all cursor-pointer"
                      title="Download PDF report for this session"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                        />
                      </svg>
                      <span>PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(sess)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-yellow-500/15 border border-yellow-500/40 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/25 text-xs font-semibold transition-all cursor-pointer"
                      title="Edit session record"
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
                      onClick={() => handleDeleteSession(sess.id)}
                      className="inline-flex items-center justify-center p-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 transition-all cursor-pointer"
                      title="Delete session record"
                      aria-label="Delete session record"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                        />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {hasMore && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => fetchHistory(true)}
                disabled={loadingMore}
                className="px-5 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 border border-surface-300 dark:border-surface-700 text-xs font-bold text-surface-800 dark:text-surface-100 transition-all cursor-pointer disabled:opacity-50"
              >
                {loadingMore ? 'Loading older sessions...' : 'Load Older Sessions'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Edit Workout Session Modal */}
      {editingSession && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={handleCloseEditModal}
        >
          <div
            className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center border-b border-surface-200 dark:border-surface-800 pb-4">
              <div>
                <h3 className="text-xl font-bold text-surface-900 dark:text-surface-100">Edit Workout Session</h3>
                <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                  Update session title, timing, sets & reps, volume, rating, or notes
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseEditModal}
                disabled={savingEdit}
                className="text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 p-1 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            {editError && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-500 dark:text-red-400 p-3 rounded-xl text-xs">
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Session Name (Type of Workout)
                </label>
                <input
                  type="text"
                  required
                  value={editSessionName}
                  onChange={(e) => setEditSessionName(e.target.value)}
                  placeholder="e.g. Push Day, Pull Day, Full Body Strength"
                  className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Day & Date
                </label>
                <input
                  type="datetime-local"
                  value={editStartedAt}
                  onChange={(e) => setEditStartedAt(e.target.value)}
                  className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500 [color-scheme:light] dark:[color-scheme:dark]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                    Duration (mins)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={editDurationMinutes}
                    onChange={(e) => setEditDurationMinutes(e.target.value)}
                    className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm font-mono rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                    Total Volume (kg)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Optional (N/A)"
                    value={editTotalVolumeKg}
                    onChange={(e) => setEditTotalVolumeKg(e.target.value)}
                    className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm font-mono rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider">
                    Session Rating
                  </label>
                  {editRating > 0 && (
                    <button
                      type="button"
                      onClick={() => setEditRating(0)}
                      className="text-[11px] text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setEditRating(editRating === star ? 0 : star)}
                      className={`px-2.5 py-1.5 rounded-lg border text-sm transition-all cursor-pointer ${
                        star <= editRating
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-500 dark:text-amber-400'
                          : 'bg-surface-50 dark:bg-surface-950 border-surface-200 dark:border-surface-800 text-surface-400 hover:text-amber-400'
                      }`}
                      title={`Rate ${star} star${star > 1 ? 's' : ''}`}
                    >
                      ★
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="How did the workout feel? Any PRs or adjustments..."
                  className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
                />
              </div>

              {/* Exercise Sets & Reps Editor */}
              <div className="space-y-2.5 pt-2 border-t border-surface-200 dark:border-surface-800">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider">
                    Exercise Sets & Reps
                  </label>
                  <span className="text-[11px] text-surface-400">
                    Pick from library or type any exercise name
                  </span>
                </div>

                {editSets.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300">
                    No sets were stored for this session yet. Select an exercise below and click <strong>+ Add Set</strong>, then <strong>Save Changes</strong>.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    <div className="grid grid-cols-12 gap-2 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-surface-400">
                      <div className="col-span-5">Exercise</div>
                      <div className="col-span-2 text-center">kg</div>
                      <div className="col-span-2 text-center">Reps</div>
                      <div className="col-span-3 text-right">Status / Del</div>
                    </div>
                    {editSets.map((s) => {
                      const cardio = getHistoryCardioKind(s.exercise?.name);
                      const livePace =
                        cardio === 'runwalk' || cardio === 'treadmill'
                          ? formatHistoryPace(s.cardioSpeedKmh, s.cardioDistanceKm, s.cardioDurationMin)
                          : null;
                      return (
                      <div
                        key={s.id}
                        className="grid grid-cols-12 gap-2 items-center bg-surface-50 dark:bg-surface-950 p-2 rounded-xl border border-surface-200 dark:border-surface-800 text-xs"
                      >
                        <div className="col-span-12 sm:col-span-5 space-y-0.5">
                          <ExerciseComboBox
                            value={s.exercise?.name || ''}
                            onChange={(val) => handleEditSetChange(s.id, 'exerciseName', val)}
                            options={exerciseOptions}
                            placeholder="Search or type exercise..."
                            inputClassName="w-full bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg pl-2 pr-6 py-1 text-xs font-semibold text-surface-900 dark:text-surface-100 focus:outline-none focus:border-brand-500"
                          />
                          <div className="flex items-center gap-2 pl-1">
                            <span className="text-[10px] text-surface-500 font-mono">Set {s.setNumber}</span>
                            {!cardio && (
                            <button
                              type="button"
                              onClick={() => handleEditSetChange(s.id, 'setType', true)}
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider cursor-pointer ${
                                (s.setType || '').toUpperCase() === 'WARMUP'
                                  ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40'
                                  : (s.setType || '').toUpperCase() === 'ASSISTED'
                                  ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                                  : 'bg-surface-200 dark:bg-surface-800 text-surface-500 hover:text-surface-200'
                              }`}
                              title="Cycle set type: WORK -> WARMUP -> ASSISTED"
                            >
                              {(s.setType || '').toUpperCase() === 'WARMUP'
                                ? 'WARMUP'
                                : (s.setType || '').toUpperCase() === 'ASSISTED'
                                ? 'ASSISTED'
                                : 'WORK'}
                            </button>
                            )}
                            {livePace && (
                              <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                                {livePace}
                              </span>
                            )}
                          </div>
                        </div>
                        {cardio === 'runwalk' ? (
                          <div className="col-span-8 sm:col-span-4 grid grid-cols-3 gap-1">
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.01"
                              min="0"
                              value={s.cardioDistanceKm ?? ''}
                              placeholder="km"
                              onChange={(e) => handleEditSetChange(s.id, 'cardioDistanceKm', e.target.value)}
                              className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              title="Distance (km)"
                            />
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.1"
                              min="0"
                              value={s.cardioSpeedKmh ?? ''}
                              placeholder="km/h"
                              onChange={(e) => handleEditSetChange(s.id, 'cardioSpeedKmh', e.target.value)}
                              className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              title="Speed (km/h)"
                            />
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.1"
                              min="0"
                              value={s.cardioDurationMin ?? ''}
                              placeholder="min"
                              onChange={(e) => handleEditSetChange(s.id, 'cardioDurationMin', e.target.value)}
                              className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              title="Duration (minutes)"
                            />
                          </div>
                        ) : cardio === 'treadmill' ? (
                          <div className="col-span-8 sm:col-span-4 grid grid-cols-3 gap-1">
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.5"
                              min="0"
                              value={s.cardioInclinePct ?? ''}
                              placeholder="Incl%"
                              onChange={(e) => handleEditSetChange(s.id, 'cardioInclinePct', e.target.value)}
                              className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              title="Incline %"
                            />
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.1"
                              min="0"
                              value={s.cardioSpeedKmh ?? ''}
                              placeholder="km/h"
                              onChange={(e) => handleEditSetChange(s.id, 'cardioSpeedKmh', e.target.value)}
                              className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              title="Speed (km/h)"
                            />
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.1"
                              min="0"
                              value={s.cardioDurationMin ?? ''}
                              placeholder="min"
                              onChange={(e) => handleEditSetChange(s.id, 'cardioDurationMin', e.target.value)}
                              className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              title="Duration (minutes)"
                            />
                          </div>
                        ) : cardio ? (
                          <div className="col-span-8 sm:col-span-4">
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.1"
                              min="0"
                              value={s.cardioDurationMin ?? ''}
                              placeholder="Duration (min)"
                              onChange={(e) => handleEditSetChange(s.id, 'cardioDurationMin', e.target.value)}
                              className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1.5 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              title="Duration (minutes)"
                            />
                          </div>
                        ) : (
                          <>
                        <div className="col-span-4 sm:col-span-2">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.5"
                            min="0"
                            value={s.weightKg ?? ''}
                            placeholder="0"
                            onChange={(e) => handleEditSetChange(s.id, 'weightKg', e.target.value)}
                            className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1.5 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            aria-label="Weight (kg)"
                            title="Weight (kg)"
                          />
                        </div>
                        <div className="col-span-4 sm:col-span-2">
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            value={s.reps ?? ''}
                            placeholder="0"
                            onChange={(e) => handleEditSetChange(s.id, 'reps', e.target.value)}
                            className="w-full min-w-0 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-1.5 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            aria-label="Reps"
                            title="Reps"
                          />
                        </div>
                          </>
                        )}
                        <div className="col-span-4 sm:col-span-3 flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleEditSetChange(s.id, 'completed', !s.completed)}
                            aria-label={s.completed ? 'Mark set incomplete' : 'Mark set complete'}
                            aria-pressed={s.completed}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs transition-all cursor-pointer border-2 ${
                              s.completed
                                ? 'bg-emerald-500 border-emerald-500 text-white'
                                : 'bg-white dark:bg-surface-900 border-surface-300 dark:border-surface-600 hover:border-emerald-500'
                            }`}
                            title={s.completed ? 'Completed' : 'Not completed'}
                          >
                            {s.completed ? '✓' : ''}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveSetInModal(s)}
                            className="w-7 h-7 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 flex items-center justify-center text-xs font-bold transition-all cursor-pointer"
                            title="Remove set"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}

                {/* Quick Add Set row */}
                {(() => {
                  const newCardio = getHistoryCardioKind(newSetExerciseName);
                  return (
                <div className="space-y-1.5 bg-surface-100/70 dark:bg-surface-950/70 p-2.5 rounded-xl border border-dashed border-surface-300 dark:border-surface-700 text-xs">
                  <div className="grid grid-cols-12 gap-2 px-0.5 text-[10px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                    <div className="col-span-5">Add Exercise</div>
                    <div className="col-span-2 text-center">{newCardio ? 'km' : 'kg'}</div>
                    <div className="col-span-2 text-center">{newCardio ? 'min' : 'Reps'}</div>
                    <div className="col-span-3"></div>
                  </div>
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-5">
                      <ExerciseComboBox
                        value={newSetExerciseName}
                        onChange={setNewSetExerciseName}
                        options={exerciseOptions}
                        placeholder="Select or type exercise..."
                      />
                    </div>
                    {newCardio ? (
                      <>
                        <div className="col-span-2">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            value={newSetDistanceKm}
                            onChange={(e) => setNewSetDistanceKm(e.target.value)}
                            placeholder="km"
                            className="w-full bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-2 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100"
                            title="Distance (km)"
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            value={newSetDurationMin}
                            onChange={(e) => setNewSetDurationMin(e.target.value)}
                            placeholder="min"
                            className="w-full bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-2 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100"
                            title="Duration (minutes)"
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="col-span-2">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={newSetWeightKg}
                            onChange={(e) => setNewSetWeightKg(e.target.value)}
                            placeholder="kg"
                            className="w-full bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-2 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100"
                            title="Weight (kg)"
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            min="0"
                            value={newSetReps}
                            onChange={(e) => setNewSetReps(e.target.value)}
                            placeholder="reps"
                            className="w-full bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 rounded-lg px-2 py-1.5 text-center font-mono text-surface-900 dark:text-surface-100"
                            title="Reps"
                          />
                        </div>
                      </>
                    )}
                    <div className="col-span-3 flex justify-end">
                      <button
                        type="button"
                        onClick={handleAddSetInModal}
                        className="w-full py-1.5 px-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-semibold text-xs transition-all cursor-pointer"
                      >
                        + Add Set
                      </button>
                    </div>
                  </div>
                </div>
                  );
                })()}
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-surface-200 dark:border-surface-800">
                <button
                  type="button"
                  onClick={handleCloseEditModal}
                  disabled={savingEdit}
                  className="px-4 py-2 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-300 text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 bg-brand-600 hover:bg-brand-500 text-white text-sm font-semibold rounded-lg shadow-lg shadow-brand-600/20 transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {savingEdit ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                      Saving...
                    </>
                  ) : (
                    'Save Changes'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Workout Session Confirmation Modal */}
      {deleteSessionId && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeleteSessionId(null)}
        >
          <div
            className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">Delete Workout Session</h3>
            <p className="text-sm text-surface-600 dark:text-surface-300">
              Are you sure you want to delete this completed workout session record?
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteSessionId(null)}
                className="px-4 py-2 rounded-xl bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteSession}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer"
              >
                Delete Session
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
