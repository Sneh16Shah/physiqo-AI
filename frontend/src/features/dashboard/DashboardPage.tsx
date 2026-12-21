import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AIInsights } from './components/AIInsights';
import { bodyCompApi } from '../../api/bodycomp.api';
import { nutritionApi } from '../../api/nutrition.api';
import { DEFAULT_NUTRITION_GOAL, formatLocalDate } from '../nutrition/constants';
import { workoutApi } from '../../api/workout.api';

interface Measurement {
  id?: string;
  metricName: string;
  metricValue: number;
  metricUnit: string;
}

interface BodyCompReport {
  id: string;
  reportDate: string;
  reportType?: string;
  source?: string;
  measurements?: Measurement[];
}

interface DailySummary {
  totalCalories?: number;
  totalProtein?: number;
  totalCarbs?: number;
  totalFat?: number;
}

interface NutritionGoal {
  caloriesKcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
}

interface MealItem {
  id?: string;
  foodName?: string;
  servingSizeG?: number;
  servingLabel?: string;
  caloriesKcal?: number;
}

interface Meal {
  id: string;
  mealType: string;
  mealDate?: string;
  mealTime?: string;
  totals?: {
    calories?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
  };
  items?: MealItem[];
}

interface WorkoutSession {
  id: string;
  sessionName?: string;
  startedAt?: string;
  completedAt?: string;
  durationMinutes?: number;
  notes?: string;
  sets?: any[];
}

const IconWeight = () => (
  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v3m0 12v3M5.636 5.636l2.122 2.122m8.484 8.484 2.122 2.122M3 12h3m12 0h3M5.636 18.364l2.122-2.122m8.484-8.484 2.122-2.122M8 12a4 4 0 118 0 4 4 0 01-8 0z" />
  </svg>
);

const IconChart = () => (
  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
  </svg>
);

const IconMuscle = () => (
  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M15.362 5.214A8.252 8.252 0 0112 21 8.25 8.25 0 016.038 7.048 8.287 8.287 0 009 9.65a8.27 8.27 0 013.862-4.436zM12 12v9" />
  </svg>
);

const IconFlame = () => (
  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M15.362 5.214A8.252 8.252 0 0112 21 8.25 8.25 0 016.038 7.048 8.287 8.287 0 009 9.65a8.27 8.27 0 013.862-4.436 8.287 8.287 0 012.5 0z" />
  </svg>
);

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState<boolean>(true);
  const [latestReport, setLatestReport] = useState<BodyCompReport | null>(null);
  const [dailySummary, setDailySummary] = useState<DailySummary | null>(null);
  const [nutritionGoal, setNutritionGoal] = useState<NutritionGoal | null>(null);
  const [todayMeals, setTodayMeals] = useState<Meal[]>([]);
  const [recentWorkouts, setRecentWorkouts] = useState<WorkoutSession[]>([]);

  const fetchDashboardData = async () => {
    setLoading(true);
    try {
      try {
        const bodyCompRes = await bodyCompApi.getReports({ page: 0, size: 5, sort: 'reportDate,desc' });
        const data = bodyCompRes.data;
        const reportsList: BodyCompReport[] = Array.isArray(data?.content)
          ? data.content
          : Array.isArray(data)
          ? data
          : [];
        if (reportsList.length > 0 && reportsList[0]) {
          setLatestReport(reportsList[0]);
        } else {
          setLatestReport(null);
        }
      } catch (err) {
        console.error('Failed to fetch body composition reports:', err);
      }

      const todayStr = formatLocalDate();
      try {
        const [summaryRes, goalRes, mealsRes] = await Promise.allSettled([
          nutritionApi.getDailySummary(todayStr),
          nutritionApi.getCurrentGoal(),
          nutritionApi.getMeals(todayStr),
        ]);

        if (summaryRes.status === 'fulfilled' && summaryRes.value?.data) {
          setDailySummary(summaryRes.value.data);
        }
        if (goalRes.status === 'fulfilled' && goalRes.value?.data) {
          setNutritionGoal(goalRes.value.data);
        }
        if (mealsRes.status === 'fulfilled' && mealsRes.value?.data) {
          const mealsData = mealsRes.value.data;
          const mealsList: Meal[] = Array.isArray(mealsData?.content)
            ? mealsData.content
            : Array.isArray(mealsData)
            ? mealsData
            : [];
          setTodayMeals(mealsList);
        }
      } catch (err) {
        console.error('Failed to fetch nutrition data:', err);
      }

      try {
        const workoutsRes = await workoutApi.getWorkoutSessions({ sort: 'startedAt,desc' });
        const workoutsData = workoutsRes?.data;
        const workoutsList: WorkoutSession[] = Array.isArray(workoutsData?.content)
          ? workoutsData.content
          : Array.isArray(workoutsData)
          ? workoutsData
          : [];
        setRecentWorkouts(workoutsList.slice(0, 3));
      } catch (err) {
        console.error('Failed to fetch workout sessions:', err);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const getMetric = (report: BodyCompReport | null, targetKeys: string[]) => {
    if (!report || !report.measurements || !Array.isArray(report.measurements)) {
      return null;
    }
    const match = report.measurements.find((m) =>
      targetKeys.some((k) => m.metricName?.toLowerCase().includes(k.toLowerCase()))
    );
    if (match && match.metricValue != null) {
      return {
        value: match.metricValue,
        unit: match.metricUnit || '',
      };
    }
    return null;
  };

  const weightObj = getMetric(latestReport, ['weight', 'body_weight']);
  const bodyFatObj = getMetric(latestReport, ['body_fat_pct', 'body_fat_percentage', 'fat_pct', 'body_fat']);
  const muscleObj = getMetric(latestReport, ['skeletal_muscle_mass', 'muscle_mass', 'fat_free_mass']);

  const caloriesConsumed = Math.round(dailySummary?.totalCalories || 0);
  const caloriesGoal = Number(nutritionGoal?.caloriesKcal) || DEFAULT_NUTRITION_GOAL.caloriesKcal;
  const caloriePct = caloriesGoal > 0 ? Math.min(Math.round((caloriesConsumed / caloriesGoal) * 100), 100) : 0;
  const hasSufficientInsightData = Boolean(latestReport) || recentWorkouts.length > 0 || todayMeals.length > 0;

  const formattedTodayDate = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="muted mt-1 text-sm">{formattedTodayDate} · Fitness &amp; health summary</p>
        </div>
        <button
          type="button"
          onClick={fetchDashboardData}
          disabled={loading}
          className="btn-secondary px-3.5 py-2 text-xs"
        >
          <span className={loading ? 'animate-spin' : ''}>↻</span> Refresh
        </button>
      </div>

      {/* Action-First Quick Actions */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => navigate('/workouts')}
          className="panel flex items-center gap-3 p-4 text-left transition-all hover:border-brand-500/60 hover:bg-brand-500/5 cursor-pointer"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-lg text-white shadow-sm">
            ⏱
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-surface-900 dark:text-surface-100">Start Workout</p>
            <p className="muted truncate text-[11px]">Track sets &amp; volume</p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => navigate('/nutrition')}
          className="panel flex items-center gap-3 p-4 text-left transition-all hover:border-amber-500/60 hover:bg-amber-500/5 cursor-pointer"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-lg text-amber-600 dark:text-amber-400">
            <IconFlame />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-surface-900 dark:text-surface-100">Log Meal</p>
            <p className="muted truncate text-[11px]">Calories &amp; macros</p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => navigate('/body-composition')}
          className="panel flex items-center gap-3 p-4 text-left transition-all hover:border-emerald-500/60 hover:bg-emerald-500/5 cursor-pointer"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-lg text-emerald-600 dark:text-emerald-400">
            <IconWeight />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-surface-900 dark:text-surface-100">Add Measurement</p>
            <p className="muted truncate text-[11px]">Weight &amp; body stats</p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => navigate('/body-composition/upload')}
          className="panel flex items-center gap-3 p-4 text-left transition-all hover:border-sky-500/60 hover:bg-sky-500/5 cursor-pointer"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-lg text-sky-600 dark:text-sky-400">
            <IconChart />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-surface-900 dark:text-surface-100">Upload Scan</p>
            <p className="muted truncate text-[11px]">InBody / DEXA OCR</p>
          </div>
        </button>
      </div>

      {/* Today's Progress (compact 2-col on mobile, 4-col on desktop) */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
          Today&apos;s Progress
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 md:gap-4">
        <div className="panel group relative overflow-hidden p-4 sm:p-5 transition-colors hover:border-surface-300 dark:hover:border-surface-700">
          <div className="flex items-start justify-between">
            <span className="muted text-[11px] font-semibold uppercase tracking-wider">Latest weight</span>
            <span className="hidden sm:inline-flex rounded-lg bg-brand-500/10 p-2 text-brand-600 dark:text-brand-400">
              <IconWeight />
            </span>
          </div>
          {loading ? (
            <div className="mt-2 h-7 w-2/3 animate-pulse rounded bg-surface-100 dark:bg-surface-800" />
          ) : weightObj ? (
            <div>
              <p className="mt-1.5 font-mono text-2xl sm:text-3xl font-bold text-surface-900 dark:text-surface-100">
                {weightObj.value}{' '}
                <span className="text-sm sm:text-base font-normal text-surface-500">{weightObj.unit || 'kg'}</span>
              </p>
              {latestReport?.reportDate && (
                <p className="muted mt-1 text-[11px] font-medium">Logged {latestReport.reportDate}</p>
              )}
            </div>
          ) : (
            <div>
              <p className="mt-1.5 text-2xl font-bold text-surface-400">-- kg</p>
              <p className="mt-1 text-[11px] text-surface-400">No data yet</p>
            </div>
          )}
          <Link to="/body-composition" className="absolute inset-0 z-10" aria-label="View Body Composition" />
        </div>

        <div className="panel group relative overflow-hidden p-4 sm:p-5 transition-colors hover:border-surface-300 dark:hover:border-surface-700">
          <div className="flex items-start justify-between">
            <span className="muted text-[11px] font-semibold uppercase tracking-wider">Body fat %</span>
            <span className="hidden sm:inline-flex rounded-lg bg-sky-500/10 p-2 text-sky-600 dark:text-sky-400">
              <IconChart />
            </span>
          </div>
          {loading ? (
            <div className="mt-2 h-7 w-2/3 animate-pulse rounded bg-surface-100 dark:bg-surface-800" />
          ) : bodyFatObj ? (
            <div>
              <p className="mt-1.5 font-mono text-2xl sm:text-3xl font-bold text-surface-900 dark:text-surface-100">
                {bodyFatObj.value} <span className="text-sm sm:text-base font-normal text-surface-500">%</span>
              </p>
              {latestReport?.reportType && (
                <p className="mt-1 text-[11px] font-medium text-sky-600 dark:text-sky-400">{latestReport.reportType} report</p>
              )}
            </div>
          ) : (
            <div>
              <p className="mt-1.5 text-2xl font-bold text-surface-400">-- %</p>
              <p className="mt-1 text-[11px] text-surface-400">No data yet</p>
            </div>
          )}
          <Link to="/body-composition" className="absolute inset-0 z-10" aria-label="View Body Composition" />
        </div>

        <div className="panel group relative overflow-hidden p-4 sm:p-5 transition-colors hover:border-surface-300 dark:hover:border-surface-700">
          <div className="flex items-start justify-between">
            <span className="muted text-[11px] font-semibold uppercase tracking-wider">Muscle mass</span>
            <span className="hidden sm:inline-flex rounded-lg bg-emerald-500/10 p-2 text-emerald-600 dark:text-emerald-400">
              <IconMuscle />
            </span>
          </div>
          {loading ? (
            <div className="mt-2 h-7 w-2/3 animate-pulse rounded bg-surface-100 dark:bg-surface-800" />
          ) : muscleObj ? (
            <div>
              <p className="mt-1.5 font-mono text-2xl sm:text-3xl font-bold text-surface-900 dark:text-surface-100">
                {muscleObj.value}{' '}
                <span className="text-sm sm:text-base font-normal text-surface-500">{muscleObj.unit || 'kg'}</span>
              </p>
              <p className="mt-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">Skeletal muscle</p>
            </div>
          ) : (
            <div>
              <p className="mt-1.5 text-2xl font-bold text-surface-400">-- kg</p>
              <p className="mt-1 text-[11px] text-surface-400">No data yet</p>
            </div>
          )}
          <Link to="/body-composition" className="absolute inset-0 z-10" aria-label="View Body Composition" />
        </div>

        <div className="panel group relative overflow-hidden p-4 sm:p-5 transition-colors hover:border-surface-300 dark:hover:border-surface-700">
          <div className="flex items-start justify-between">
            <span className="muted text-[11px] font-semibold uppercase tracking-wider">Today&apos;s calories</span>
            <span className="hidden sm:inline-flex rounded-lg bg-amber-500/10 p-2 text-amber-600 dark:text-amber-400">
              <IconFlame />
            </span>
          </div>
          {loading ? (
            <div className="mt-2 h-7 w-2/3 animate-pulse rounded bg-surface-100 dark:bg-surface-800" />
          ) : (
            <div>
              <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold text-surface-900 dark:text-surface-100">
                {caloriesConsumed}{' '}
                <span className="text-xs sm:text-sm font-normal text-surface-500">/ {caloriesGoal} kcal</span>
              </p>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full border border-surface-200 bg-surface-100 dark:border-surface-800 dark:bg-surface-950">
                <div
                  className="h-full rounded-full bg-brand-500 transition-all duration-500"
                  style={{ width: `${caloriePct}%` }}
                />
              </div>
            </div>
          )}
          <Link to="/nutrition" className="absolute inset-0 z-10" aria-label="View Nutrition" />
        </div>
        </div>
      </div>

      {/* Show AI Insights once the user has enough logged data */}
      {!loading && hasSufficientInsightData && <AIInsights />}

      {latestReport && (() => {
        const isManualReport = (latestReport.source || '').toUpperCase() === 'MANUAL';
        const formattedReportDate = (() => {
          const parsed = new Date(`${latestReport.reportDate}T00:00:00`);
          return Number.isNaN(parsed.getTime())
            ? latestReport.reportDate
            : parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        })();
        return (
        <div className="panel flex flex-col items-start justify-between gap-6 p-6 md:flex-row md:items-center">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="rounded bg-brand-500/15 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-brand-700 dark:text-brand-400">
                {isManualReport ? 'Latest record' : 'Latest scan'}
              </span>
              <span className="muted text-xs">({formattedReportDate})</span>
            </div>
            <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">
              {isManualReport
                ? `${latestReport.reportType || 'Body composition'} report`
                : `${latestReport.reportType || 'Body scan'} report (${latestReport.source || 'OCR'})`}
            </h3>
            <p className="muted text-xs">
              {isManualReport
                ? `Manually recorded on ${formattedReportDate}.`
                : `Extracted from your latest ${latestReport.reportType || 'body composition'} report upload.`}
            </p>
          </div>

          <div className="flex w-full flex-wrap items-center gap-3 md:w-auto">
            {weightObj && (
              <div className="flex-1 rounded-lg border border-surface-200 bg-surface-50 px-4 py-2.5 text-center dark:border-surface-800 dark:bg-surface-950 md:flex-initial">
                <span className="muted block text-[10px] uppercase tracking-wider">Weight</span>
                <span className="font-mono text-sm font-bold text-surface-900 dark:text-surface-100">
                  {weightObj.value} {weightObj.unit}
                </span>
              </div>
            )}
            {bodyFatObj && (
              <div className="flex-1 rounded-lg border border-surface-200 bg-surface-50 px-4 py-2.5 text-center dark:border-surface-800 dark:bg-surface-950 md:flex-initial">
                <span className="muted block text-[10px] uppercase tracking-wider">Body fat</span>
                <span className="font-mono text-sm font-bold text-surface-900 dark:text-surface-100">
                  {bodyFatObj.value}%
                </span>
              </div>
            )}
            {muscleObj && (
              <div className="flex-1 rounded-lg border border-surface-200 bg-surface-50 px-4 py-2.5 text-center dark:border-surface-800 dark:bg-surface-950 md:flex-initial">
                <span className="muted block text-[10px] uppercase tracking-wider">Muscle</span>
                <span className="font-mono text-sm font-bold text-surface-900 dark:text-surface-100">
                  {muscleObj.value} {muscleObj.unit}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => navigate('/body-composition')}
              className="btn-secondary flex-1 px-4 py-2.5 text-xs md:flex-initial"
            >
              View full report →
            </button>
          </div>
        </div>
        );
      })()}

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="panel flex flex-col justify-between p-6">
          <div>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">Recent workouts</h2>
              <Link to="/workouts" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-400">
                View all →
              </Link>
            </div>

            {loading ? (
              <div className="space-y-3 py-2">
                <div className="h-12 animate-pulse rounded-lg bg-surface-100 dark:bg-surface-800" />
                <div className="h-12 animate-pulse rounded-lg bg-surface-100 dark:bg-surface-800" />
              </div>
            ) : recentWorkouts.length > 0 ? (
              <div className="space-y-3">
                {recentWorkouts.map((workout) => (
                  <div
                    key={workout.id}
                    className="flex items-center justify-between rounded-lg border border-surface-100 bg-surface-50 p-3.5 dark:border-surface-800 dark:bg-surface-950"
                  >
                    <div>
                      <h4 className="text-sm font-semibold text-surface-900 dark:text-surface-100">
                        {workout.sessionName || 'Workout session'}
                      </h4>
                      <p className="muted mt-0.5 text-xs">
                        {workout.startedAt ? new Date(workout.startedAt).toLocaleDateString() : 'Recent'}
                        {workout.durationMinutes
                          ? ` · ${workout.durationMinutes} ${workout.durationMinutes === 1 ? 'minute' : 'minutes'}`
                          : ''}
                      </p>
                    </div>
                    <span className="rounded-lg bg-brand-500/10 px-2.5 py-1 text-xs font-medium text-brand-700 dark:text-brand-400">
                      {workout.sets?.length || 0} {(workout.sets?.length || 0) === 1 ? 'set' : 'sets'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="my-2 rounded-xl border border-dashed border-surface-200 py-8 text-center text-sm text-surface-500 dark:border-surface-800">
                <p>No recent workouts found.</p>
                <p className="mt-1 text-xs text-surface-400">Track sessions to see progress here.</p>
              </div>
            )}
          </div>

          <div className="mt-4 flex justify-end border-t border-surface-100 pt-3 dark:border-surface-800/60">
            <Link to="/workouts" className="btn-secondary px-3.5 py-1.5 text-xs">
              Log workout
            </Link>
          </div>
        </div>

        <div className="panel flex flex-col justify-between p-6">
          <div>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">Today&apos;s nutrition</h2>
              <Link to="/nutrition" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-400">
                Log meal →
              </Link>
            </div>

            {loading ? (
              <div className="space-y-3 py-2">
                <div className="h-12 animate-pulse rounded-lg bg-surface-100 dark:bg-surface-800" />
                <div className="h-12 animate-pulse rounded-lg bg-surface-100 dark:bg-surface-800" />
              </div>
            ) : todayMeals.length > 0 ? (
              <div className="space-y-3">
                {todayMeals.map((meal) => (
                  <div
                    key={meal.id}
                    className="flex items-center justify-between rounded-lg border border-surface-100 bg-surface-50 p-3.5 dark:border-surface-800 dark:bg-surface-950"
                  >
                    <div>
                      <h4 className="text-sm font-semibold capitalize text-surface-900 dark:text-surface-100">
                        {meal.mealType?.toLowerCase() || 'Meal'}
                      </h4>
                      <p className="muted mt-0.5 text-xs">
                        {meal.items?.length || 0} {(meal.items?.length || 0) === 1 ? 'item' : 'items'} logged
                      </p>
                    </div>
                    <span className="rounded-lg bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">
                      {Math.round(meal.totals?.calories || 0)} kcal
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="my-2 rounded-xl border border-dashed border-surface-200 py-8 text-center text-sm text-surface-500 dark:border-surface-800">
                <p>No meals logged today.</p>
                <p className="mt-1 text-xs text-surface-400">Keep track of calories and macros.</p>
              </div>
            )}
          </div>

          <div className="mt-4 flex justify-end border-t border-surface-100 pt-3 dark:border-surface-800/60">
            <Link to="/nutrition" className="btn-secondary px-3.5 py-1.5 text-xs">
              Log meal
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DashboardPage;
