import React, { useState, useEffect, useCallback } from 'react';
import { nutritionApi } from '../../api/nutrition.api';
import { MealPhotoEstimate } from './components/MealPhotoEstimate';
import { LogMealModal } from './components/LogMealModal';
import { NutritionGoalModal } from './components/NutritionGoalModal';
import { toast } from '../../stores/toastStore';

import { DietaryBadge, DietaryType } from './components/DietaryBadge';

interface MealItemDto {
  id: string;
  foodId: string;
  foodName: string;
  brand?: string;
  servingSizeG: number;
  servingLabel?: string;
  quantity: number;
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  dietaryType?: DietaryType | string;
}

interface MealDto {
  id: string;
  userId: string;
  mealType: string;
  mealDate: string;
  mealTime?: string;
  notes?: string;
  items: MealItemDto[];
  totals: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  };
}

interface GoalState {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

const DEFAULT_GOAL: GoalState = {
  caloriesKcal: 2200,
  proteinG: 160,
  carbsG: 220,
  fatG: 65,
};

const MEAL_TYPES = [
  { key: 'BREAKFAST', label: 'Breakfast', icon: '🍳' },
  { key: 'LUNCH', label: 'Lunch', icon: '🥗' },
  { key: 'DINNER', label: 'Dinner', icon: '🥩' },
  { key: 'SNACK', label: 'Snacks', icon: '🍎' },
];

const formatLocalDate = (d: Date): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getTodayString = (): string => formatLocalDate(new Date());

const NutritionPage: React.FC = () => {
  const [date, setDate] = useState<string>(getTodayString);
  const [meals, setMeals] = useState<MealDto[]>([]);
  const [goal, setGoal] = useState<GoalState>(DEFAULT_GOAL);
  const [loading, setLoading] = useState<boolean>(true);

  // Modals
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [isAIModalOpen, setIsAIModalOpen] = useState(false);
  const [targetMealType, setTargetMealType] = useState('BREAKFAST');
  const [dietaryFilter, setDietaryFilter] = useState<'ALL' | DietaryType>('ALL');

  const fetchNutritionData = useCallback(async () => {
    setLoading(true);
    try {
      const [mealsRes, goalRes] = await Promise.allSettled([
        nutritionApi.getMeals(date),
        nutritionApi.getCurrentGoal(),
      ]);

      if (mealsRes.status === 'fulfilled') {
        const fetched = mealsRes.value.data.content || mealsRes.value.data || [];
        setMeals(fetched);
      }

      if (goalRes.status === 'fulfilled' && goalRes.value.data) {
        const g = goalRes.value.data;
        setGoal({
          caloriesKcal: Number(g.caloriesKcal) || DEFAULT_GOAL.caloriesKcal,
          proteinG: Number(g.proteinG) || DEFAULT_GOAL.proteinG,
          carbsG: Number(g.carbsG) || DEFAULT_GOAL.carbsG,
          fatG: Number(g.fatG) || DEFAULT_GOAL.fatG,
        });
      }
    } catch (err) {
      console.error('Error loading nutrition data:', err);
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    fetchNutritionData();
  }, [fetchNutritionData]);

  // Totals calculated from all logged meal items
  const totalCalories = Math.round(meals.reduce((sum, m) => sum + (Number(m.totals?.calories) || 0), 0));
  const totalProtein = Math.round(meals.reduce((sum, m) => sum + (Number(m.totals?.protein) || 0), 0));
  const totalCarbs = Math.round(meals.reduce((sum, m) => sum + (Number(m.totals?.carbs) || 0), 0));
  const totalFat = Math.round(meals.reduce((sum, m) => sum + (Number(m.totals?.fat) || 0), 0));

  const remainingCalories = goal.caloriesKcal - totalCalories;

  // Date Navigation Helpers
  const shiftDate = (days: number) => {
    const parts = date.split('-').map(Number);
    const year = parts[0] || new Date().getFullYear();
    const month = (parts[1] || 1) - 1;
    const day = parts[2] || 1;
    const d = new Date(year, month, day);
    d.setDate(d.getDate() + days);
    setDate(formatLocalDate(d));
  };

  const isToday = date === getTodayString();

  const handleDeleteItem = async (mealId: string, itemId: string, foodName: string) => {
    try {
      await nutritionApi.deleteMealItem(mealId, itemId);
      toast.success(`Removed ${foodName}`, 'Item Deleted');
      fetchNutritionData();
    } catch (err) {
      console.error('Failed to delete item:', err);
      toast.error('Could not remove item. Please try again.', 'Error');
    }
  };

  const parsePortionGrams = (portionStr?: string): number => {
    if (!portionStr) return 100;
    const match = portionStr.match(/(\d+(?:\.\d+)?)\s*g\b/i);
    if (match?.[1]) {
      return Math.max(1, Math.round(parseFloat(match[1])));
    }
    return 100;
  };

  const handleAIAdd = async (estimatedData: any, selectedMealType?: string) => {
    if (!estimatedData?.items || estimatedData.items.length === 0) return;
    const mealTypeToUse = selectedMealType || targetMealType;
    try {
      const itemsToLog = [];
      for (const item of estimatedData.items) {
        const portionGrams = item.portion_grams || parsePortionGrams(item.portion_size);
        const foodRes = await nutritionApi.createCustomFood({
          name: item.name,
          servingSizeG: portionGrams,
          servingLabel: item.portion_size || `${portionGrams}g`,
          caloriesKcal: Math.max(0, Math.round(Number(item.calories || 0))),
          proteinG: Math.max(0, Number(item.protein_g || 0)),
          carbsG: Math.max(0, Number(item.carbs_g || 0)),
          fatG: Math.max(0, Number(item.fat_g || 0)),
          custom: true,
        });
        itemsToLog.push({
          foodId: foodRes.data.id,
          quantity: 1,
        });
      }

      await nutritionApi.createMeal({
        mealType: mealTypeToUse,
        mealDate: date,
        items: itemsToLog,
      });

      toast.success(`Saved AI meal estimate to ${mealTypeToUse.toLowerCase()}!`, 'Meal Saved');
      fetchNutritionData();
    } catch (err) {
      console.error('Failed to save AI estimate meal:', err);
      toast.error('Could not save AI estimate to your meal log.', 'Error');
    }
  };

  return (
    <div className="max-w-7xl mx-auto p-6 space-y-8 relative animate-fade-in">
      {/* Top Header & Navigation */}
      <div className="flex flex-col md:flex-row md:justify-between md:items-center gap-4 bg-white dark:bg-surface-900 p-5 rounded-2xl border border-surface-200 dark:border-surface-800">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-surface-900 dark:text-surface-100 tracking-tight">Daily Nutrition</h1>
          <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
            Track macros, log meals, and review daily progress against your nutrition targets
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Date Navigator */}
          <div className="flex items-center bg-surface-50 dark:bg-surface-950 rounded-xl border border-surface-700 p-1">
            <button
              onClick={() => shiftDate(-1)}
              title="Previous Day"
              className="px-2.5 py-1.5 text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 hover:bg-surface-100 dark:hover:bg-surface-800 rounded-lg text-xs transition-colors cursor-pointer"
            >
              ◀
            </button>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="px-3 py-1 bg-transparent text-surface-900 dark:text-surface-100 text-xs font-semibold focus:outline-none cursor-pointer"
            />
            <button
              onClick={() => shiftDate(1)}
              title="Next Day"
              className="px-2.5 py-1.5 text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 hover:bg-surface-100 dark:hover:bg-surface-800 rounded-lg text-xs transition-colors cursor-pointer"
            >
              ▶
            </button>
          </div>

          {!isToday && (
            <button
              onClick={() => setDate(getTodayString())}
              className="px-3 py-2 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-brand-400 text-xs font-semibold rounded-xl transition-all cursor-pointer"
            >
              Today
            </button>
          )}

          {/* Action Buttons */}
          <button
            onClick={() => {
              setTargetMealType('BREAKFAST');
              setIsAIModalOpen(true);
            }}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-indigo-600/20 transition-all cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
            </svg>
            AI Estimate
          </button>

          <button
            onClick={() => {
              setTargetMealType('BREAKFAST');
              setIsLogModalOpen(true);
            }}
            className="px-4 py-2 bg-brand-600 hover:bg-brand-500 text-white rounded-xl text-xs font-semibold shadow-lg shadow-brand-600/20 transition-all cursor-pointer"
          >
            + Log Meal
          </button>
        </div>
      </div>

      {/* Macro Summary Cards with Progress Bars */}
      <div className="space-y-3">
        <div className="flex justify-between items-center px-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-surface-600 dark:text-surface-300 uppercase tracking-wider">Daily Targets</h2>
            <span className="text-xs text-surface-400 dark:text-surface-500">
              {remainingCalories >= 0 ? `${remainingCalories} kcal remaining` : `${Math.abs(remainingCalories)} kcal over target`}
            </span>
          </div>
          <button
            onClick={() => setIsGoalModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-yellow-500/15 border border-yellow-500/40 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/25 text-xs font-semibold transition-colors cursor-pointer"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10"
              />
            </svg>
            <span>Edit Targets</span>
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {/* Calories */}
          <div className="bg-white dark:bg-surface-900 p-4 rounded-2xl border border-surface-200 dark:border-surface-800 space-y-2 hover:border-surface-300 dark:hover:border-surface-700 transition-all">
            <div className="flex justify-between items-center">
              <span className="text-xs font-medium text-surface-500 dark:text-surface-400">Calories</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-500/15 text-brand-400 font-bold">
                {goal.caloriesKcal > 0 ? Math.round((totalCalories / goal.caloriesKcal) * 100) : 0}%
              </span>
            </div>
            <p className="text-2xl font-extrabold text-surface-900 dark:text-surface-100">
              {totalCalories} <span className="text-xs font-normal text-surface-500 dark:text-surface-400">/ {goal.caloriesKcal} kcal</span>
            </p>
            <div className="w-full bg-surface-50 dark:bg-surface-950 h-2.5 rounded-full overflow-hidden border border-surface-200 dark:border-surface-800">
              <div
                className="bg-brand-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${goal.caloriesKcal > 0 ? Math.min(100, (totalCalories / goal.caloriesKcal) * 100) : 0}%` }}
              />
            </div>
          </div>

          {/* Protein */}
          <div className="bg-white dark:bg-surface-900 p-4 rounded-2xl border border-surface-200 dark:border-surface-800 space-y-2 hover:border-surface-300 dark:hover:border-surface-700 transition-all">
            <div className="flex justify-between items-center">
              <span className="text-xs font-medium text-blue-500 dark:text-blue-400">Protein</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-500 dark:text-blue-400 font-bold">
                {goal.proteinG > 0 ? Math.round((totalProtein / goal.proteinG) * 100) : 0}%
              </span>
            </div>
            <p className="text-2xl font-extrabold text-surface-900 dark:text-surface-100">
              {totalProtein}g <span className="text-xs font-normal text-surface-500 dark:text-surface-400">/ {goal.proteinG}g</span>
            </p>
            <div className="w-full bg-surface-50 dark:bg-surface-950 h-2.5 rounded-full overflow-hidden border border-surface-200 dark:border-surface-800">
              <div
                className="bg-blue-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${goal.proteinG > 0 ? Math.min(100, (totalProtein / goal.proteinG) * 100) : 0}%` }}
              />
            </div>
          </div>

          {/* Carbs */}
          <div className="bg-white dark:bg-surface-900 p-4 rounded-2xl border border-surface-200 dark:border-surface-800 space-y-2 hover:border-surface-300 dark:hover:border-surface-700 transition-all">
            <div className="flex justify-between items-center">
              <span className="text-xs font-medium text-emerald-500 dark:text-emerald-400">Carbs</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 font-bold">
                {goal.carbsG > 0 ? Math.round((totalCarbs / goal.carbsG) * 100) : 0}%
              </span>
            </div>
            <p className="text-2xl font-extrabold text-surface-900 dark:text-surface-100">
              {totalCarbs}g <span className="text-xs font-normal text-surface-500 dark:text-surface-400">/ {goal.carbsG}g</span>
            </p>
            <div className="w-full bg-surface-50 dark:bg-surface-950 h-2.5 rounded-full overflow-hidden border border-surface-200 dark:border-surface-800">
              <div
                className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${goal.carbsG > 0 ? Math.min(100, (totalCarbs / goal.carbsG) * 100) : 0}%` }}
              />
            </div>
          </div>

          {/* Fat */}
          <div className="bg-white dark:bg-surface-900 p-4 rounded-2xl border border-surface-200 dark:border-surface-800 space-y-2 hover:border-surface-300 dark:hover:border-surface-700 transition-all">
            <div className="flex justify-between items-center">
              <span className="text-xs font-medium text-amber-500 dark:text-amber-400">Fat</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 dark:text-amber-400 font-bold">
                {goal.fatG > 0 ? Math.round((totalFat / goal.fatG) * 100) : 0}%
              </span>
            </div>
            <p className="text-2xl font-extrabold text-surface-900 dark:text-surface-100">
              {totalFat}g <span className="text-xs font-normal text-surface-500 dark:text-surface-400">/ {goal.fatG}g</span>
            </p>
            <div className="w-full bg-surface-50 dark:bg-surface-950 h-2.5 rounded-full overflow-hidden border border-surface-200 dark:border-surface-800">
              <div
                className="bg-amber-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${goal.fatG > 0 ? Math.min(100, (totalFat / goal.fatG) * 100) : 0}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Meals Breakdown List */}
      <div className="bg-white dark:bg-surface-900 p-6 rounded-2xl border border-surface-200 dark:border-surface-800 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-surface-200 dark:border-surface-800 pb-4 gap-3">
          <div>
            <h2 className="text-lg font-bold text-surface-900 dark:text-surface-100">Meals Breakdown</h2>
            <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">Categorized food items consumed today</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Dietary Filter Buttons */}
            <div className="flex items-center gap-1 bg-surface-50 dark:bg-surface-950 p-1 rounded-xl border border-surface-200 dark:border-surface-800">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'VEG', label: 'Veg', badge: 'VEG' },
                  { id: 'EGG', label: 'Egg', badge: 'EGG' },
                  { id: 'NON_VEG', label: 'Non-Veg', badge: 'NON_VEG' },
                ] as const
              ).map((f) => {
                const isActive = dietaryFilter === f.id;
                return (
                  <button
                    key={f.id}
                    onClick={() => setDietaryFilter(f.id as any)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                      isActive
                        ? 'bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100 shadow-xs'
                        : 'text-surface-500 dark:text-surface-400 hover:text-gray-200'
                    }`}
                  >
                    {'badge' in f && <DietaryBadge type={f.badge} size="sm" />}
                    <span>{f.label}</span>
                  </button>
                );
              })}
            </div>

            <span className="text-xs font-bold text-brand-400 bg-brand-500/10 px-3 py-1.5 rounded-full border border-brand-500/20">
              {totalCalories} kcal Total
            </span>
          </div>
        </div>

        {loading ? (
          <div className="py-16 text-center space-y-3">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-500 mx-auto" />
            <p className="text-xs text-surface-500 dark:text-surface-400">Loading meals for {date}...</p>
          </div>
        ) : (
          MEAL_TYPES.map(({ key, label, icon }) => {
            const matchingMeals = meals.filter(
              (m) => m.mealType === key || m.mealType === label.toUpperCase() || (key === 'SNACK' && m.mealType === 'SNACKS')
            );
            const allItems = matchingMeals.flatMap((m) =>
              m.items.map((it) => ({ ...it, mealId: m.id }))
            );

            const displayedItems = allItems.filter((item) => {
              if (dietaryFilter === 'ALL') return true;
              const itType = (item.dietaryType || 'VEG').toUpperCase();
              return itType === dietaryFilter;
            });

            const sectionCalories = Math.round(
              matchingMeals.reduce((sum, m) => sum + (Number(m.totals?.calories) || 0), 0)
            );
            const sectionProtein = Math.round(
              matchingMeals.reduce((sum, m) => sum + (Number(m.totals?.protein) || 0), 0)
            );
            const sectionCarbs = Math.round(
              matchingMeals.reduce((sum, m) => sum + (Number(m.totals?.carbs) || 0), 0)
            );
            const sectionFat = Math.round(
              matchingMeals.reduce((sum, m) => sum + (Number(m.totals?.fat) || 0), 0)
            );

            return (
              <div key={key} className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 border-b border-surface-200 dark:border-surface-800 gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-lg">{icon}</span>
                    <h3 className="text-sm font-bold text-gray-200">{label}</h3>
                    {sectionCalories > 0 && (
                      <span className="text-xs font-semibold text-surface-500 dark:text-surface-400 ml-2">
                        {sectionCalories} kcal • {sectionProtein}g P • {sectionCarbs}g C • {sectionFat}g F
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => {
                        setTargetMealType(key);
                        setIsAIModalOpen(true);
                      }}
                      className="text-indigo-400 hover:text-indigo-300 text-xs font-medium flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <span>✨</span> AI Estimate
                    </button>
                    <button
                      onClick={() => {
                        setTargetMealType(key);
                        setIsLogModalOpen(true);
                      }}
                      className="text-brand-400 hover:text-brand-300 text-xs font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <span>+</span> Add Food
                    </button>
                  </div>
                </div>

                {allItems.length === 0 ? (
                  <p className="text-xs text-surface-400 dark:text-surface-500 py-3 pl-2 italic">
                    No entries logged for {label.toLowerCase()} yet.
                  </p>
                ) : displayedItems.length === 0 ? (
                  <p className="text-xs text-surface-400 dark:text-surface-500 py-3 pl-2 italic">
                    No {dietaryFilter === 'NON_VEG' ? 'Non-Veg' : dietaryFilter === 'EGG' ? 'Egg-Veg' : 'Veg'} entries logged in {label.toLowerCase()}.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {displayedItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex justify-between items-center bg-surface-50 dark:bg-surface-950 p-3.5 rounded-xl border border-surface-200 dark:border-surface-800 hover:border-surface-700 transition-all group"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <DietaryBadge type={item.dietaryType} size="sm" />
                            <p className="text-xs font-semibold text-surface-900 dark:text-surface-100">
                              {item.foodName}
                              {item.brand && (
                                <span className="text-[10px] text-surface-400 dark:text-surface-500 ml-1.5 font-normal">
                                  ({item.brand})
                                </span>
                              )}
                            </p>
                          </div>
                          <p className="text-[11px] text-surface-500 dark:text-surface-400 pl-5">
                            <span className="text-surface-600 dark:text-surface-300 font-medium">
                              {item.quantity} serving{item.quantity > 1 ? 's' : ''}
                            </span>{' '}
                            ({Math.round(item.servingSizeG * item.quantity)}g) •{' '}
                            <span className="text-blue-400">{Math.round(item.proteinG)}g P</span> •{' '}
                            <span className="text-emerald-400">{Math.round(item.carbsG)}g C</span> •{' '}
                            <span className="text-amber-400">{Math.round(item.fatG)}g F</span>
                          </p>
                        </div>

                        <div className="flex items-center gap-4">
                          <span className="text-xs font-bold text-surface-900 dark:text-surface-100">
                            {Math.round(item.caloriesKcal)} kcal
                          </span>
                          <button
                            onClick={() => handleDeleteItem(item.mealId, item.id, item.foodName)}
                            title="Delete Item"
                            aria-label="Delete Item"
                            className="inline-flex items-center justify-center p-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 transition-all cursor-pointer"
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
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Log Meal Modal */}
      <LogMealModal
        isOpen={isLogModalOpen}
        onClose={() => setIsLogModalOpen(false)}
        defaultMealType={targetMealType}
        date={date}
        onMealLogged={fetchNutritionData}
      />

      {/* Nutrition Goal Modal */}
      <NutritionGoalModal
        isOpen={isGoalModalOpen}
        onClose={() => setIsGoalModalOpen(false)}
        currentGoal={goal}
        onGoalUpdated={fetchNutritionData}
      />

      {/* AI Photo Meal Estimation Modal */}
      <MealPhotoEstimate
        isOpen={isAIModalOpen}
        onClose={() => setIsAIModalOpen(false)}
        onAddToLog={handleAIAdd}
        defaultMealType={targetMealType}
      />
    </div>
  );
};

export default NutritionPage;
