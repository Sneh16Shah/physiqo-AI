import React, { useState, useEffect, useMemo, useRef } from 'react';
import { workoutApi } from '../../../api/workout.api';

interface RawSetItem {
  id?: string;
  exercise?: {
    id?: string;
    name?: string;
    category?: string;
  };
  setNumber?: number;
  setType?: string;
  weightKg?: number;
  reps?: number;
  durationSeconds?: number;
  distanceMeters?: number | null;
  speedKph?: number | null;
  inclinePercent?: number | null;
  completed?: boolean;
  notes?: string;
}

interface AnalyticsResponse {
  cardioNames: string[];
  strengthNames: string[];
  strengthExercise: string;
  cardioDays: Array<Omit<CardioDayPoint, 'dateLabel'>>;
  cardioSummary: {
    totalKm: number;
    totalMin: number;
    pacedMin: number;
    avgSpeedKmh: number;
    peakSpeedKmh: number;
    sessionsCount: number;
    activeDays: number;
  };
  cardioLogs: Array<{
    id: string;
    dateKey: string;
    exerciseName: string;
    distanceKm: number;
    speedKmh: number;
    durationMinutes: number;
    inclinePct: number | null;
  }>;
  strengthDays: Array<Omit<StrengthDayPoint, 'dateLabel'>>;
  strengthSummary: {
    bestWeight: number;
    best1Rm: number;
    totalVolume: number;
    sessionsCount: number;
    activeDays: number;
    assistedSetsCount: number;
    assistedVolume: number;
    bestAssistedWeight: number | null;
    bestAssistedSetLabel: string;
  };
}

interface RawSession {
  id: string;
  sessionName?: string;
  startedAt?: string;
  completedAt?: string;
  durationMinutes?: number;
  sets?: RawSetItem[];
}

interface CardioDayPoint {
  dateKey: string;
  dateLabel: string;
  distanceKm: number;
  avgSpeedKmh: number;
  peakSpeedKmh: number;
  durationMinutes: number;
  pacedDurationMinutes: number;
  avgInclinePct: number | null;
  sessionsCount: number;
}

interface StrengthDayPoint {
  dateKey: string;
  dateLabel: string;
  maxWeightKg: number;
  est1RmKg: number;
  volumeKg: number;
  bestSetLabel: string;
  workingSetsCount: number;
  assistedSetsCount: number;
  assistedBestWeightKg: number | null;
  assistedBestSetLabel: string;
  sessionsCount: number;
}

const isCardioExerciseName = (name?: string): boolean => {
  const n = (name || '').toLowerCase();
  return (
    n.includes('treadmill') ||
    n.includes('cycle') ||
    n.includes('cycling') ||
    n.includes('bike') ||
    n.includes('step up') ||
    n.includes('step-up') ||
    n.includes('step down') ||
    n.includes('stair') ||
    /\b(run|running|jog|jogging|sprint|walk|walking)\b/.test(n)
  );
};

const readCardioSetMetrics = (set: RawSetItem) => {
  const durationMinutes =
    set.durationSeconds != null && set.durationSeconds > 0
      ? Number(set.durationSeconds) / 60
      : 0;

  let speedKmh = set.speedKph != null && Number(set.speedKph) > 0 ? Number(set.speedKph) : 0;
  let distanceKm =
    set.distanceMeters != null && Number(set.distanceMeters) > 0
      ? Number(set.distanceMeters) / 1000
      : 0;
  const inclinePct = set.inclinePercent != null ? Number(set.inclinePercent) : null;

  if (distanceKm === 0 && speedKmh > 0 && durationMinutes > 0) {
    distanceKm = (speedKmh * durationMinutes) / 60;
  }
  if (speedKmh === 0 && distanceKm > 0 && durationMinutes > 0) {
    speedKmh = distanceKm / (durationMinutes / 60);
  }

  return { distanceKm, speedKmh, durationMinutes, inclinePct };
};

const formatPace = (speedKmh: number): string => {
  if (!speedKmh || speedKmh <= 0) return '—';
  const totalSec = Math.round(3600 / speedKmh);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')} /km`;
};

const toDateKey = (iso?: string): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatShortDate = (dateKey: string): string => {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

export const WorkoutTrendsTab: React.FC = () => {
  const [sessions, setSessions] = useState<RawSession[]>([]);
  const [serverAnalytics, setServerAnalytics] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<'cardio' | 'strength'>('cardio');
  const [timeframe, setTimeframe] = useState<'7D' | '30D' | '90D' | 'ALL'>('30D');
  const [cardioFilter, setCardioFilter] = useState<string>('ALL');
  const [selectedStrengthEx, setSelectedStrengthEx] = useState<string>('');
  const [hoveredCardioIdx, setHoveredCardioIdx] = useState<number | null>(null);
  const [hoveredStrengthIdx, setHoveredStrengthIdx] = useState<number | null>(null);
  const hasAutoSelectedMode = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const loadAnalytics = async () => {
      setLoading(true);
      setError(null);
      try {
        const now = Date.now();
        const cutoffDays =
          timeframe === '7D' ? 7 : timeframe === '30D' ? 30 : timeframe === '90D' ? 90 : null;
        const fromIso = cutoffDays
          ? new Date(now - cutoffDays * 24 * 60 * 60 * 1000).toISOString()
          : undefined;

        const res = await workoutApi.getWorkoutAnalytics({
          from: fromIso,
          cardioFilter,
          strengthExercise: selectedStrengthEx || undefined,
        });
        if (!cancelled && res.data) {
          setServerAnalytics(res.data as AnalyticsResponse);
          setSessions([]);
          if (!selectedStrengthEx && res.data.strengthExercise) {
            setSelectedStrengthEx(res.data.strengthExercise);
          }
          return;
        }
      } catch (analyticsErr) {
        // Fallback to cursor-paginated full session fetch if the backend does not expose /analytics.
        console.warn('Analytics endpoint unavailable, falling back to paginated sessions:', analyticsErr);
      }

      try {
        const allSessions = await workoutApi.getAllWorkoutSessions();
        if (!cancelled) {
          setServerAnalytics(null);
          setSessions(Array.isArray(allSessions) ? allSessions : []);
        }
      } catch (err) {
        console.error('Failed to load workout trends:', err);
        if (!cancelled) setError('Could not load workout history for trends.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadAnalytics().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [timeframe, cardioFilter, selectedStrengthEx]);

  const filteredSessions = useMemo(() => {
    const now = Date.now();
    const cutoffDays = timeframe === '7D' ? 7 : timeframe === '30D' ? 30 : timeframe === '90D' ? 90 : null;
    const cutoffMs = cutoffDays ? now - cutoffDays * 24 * 60 * 60 * 1000 : null;

    return sessions.filter((s) => {
      const ts = s.startedAt || s.completedAt;
      if (!ts) return false;
      if (cutoffMs && new Date(ts).getTime() < cutoffMs) return false;
      return true;
    });
  }, [sessions, timeframe]);

  // Discover all cardio and strength exercise names
  const { cardioNames, strengthNames } = useMemo(() => {
    if (serverAnalytics) {
      return {
        cardioNames: serverAnalytics.cardioNames || [],
        strengthNames: serverAnalytics.strengthNames || [],
      };
    }

    const cardioSet = new Set<string>();
    const strengthCounts = new Map<string, number>();

    for (const s of sessions) {
      for (const set of s.sets || []) {
        if (!set.completed) continue;
        const name = set.exercise?.name;
        if (!name) continue;
        if (isCardioExerciseName(name) || set.exercise?.category === 'CARDIO') {
          cardioSet.add(name);
        } else {
          strengthCounts.set(name, (strengthCounts.get(name) || 0) + 1);
        }
      }
    }

    const sortedStrength = Array.from(strengthCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);

    return {
      cardioNames: Array.from(cardioSet).sort(),
      strengthNames: sortedStrength,
    };
  }, [serverAnalytics, sessions]);

  useEffect(() => {
    if (!selectedStrengthEx && strengthNames.length > 0) {
      setSelectedStrengthEx(strengthNames[0] || '');
    }
  }, [strengthNames, selectedStrengthEx]);

  // Automatically open Strength PRs if the user has logged strength exercises and no cardio yet.
  useEffect(() => {
    if (hasAutoSelectedMode.current || loading) return;
    if (cardioNames.length === 0 && strengthNames.length > 0) {
      setMode('strength');
      hasAutoSelectedMode.current = true;
    } else if (cardioNames.length > 0 || strengthNames.length > 0) {
      hasAutoSelectedMode.current = true;
    }
  }, [cardioNames, strengthNames, loading]);

  // Aggregate Cardio Data by Day
  const { cardioDays, cardioSummary, cardioLogs } = useMemo(() => {
    if (serverAnalytics) {
      return {
        cardioDays: (serverAnalytics.cardioDays || []).map((d) => ({
          ...d,
          dateLabel: formatShortDate(d.dateKey),
        })),
        cardioSummary: serverAnalytics.cardioSummary,
        cardioLogs: (serverAnalytics.cardioLogs || []).map((l) => ({
          ...l,
          dateLabel: formatShortDate(l.dateKey),
        })),
      };
    }

    const dayMap = new Map<
      string,
      {
        dist: number;
        dur: number;
        pacedDist: number;
        pacedDur: number;
        speedWeightedSum: number;
        speedDur: number;
        speedSimple: number[];
        peakSpeed: number;
        inclines: number[];
        sessionIds: Set<string>;
      }
    >();

    const allSessionIds = new Set<string>();
    let rawTotalKm = 0;
    let rawTotalDur = 0;
    let totalPacedKm = 0;
    let totalPacedDur = 0;
    let totalSpeedWeightedSum = 0;
    let totalSpeedDur = 0;
    const totalSpeedSimple: number[] = [];

    const logs: Array<{
      id: string;
      dateKey: string;
      dateLabel: string;
      exerciseName: string;
      distanceKm: number;
      speedKmh: number;
      durationMinutes: number;
      inclinePct: number | null;
    }> = [];

    for (const s of filteredSessions) {
      const dateKey = toDateKey(s.startedAt || s.completedAt);
      if (!dateKey) continue;

      for (const set of s.sets || []) {
        if (!set.completed) continue;
        const exName = set.exercise?.name || '';
        const isCardio = isCardioExerciseName(exName) || set.exercise?.category === 'CARDIO';
        if (!isCardio) continue;
        if (cardioFilter !== 'ALL' && exName !== cardioFilter) continue;

        const { distanceKm, speedKmh, durationMinutes, inclinePct } = readCardioSetMetrics(set);
        if (distanceKm === 0 && speedKmh === 0 && durationMinutes === 0) continue;

        allSessionIds.add(s.id);
        rawTotalKm += distanceKm;
        rawTotalDur += durationMinutes;

        logs.push({
          id: set.id || `${s.id}-${set.setNumber}`,
          dateKey,
          dateLabel: formatShortDate(dateKey),
          exerciseName: exName,
          distanceKm,
          speedKmh,
          durationMinutes,
          inclinePct,
        });

        const cur = dayMap.get(dateKey) || {
          dist: 0,
          dur: 0,
          pacedDist: 0,
          pacedDur: 0,
          speedWeightedSum: 0,
          speedDur: 0,
          speedSimple: [],
          peakSpeed: 0,
          inclines: [],
          sessionIds: new Set<string>(),
        };

        cur.dist += distanceKm;
        cur.dur += durationMinutes;
        cur.sessionIds.add(s.id);

        // Only include activities with both valid distance and valid duration in pace calculations.
        // Time-only cardio (e.g. stationary cycling without distance) stays in total cardio duration only.
        if (distanceKm > 0 && durationMinutes > 0) {
          cur.pacedDist += distanceKm;
          cur.pacedDur += durationMinutes;
          totalPacedKm += distanceKm;
          totalPacedDur += durationMinutes;
        } else if (speedKmh > 0) {
          cur.speedSimple.push(speedKmh);
          totalSpeedSimple.push(speedKmh);
          if (durationMinutes > 0) {
            cur.speedWeightedSum += speedKmh * durationMinutes;
            cur.speedDur += durationMinutes;
            totalSpeedWeightedSum += speedKmh * durationMinutes;
            totalSpeedDur += durationMinutes;
          }
        }

        if (speedKmh > 0) {
          cur.peakSpeed = Math.max(cur.peakSpeed, speedKmh);
        }
        if (inclinePct !== null) cur.inclines.push(inclinePct);
        dayMap.set(dateKey, cur);
      }
    }

    const sortedDays: CardioDayPoint[] = Array.from(dayMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([dateKey, v]) => {
        const avgSpeed =
          v.pacedDist > 0 && v.pacedDur > 0
            ? v.pacedDist / (v.pacedDur / 60)
            : v.speedDur > 0
            ? v.speedWeightedSum / v.speedDur
            : v.speedSimple.length > 0
            ? v.speedSimple.reduce((a, b) => a + b, 0) / v.speedSimple.length
            : 0;
        const avgIncline =
          v.inclines.length > 0 ? v.inclines.reduce((a, b) => a + b, 0) / v.inclines.length : null;
        return {
          dateKey,
          dateLabel: formatShortDate(dateKey),
          distanceKm: Number(v.dist.toFixed(2)),
          avgSpeedKmh: Number(avgSpeed.toFixed(1)),
          peakSpeedKmh: Number(v.peakSpeed.toFixed(1)),
          durationMinutes: Math.round(v.dur),
          pacedDurationMinutes: Math.round(v.pacedDur),
          avgInclinePct: avgIncline !== null ? Number(avgIncline.toFixed(1)) : null,
          sessionsCount: v.sessionIds.size,
        };
      });

    const peakSpeed = sortedDays.reduce((m, d) => Math.max(m, d.peakSpeedKmh), 0);
    const avgSpeed =
      totalPacedKm > 0 && totalPacedDur > 0
        ? totalPacedKm / (totalPacedDur / 60)
        : totalSpeedDur > 0
        ? totalSpeedWeightedSum / totalSpeedDur
        : totalSpeedSimple.length > 0
        ? totalSpeedSimple.reduce((a, b) => a + b, 0) / totalSpeedSimple.length
        : 0;

    return {
      cardioDays: sortedDays,
      cardioSummary: {
        totalKm: Number(rawTotalKm.toFixed(2)),
        totalMin: Math.round(rawTotalDur),
        pacedMin: Math.round(totalPacedDur),
        avgSpeedKmh: Number(avgSpeed.toFixed(1)),
        peakSpeedKmh: Number(peakSpeed.toFixed(1)),
        sessionsCount: allSessionIds.size,
        activeDays: sortedDays.length,
      },
      cardioLogs: logs.sort((a, b) => b.dateKey.localeCompare(a.dateKey)).slice(0, 20),
    };
  }, [serverAnalytics, filteredSessions, cardioFilter]);

  // Aggregate Strength Data by Day for selectedStrengthEx
  const { strengthDays, strengthSummary } = useMemo(() => {
    if (serverAnalytics) {
      return {
        strengthDays: (serverAnalytics.strengthDays || []).map((d) => ({
          ...d,
          dateLabel: formatShortDate(d.dateKey),
        })),
        strengthSummary: serverAnalytics.strengthSummary,
      };
    }

    if (!selectedStrengthEx) {
      return {
        strengthDays: [] as StrengthDayPoint[],
        strengthSummary: {
          bestWeight: 0,
          best1Rm: 0,
          totalVolume: 0,
          sessionsCount: 0,
          activeDays: 0,
          assistedSetsCount: 0,
          assistedVolume: 0,
          bestAssistedWeight: null as number | null,
          bestAssistedSetLabel: '',
        },
      };
    }

    const dayMap = new Map<
      string,
      {
        maxWeight: number;
        best1Rm: number;
        volume: number;
        bestSetLabel: string;
        workingSetsCount: number;
        assistedSetsCount: number;
        assistedBestWeight: number | null;
        assistedBestReps: number;
        assistedBestSetLabel: string;
        sessionIds: Set<string>;
      }
    >();

    const allSessionIds = new Set<string>();
    let totalAssistedSets = 0;
    let totalAssistedVolume = 0;
    let overallBestAssistedWeight: number | null = null;
    let overallBestAssistedReps = 0;
    let overallBestAssistedLabel = '';

    for (const s of filteredSessions) {
      const dateKey = toDateKey(s.startedAt || s.completedAt);
      if (!dateKey) continue;

      for (const set of s.sets || []) {
        if (!set.completed) continue;
        if ((set.exercise?.name || '') !== selectedStrengthEx) continue;

        const weight = Number(set.weightKg) || 0;
        const reps = Number(set.reps) || 0;
        const t = (set.setType || '').toUpperCase();
        const isWarmup = t === 'WARMUP';
        const isAssisted = t === 'ASSISTED';
        const isWorking = !isWarmup && !isAssisted;

        allSessionIds.add(s.id);

        const cur = dayMap.get(dateKey) || {
          maxWeight: 0,
          best1Rm: 0,
          volume: 0,
          bestSetLabel: '',
          workingSetsCount: 0,
          assistedSetsCount: 0,
          assistedBestWeight: null,
          assistedBestReps: 0,
          assistedBestSetLabel: '',
          sessionIds: new Set<string>(),
        };
        cur.sessionIds.add(s.id);

        if (isWorking) {
          // Only working sets contribute to weight PRs, estimated 1RM, and working volume.
          const est1Rm =
            weight > 0 && reps > 0
              ? reps === 1
                ? weight
                : weight * (1 + reps / 30)
              : 0;
          const vol = weight * reps;

          cur.workingSetsCount += 1;
          cur.volume += vol;
          if (weight > cur.maxWeight || (weight === cur.maxWeight && (weight > 0 || reps > 0))) {
            cur.maxWeight = weight;
            cur.bestSetLabel = `${weight}kg × ${reps}`;
          }
          if (est1Rm > cur.best1Rm) {
            cur.best1Rm = est1Rm;
          }
        } else if (isAssisted) {
          // Track assisted sets separately; lower assistance weight indicates stronger performance.
          cur.assistedSetsCount += 1;
          totalAssistedSets += 1;
          totalAssistedVolume += weight * reps;

          if (reps > 0) {
            const isBetterForDay =
              cur.assistedBestWeight === null ||
              weight < cur.assistedBestWeight ||
              (weight === cur.assistedBestWeight && reps > cur.assistedBestReps);
            if (isBetterForDay) {
              cur.assistedBestWeight = weight;
              cur.assistedBestReps = reps;
              cur.assistedBestSetLabel = `${weight}kg assist × ${reps}`;
            }

            const isBetterOverall =
              overallBestAssistedWeight === null ||
              weight < overallBestAssistedWeight ||
              (weight === overallBestAssistedWeight && reps > overallBestAssistedReps);
            if (isBetterOverall) {
              overallBestAssistedWeight = weight;
              overallBestAssistedReps = reps;
              overallBestAssistedLabel = `${weight}kg assist × ${reps}`;
            }
          }
        }
        // Warm-up sets are excluded from PRs, estimated 1RM, and working volume.

        dayMap.set(dateKey, cur);
      }
    }

    const sortedDays: StrengthDayPoint[] = Array.from(dayMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([dateKey, v]) => ({
        dateKey,
        dateLabel: formatShortDate(dateKey),
        maxWeightKg: Number(v.maxWeight.toFixed(1)),
        est1RmKg: Number(v.best1Rm.toFixed(1)),
        volumeKg: Math.round(v.volume),
        bestSetLabel:
          v.bestSetLabel || (v.assistedSetsCount > 0 ? v.assistedBestSetLabel || 'Assisted only' : 'Warm-up only'),
        workingSetsCount: v.workingSetsCount,
        assistedSetsCount: v.assistedSetsCount,
        assistedBestWeightKg: v.assistedBestWeight !== null ? Number(v.assistedBestWeight.toFixed(1)) : null,
        assistedBestSetLabel: v.assistedBestSetLabel,
        sessionsCount: v.sessionIds.size,
      }));

    return {
      strengthDays: sortedDays,
      strengthSummary: {
        bestWeight: sortedDays.reduce((m, d) => Math.max(m, d.maxWeightKg), 0),
        best1Rm: sortedDays.reduce((m, d) => Math.max(m, d.est1RmKg), 0),
        totalVolume: sortedDays.reduce((s, d) => s + d.volumeKg, 0),
        sessionsCount: allSessionIds.size,
        activeDays: sortedDays.length,
        assistedSetsCount: totalAssistedSets,
        assistedVolume: Math.round(totalAssistedVolume),
        bestAssistedWeight:
          overallBestAssistedWeight !== null ? Number(overallBestAssistedWeight.toFixed(1)) : null,
        bestAssistedSetLabel: overallBestAssistedLabel,
      },
    };
  }, [serverAnalytics, filteredSessions, selectedStrengthEx]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-surface-400">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-500 mb-3" />
        <p className="text-xs">Loading workout analytics...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/30 text-red-500 dark:text-red-400 p-4 rounded-xl text-xs">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-surface-200 dark:border-surface-800 pb-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode('cardio')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              mode === 'cardio'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/20'
                : 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-700'
            }`}
          >
            🏃 Running, Walking & Cardio
          </button>
          <button
            type="button"
            onClick={() => setMode('strength')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              mode === 'strength'
                ? 'bg-brand-600 text-white shadow-md shadow-brand-600/20'
                : 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-700'
            }`}
          >
            🏋️ Strength Progression
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'cardio' ? (
            <select
              value={cardioFilter}
              onChange={(e) => setCardioFilter(e.target.value)}
              className="bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-medium rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
            >
              <option value="ALL">All Cardio ({cardioNames.length})</option>
              {cardioNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={selectedStrengthEx}
              onChange={(e) => setSelectedStrengthEx(e.target.value)}
              className="bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-medium rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500 max-w-[220px]"
            >
              {strengthNames.length === 0 ? (
                <option value="">No strength exercises logged</option>
              ) : (
                strengthNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))
              )}
            </select>
          )}

          <div className="flex bg-surface-100 dark:bg-surface-800 p-1 rounded-xl">
            {(['7D', '30D', '90D', 'ALL'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  timeframe === tf
                    ? 'bg-white dark:bg-surface-900 text-brand-600 dark:text-brand-400 shadow-xs'
                    : 'text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* CARDIO DASHBOARD */}
      {mode === 'cardio' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Total Distance
              </div>
              <div className="text-2xl font-bold text-surface-900 dark:text-surface-100 mt-1 font-mono">
                {cardioSummary.totalKm} <span className="text-xs font-normal text-surface-500">km</span>
              </div>
            </div>
            <div className="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Avg Speed / Pace
              </div>
              <div className="text-2xl font-bold text-brand-600 dark:text-brand-400 mt-1 font-mono">
                {cardioSummary.avgSpeedKmh} <span className="text-xs font-normal text-surface-500">km/h</span>
              </div>
              <div className="text-[11px] text-surface-500 dark:text-surface-400 mt-0.5">
                {formatPace(cardioSummary.avgSpeedKmh)}
                {cardioSummary.pacedMin > 0 && cardioSummary.pacedMin < cardioSummary.totalMin
                  ? ` (${cardioSummary.pacedMin} min paced)`
                  : ''}
              </div>
            </div>
            <div className="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Peak Speed
              </div>
              <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 font-mono">
                {cardioSummary.peakSpeedKmh} <span className="text-xs font-normal text-surface-500">km/h</span>
              </div>
            </div>
            <div className="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Total Cardio Time
              </div>
              <div className="text-2xl font-bold text-surface-900 dark:text-surface-100 mt-1 font-mono">
                {cardioSummary.totalMin} <span className="text-xs font-normal text-surface-500">min</span>
              </div>
              <div className="text-[11px] text-surface-500 dark:text-surface-400 mt-0.5">
                {cardioSummary.sessionsCount} session{cardioSummary.sessionsCount === 1 ? '' : 's'} · {cardioSummary.activeDays} day{cardioSummary.activeDays === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          {cardioDays.length === 0 ? (
            <div className="text-center py-14 border-2 border-dashed border-surface-200 dark:border-surface-800 rounded-2xl">
              <p className="text-sm font-semibold text-surface-700 dark:text-surface-300">
                No cardio sessions logged in this timeframe
              </p>
              <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
                Start a session with Running, Walking, or Treadmill and mark sets complete to see km & speed charts.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Distance Over Days Bar Chart */}
              <div className="rounded-2xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-surface-900 dark:text-surface-100">
                      Distance Over Days (km)
                    </h4>
                    <p className="text-[11px] text-surface-500 dark:text-surface-400">
                      Total kilometers covered per day
                    </p>
                  </div>
                  {hoveredCardioIdx !== null && cardioDays[hoveredCardioIdx] && (
                    <div className="text-right text-xs">
                      <span className="font-bold text-brand-600 dark:text-brand-400">
                        {cardioDays[hoveredCardioIdx].distanceKm} km
                      </span>
                      <span className="text-surface-500 ml-1.5">
                        ({cardioDays[hoveredCardioIdx].dateLabel})
                      </span>
                    </div>
                  )}
                </div>

                {(() => {
                  const maxKm = Math.max(1, ...cardioDays.map((d) => d.distanceKm));
                  const w = 520;
                  const h = 180;
                  const padL = 32;
                  const padR = 12;
                  const padT = 14;
                  const padB = 26;
                  const plotW = w - padL - padR;
                  const plotH = h - padT - padB;
                  const slotW = plotW / cardioDays.length;
                  const barW = Math.min(34, Math.max(8, slotW * 0.62));

                  return (
                    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-48 overflow-visible">
                      {[0, 0.5, 1].map((frac) => {
                        const y = padT + plotH * (1 - frac);
                        return (
                          <g key={frac}>
                            <line
                              x1={padL}
                              x2={w - padR}
                              y1={y}
                              y2={y}
                              stroke="currentColor"
                              className="text-surface-200 dark:text-surface-800"
                              strokeDasharray="3 3"
                            />
                            <text
                              x={padL - 6}
                              y={y + 3}
                              textAnchor="end"
                              className="fill-surface-400 text-[9px] font-mono"
                            >
                              {(maxKm * frac).toFixed(1)}
                            </text>
                          </g>
                        );
                      })}
                      {cardioDays.map((d, idx) => {
                        const barH = (d.distanceKm / maxKm) * plotH;
                        const x = padL + idx * slotW + (slotW - barW) / 2;
                        const y = padT + plotH - barH;
                        const isHovered = hoveredCardioIdx === idx;
                        return (
                          <g
                            key={d.dateKey}
                            onMouseEnter={() => setHoveredCardioIdx(idx)}
                            onMouseLeave={() => setHoveredCardioIdx(null)}
                            className="cursor-pointer"
                          >
                            <rect
                              x={x}
                              y={y}
                              width={barW}
                              height={Math.max(2, barH)}
                              rx={4}
                              className={
                                isHovered
                                  ? 'fill-brand-500 transition-all'
                                  : 'fill-brand-600/80 dark:fill-brand-500/80 transition-all'
                              }
                            />
                            {(cardioDays.length <= 10 || idx % Math.ceil(cardioDays.length / 7) === 0) && (
                              <text
                                x={x + barW / 2}
                                y={h - 6}
                                textAnchor="middle"
                                className="fill-surface-500 text-[9px]"
                              >
                                {d.dateLabel}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  );
                })()}
              </div>

              {/* Speed Over Days Line Chart */}
              <div className="rounded-2xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-surface-900 dark:text-surface-100">
                      Average Speed Over Days (km/h)
                    </h4>
                    <p className="text-[11px] text-surface-500 dark:text-surface-400">
                      Pace & speed progression across sessions
                    </p>
                  </div>
                  {hoveredCardioIdx !== null && cardioDays[hoveredCardioIdx] && (
                    <div className="text-right text-xs">
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {cardioDays[hoveredCardioIdx].avgSpeedKmh} km/h
                      </span>
                      <span className="text-surface-500 ml-1.5">
                        ({formatPace(cardioDays[hoveredCardioIdx].avgSpeedKmh)})
                      </span>
                    </div>
                  )}
                </div>

                {(() => {
                  const maxSpd = Math.max(1, ...cardioDays.map((d) => d.avgSpeedKmh));
                  const w = 520;
                  const h = 180;
                  const padL = 32;
                  const padR = 14;
                  const padT = 14;
                  const padB = 26;
                  const plotW = w - padL - padR;
                  const plotH = h - padT - padB;

                  const pts = cardioDays.map((d, idx) => {
                    const x =
                      cardioDays.length === 1
                        ? padL + plotW / 2
                        : padL + (idx / (cardioDays.length - 1)) * plotW;
                    const y = padT + plotH - (d.avgSpeedKmh / maxSpd) * plotH;
                    return { x, y, d, idx };
                  });

                  const polyPoints = pts.map((p) => `${p.x},${p.y}`).join(' ');

                  return (
                    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-48 overflow-visible">
                      {[0, 0.5, 1].map((frac) => {
                        const y = padT + plotH * (1 - frac);
                        return (
                          <g key={frac}>
                            <line
                              x1={padL}
                              x2={w - padR}
                              y1={y}
                              y2={y}
                              stroke="currentColor"
                              className="text-surface-200 dark:text-surface-800"
                              strokeDasharray="3 3"
                            />
                            <text
                              x={padL - 6}
                              y={y + 3}
                              textAnchor="end"
                              className="fill-surface-400 text-[9px] font-mono"
                            >
                              {(maxSpd * frac).toFixed(1)}
                            </text>
                          </g>
                        );
                      })}
                      {pts.length > 1 && (
                        <polyline
                          fill="none"
                          stroke="#10b981"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={polyPoints}
                        />
                      )}
                      {pts.map(({ x, y, d, idx }) => (
                        <g
                          key={d.dateKey}
                          onMouseEnter={() => setHoveredCardioIdx(idx)}
                          onMouseLeave={() => setHoveredCardioIdx(null)}
                          className="cursor-pointer"
                        >
                          <circle
                            cx={x}
                            cy={y}
                            r={hoveredCardioIdx === idx ? 5.5 : 3.5}
                            className="fill-emerald-500 stroke-white dark:stroke-surface-900"
                            strokeWidth="1.5"
                          />
                          {(cardioDays.length <= 10 || idx % Math.ceil(cardioDays.length / 7) === 0) && (
                            <text
                              x={x}
                              y={h - 6}
                              textAnchor="middle"
                              className="fill-surface-500 text-[9px]"
                            >
                              {d.dateLabel}
                            </text>
                          )}
                        </g>
                      ))}
                    </svg>
                  );
                })()}
              </div>
            </div>
          )}

          {cardioLogs.length > 0 && (
            <div className="rounded-2xl border border-surface-200 dark:border-surface-800 overflow-hidden">
              <div className="bg-surface-50 dark:bg-surface-950 px-4 py-2.5 border-b border-surface-200 dark:border-surface-800 text-xs font-bold text-surface-700 dark:text-surface-200">
                Recent Cardio Logs
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-surface-50/50 dark:bg-surface-950/50 text-surface-500 dark:text-surface-400 border-b border-surface-200 dark:border-surface-800">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Exercise</th>
                      <th className="px-4 py-2.5">Distance</th>
                      <th className="px-4 py-2.5">Speed</th>
                      <th className="px-4 py-2.5">Pace</th>
                      <th className="px-4 py-2.5">Time</th>
                      <th className="px-4 py-2.5">Incline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-200 dark:divide-surface-800">
                    {cardioLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-surface-50 dark:hover:bg-surface-800/40">
                        <td className="px-4 py-2 text-surface-600 dark:text-surface-300">{log.dateLabel}</td>
                        <td className="px-4 py-2 font-semibold text-surface-900 dark:text-surface-100">
                          {log.exerciseName}
                        </td>
                        <td className="px-4 py-2 font-mono">{log.distanceKm.toFixed(2)} km</td>
                        <td className="px-4 py-2 font-mono text-emerald-600 dark:text-emerald-400">
                          {log.speedKmh > 0 ? `${log.speedKmh.toFixed(1)} km/h` : '—'}
                        </td>
                        <td className="px-4 py-2 font-mono text-surface-500">{formatPace(log.speedKmh)}</td>
                        <td className="px-4 py-2 font-mono">
                          {log.durationMinutes > 0 ? `${Math.round(log.durationMinutes)} min` : '—'}
                        </td>
                        <td className="px-4 py-2 font-mono">
                          {log.inclinePct !== null ? `${log.inclinePct}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STRENGTH PROGRESSION DASHBOARD */}
      {mode === 'strength' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Best Weight
              </div>
              <div className="text-2xl font-bold text-surface-900 dark:text-surface-100 mt-1 font-mono">
                {strengthSummary.bestWeight} <span className="text-xs font-normal text-surface-500">kg</span>
              </div>
            </div>
            <div className="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Best Est. 1RM
              </div>
              <div className="text-2xl font-bold text-brand-600 dark:text-brand-400 mt-1 font-mono">
                {strengthSummary.best1Rm} <span className="text-xs font-normal text-surface-500">kg</span>
              </div>
            </div>
            <div className="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Total Volume
              </div>
              <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 font-mono">
                {strengthSummary.totalVolume.toLocaleString()}{' '}
                <span className="text-xs font-normal text-surface-500">kg</span>
              </div>
            </div>
            <div className="rounded-xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Sessions Logged
              </div>
              <div className="text-2xl font-bold text-surface-900 dark:text-surface-100 mt-1 font-mono">
                {strengthSummary.sessionsCount}
              </div>
              <div className="text-[11px] text-surface-500 dark:text-surface-400 mt-0.5">
                {strengthSummary.activeDays} active day{strengthSummary.activeDays === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          {strengthSummary.assistedSetsCount > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="text-amber-700 dark:text-amber-300 font-semibold">
                Assisted sets tracked separately ({strengthSummary.assistedSetsCount} set{strengthSummary.assistedSetsCount === 1 ? '' : 's'})
                <span className="font-normal text-surface-600 dark:text-surface-400 ml-1.5">
                  — excluded from Best Weight, Est. 1RM, and Working Volume
                </span>
              </div>
              {strengthSummary.bestAssistedSetLabel && (
                <div className="font-mono font-bold text-amber-700 dark:text-amber-300 shrink-0">
                  Lowest assistance: {strengthSummary.bestAssistedSetLabel}
                </div>
              )}
            </div>
          )}

          {strengthDays.length === 0 ? (
            <div className="text-center py-14 border-2 border-dashed border-surface-200 dark:border-surface-800 rounded-2xl">
              <p className="text-sm font-semibold text-surface-700 dark:text-surface-300">
                No completed sets found for {selectedStrengthEx || 'this exercise'} in this timeframe
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Max Weight Over Days */}
              <div className="rounded-2xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-surface-900 dark:text-surface-100">
                      Top Weight Over Days (kg)
                    </h4>
                    <p className="text-[11px] text-surface-500 dark:text-surface-400">
                      Heaviest working set per day (excludes warm-up &amp; assisted)
                    </p>
                  </div>
                  {hoveredStrengthIdx !== null && strengthDays[hoveredStrengthIdx] && (
                    <div className="text-right text-xs">
                      <span className="font-bold text-brand-600 dark:text-brand-400">
                        {strengthDays[hoveredStrengthIdx].bestSetLabel}
                      </span>
                      <span className="text-surface-500 ml-1.5">
                        ({strengthDays[hoveredStrengthIdx].dateLabel})
                      </span>
                    </div>
                  )}
                </div>

                {(() => {
                  const maxW = Math.max(1, ...strengthDays.map((d) => d.maxWeightKg));
                  const w = 520;
                  const h = 180;
                  const padL = 36;
                  const padR = 14;
                  const padT = 14;
                  const padB = 26;
                  const plotW = w - padL - padR;
                  const plotH = h - padT - padB;

                  const pts = strengthDays.map((d, idx) => {
                    const x =
                      strengthDays.length === 1
                        ? padL + plotW / 2
                        : padL + (idx / (strengthDays.length - 1)) * plotW;
                    const y = padT + plotH - (d.maxWeightKg / maxW) * plotH;
                    return { x, y, d, idx };
                  });

                  return (
                    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-48 overflow-visible">
                      {[0, 0.5, 1].map((frac) => {
                        const y = padT + plotH * (1 - frac);
                        return (
                          <g key={frac}>
                            <line
                              x1={padL}
                              x2={w - padR}
                              y1={y}
                              y2={y}
                              stroke="currentColor"
                              className="text-surface-200 dark:text-surface-800"
                              strokeDasharray="3 3"
                            />
                            <text
                              x={padL - 6}
                              y={y + 3}
                              textAnchor="end"
                              className="fill-surface-400 text-[9px] font-mono"
                            >
                              {Math.round(maxW * frac)}
                            </text>
                          </g>
                        );
                      })}
                      {pts.length > 1 && (
                        <polyline
                          fill="none"
                          stroke="#6366f1"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
                        />
                      )}
                      {pts.map(({ x, y, d, idx }) => (
                        <g
                          key={d.dateKey}
                          onMouseEnter={() => setHoveredStrengthIdx(idx)}
                          onMouseLeave={() => setHoveredStrengthIdx(null)}
                          className="cursor-pointer"
                        >
                          <circle
                            cx={x}
                            cy={y}
                            r={hoveredStrengthIdx === idx ? 5.5 : 3.5}
                            className="fill-brand-500 stroke-white dark:stroke-surface-900"
                            strokeWidth="1.5"
                          />
                          {(strengthDays.length <= 10 || idx % Math.ceil(strengthDays.length / 7) === 0) && (
                            <text
                              x={x}
                              y={h - 6}
                              textAnchor="middle"
                              className="fill-surface-500 text-[9px]"
                            >
                              {d.dateLabel}
                            </text>
                          )}
                        </g>
                      ))}
                    </svg>
                  );
                })()}
              </div>

              {/* Session Volume Over Days */}
              <div className="rounded-2xl border border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-surface-900 dark:text-surface-100">
                      Session Volume Over Days (kg)
                    </h4>
                    <p className="text-[11px] text-surface-500 dark:text-surface-400">
                      Working sets total volume (weight × reps)
                    </p>
                  </div>
                  {hoveredStrengthIdx !== null && strengthDays[hoveredStrengthIdx] && (
                    <div className="text-right text-xs">
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {strengthDays[hoveredStrengthIdx].volumeKg.toLocaleString()} kg
                      </span>
                      <span className="text-surface-500 ml-1.5">
                        ({strengthDays[hoveredStrengthIdx].dateLabel})
                      </span>
                    </div>
                  )}
                </div>

                {(() => {
                  const maxV = Math.max(1, ...strengthDays.map((d) => d.volumeKg));
                  const w = 520;
                  const h = 180;
                  const padL = 42;
                  const padR = 12;
                  const padT = 14;
                  const padB = 26;
                  const plotW = w - padL - padR;
                  const plotH = h - padT - padB;
                  const slotW = plotW / strengthDays.length;
                  const barW = Math.min(34, Math.max(8, slotW * 0.62));

                  return (
                    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-48 overflow-visible">
                      {[0, 0.5, 1].map((frac) => {
                        const y = padT + plotH * (1 - frac);
                        return (
                          <g key={frac}>
                            <line
                              x1={padL}
                              x2={w - padR}
                              y1={y}
                              y2={y}
                              stroke="currentColor"
                              className="text-surface-200 dark:text-surface-800"
                              strokeDasharray="3 3"
                            />
                            <text
                              x={padL - 6}
                              y={y + 3}
                              textAnchor="end"
                              className="fill-surface-400 text-[9px] font-mono"
                            >
                              {Math.round(maxV * frac)}
                            </text>
                          </g>
                        );
                      })}
                      {strengthDays.map((d, idx) => {
                        const barH = (d.volumeKg / maxV) * plotH;
                        const x = padL + idx * slotW + (slotW - barW) / 2;
                        const y = padT + plotH - barH;
                        const isHovered = hoveredStrengthIdx === idx;
                        return (
                          <g
                            key={d.dateKey}
                            onMouseEnter={() => setHoveredStrengthIdx(idx)}
                            onMouseLeave={() => setHoveredStrengthIdx(null)}
                            className="cursor-pointer"
                          >
                            <rect
                              x={x}
                              y={y}
                              width={barW}
                              height={Math.max(2, barH)}
                              rx={4}
                              className={
                                isHovered
                                  ? 'fill-emerald-500 transition-all'
                                  : 'fill-emerald-600/80 dark:fill-emerald-500/80 transition-all'
                              }
                            />
                            {(strengthDays.length <= 10 || idx % Math.ceil(strengthDays.length / 7) === 0) && (
                              <text
                                x={x + barW / 2}
                                y={h - 6}
                                textAnchor="middle"
                                className="fill-surface-500 text-[9px]"
                              >
                                {d.dateLabel}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
