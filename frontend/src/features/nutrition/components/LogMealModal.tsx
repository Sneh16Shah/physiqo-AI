import React, { useState, useEffect } from 'react';
import { nutritionApi } from '../../../api/nutrition.api';
import { toast } from '../../../stores/toastStore';
import { formatLocalDate } from '../constants';
import { DietaryBadge, DietaryType } from './DietaryBadge';

interface FoodItem {
  id: string;
  name: string;
  brand?: string;
  servingSizeG: number;
  servingLabel?: string;
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  dietaryType?: DietaryType;
}

interface StagedFoodItem {
  food: FoodItem;
  quantity: number;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  defaultMealType: string;
  date: string;
  onMealLogged: () => void;
}

export const LogMealModal: React.FC<Props> = ({
  isOpen,
  onClose,
  defaultMealType,
  date,
  onMealLogged,
}) => {
  const [activeTab, setActiveTab] = useState<'search' | 'custom'>('search');
  const [mealType, setMealType] = useState(defaultMealType.toUpperCase());
  
  // Search tab state
  const [searchQuery, setSearchQuery] = useState('');
  const [dietaryFilter, setDietaryFilter] = useState<'ALL' | DietaryType>('ALL');
  const [searchResults, setSearchResults] = useState<FoodItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedFood, setSelectedFood] = useState<FoodItem | null>(null);
  const [quantity, setQuantity] = useState<number>(1);
  const [stagedItems, setStagedItems] = useState<StagedFoodItem[]>([]);
  const [recentFoods, setRecentFoods] = useState<FoodItem[]>([]);
  const [yesterdayMeals, setYesterdayMeals] = useState<any[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Custom food state
  const [customName, setCustomName] = useState('');
  const [customBrand, setCustomBrand] = useState('');
  const [customDietaryType, setCustomDietaryType] = useState<DietaryType>('VEG');
  const [customServingG, setCustomServingG] = useState(100);
  const [customServingLabel, setCustomServingLabel] = useState('100g');
  const [customCalories, setCustomCalories] = useState<number | ''>('');
  const [customProtein, setCustomProtein] = useState<number | ''>('');
  const [customCarbs, setCustomCarbs] = useState<number | ''>('');
  const [customFat, setCustomFat] = useState<number | ''>('');

  useEffect(() => {
    setMealType(defaultMealType.toUpperCase());
  }, [defaultMealType]);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      setDietaryFilter('ALL');
      setSelectedFood(null);
      setQuantity(1);
      setStagedItems([]);
      return;
    }

    // Load yesterday's meals for "Repeat Yesterday's Meal" & "Recently Logged Foods"
    const baseDate = new Date(`${date}T00:00:00`);
    const prevDate = Number.isNaN(baseDate.getTime()) ? new Date() : new Date(baseDate);
    prevDate.setDate(prevDate.getDate() - 1);
    const yesterdayStr = formatLocalDate(prevDate);

    nutritionApi
      .getMeals(yesterdayStr)
      .then((res) => {
        const list = res.data?.content || res.data || [];
        const mealList = Array.isArray(list) ? list : [];
        setYesterdayMeals(mealList);

        const seen = new Set<string>();
        const extracted: FoodItem[] = [];
        for (const m of mealList) {
          for (const it of m.items || []) {
            const f = it.food;
            if (!f?.id || seen.has(f.id)) continue;
            seen.add(f.id);
            extracted.push({
              id: f.id,
              name: f.name,
              brand: f.brand,
              servingSizeG: Number(f.servingSizeG) || 100,
              servingLabel: f.servingLabel,
              caloriesKcal: Number(f.caloriesKcal) || 0,
              proteinG: Number(f.proteinG) || 0,
              carbsG: Number(f.carbsG) || 0,
              fatG: Number(f.fatG) || 0,
              dietaryType: f.dietaryType,
            });
          }
        }
        setRecentFoods(extracted.slice(0, 8));
      })
      .catch(() => {
        setYesterdayMeals([]);
        setRecentFoods([]);
      });

    const fetchInitialFoods = async () => {
      setSearching(true);
      try {
        const res = await nutritionApi.getFoods({
          search: searchQuery.trim() || undefined,
          dietaryType: dietaryFilter !== 'ALL' ? dietaryFilter : undefined,
          size: 30,
        });
        const items = res.data.content || res.data || [];
        setSearchResults(items);
        if (items.length > 0) {
          // If previous selection isn't in new list, pick first item
          if (!selectedFood || !items.some((it: FoodItem) => it.id === selectedFood.id)) {
            setSelectedFood(items[0]);
          }
        } else {
          setSelectedFood(null);
        }
      } catch (err) {
        console.error('Failed to load foods:', err);
      } finally {
        setSearching(false);
      }
    };

    const timer = setTimeout(fetchInitialFoods, 150);
    return () => clearTimeout(timer);
  }, [searchQuery, dietaryFilter, isOpen]);

  if (!isOpen) return null;

  const handleStageSelectedFood = () => {
    if (!selectedFood) return;
    setStagedItems((prev) => {
      const idx = prev.findIndex((p) => p.food.id === selectedFood.id);
      if (idx >= 0) {
        const next = [...prev];
        const existing = next[idx]!;
        next[idx] = { ...existing, quantity: parseFloat((existing.quantity + quantity).toFixed(2)) };
        return next;
      }
      return [...prev, { food: selectedFood, quantity }];
    });
    setQuantity(1);
    toast.info(`Added ${selectedFood.name} to list. Select more or save.`, 'Food Added');
  };

  const handleRemoveStagedFood = (foodId: string) => {
    setStagedItems((prev) => prev.filter((p) => p.food.id !== foodId));
  };

  const matchingYesterdayMealItems: StagedFoodItem[] = yesterdayMeals
    .filter((m) => (m.mealType || '').toUpperCase() === mealType.toUpperCase())
    .flatMap((m) =>
      (m.items || [])
        .filter((it: any) => it.food?.id)
        .map((it: any) => ({
          food: {
            id: it.food.id,
            name: it.food.name,
            brand: it.food.brand,
            servingSizeG: Number(it.food.servingSizeG) || 100,
            servingLabel: it.food.servingLabel,
            caloriesKcal: Number(it.food.caloriesKcal) || 0,
            proteinG: Number(it.food.proteinG) || 0,
            carbsG: Number(it.food.carbsG) || 0,
            fatG: Number(it.food.fatG) || 0,
            dietaryType: it.food.dietaryType,
          },
          quantity: Number(it.quantity) || 1,
        }))
    );

  const handleRepeatYesterdaysMeal = () => {
    if (matchingYesterdayMealItems.length === 0) return;
    setStagedItems((prev) => {
      const next = [...prev];
      for (const item of matchingYesterdayMealItems) {
        const idx = next.findIndex((p) => p.food.id === item.food.id);
        if (idx >= 0) {
          next[idx] = {
            ...next[idx]!,
            quantity: parseFloat((next[idx]!.quantity + item.quantity).toFixed(2)),
          };
        } else {
          next.push(item);
        }
      }
      return next;
    });
    toast.success(
      `Loaded ${matchingYesterdayMealItems.length} ${matchingYesterdayMealItems.length === 1 ? 'item' : 'items'} from yesterday's ${mealType.toLowerCase()}.`,
      'Meal Loaded'
    );
  };

  const handleAddSearchMeal = async () => {
    const itemsToLog: StagedFoodItem[] =
      stagedItems.length > 0
        ? stagedItems
        : selectedFood
        ? [{ food: selectedFood, quantity }]
        : [];
    if (itemsToLog.length === 0) return;

    setSubmitting(true);
    try {
      await nutritionApi.createMeal({
        mealType: mealType,
        mealDate: date,
        items: itemsToLog.map((it) => ({
          foodId: it.food.id,
          quantity: it.quantity,
        })),
      });
      toast.success(
        itemsToLog.length === 1
          ? `Added ${itemsToLog[0]!.food.name} to ${mealType.toLowerCase()}`
          : `Added ${itemsToLog.length} foods to ${mealType.toLowerCase()}`,
        'Meal Logged'
      );
      onMealLogged();
      onClose();
    } catch (err: any) {
      console.error('Failed to log meal:', err);
      toast.error('Failed to log meal. Please try again.', 'Error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddCustomMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || customCalories === '') {
      toast.error('Please enter food name and calories.', 'Missing Fields');
      return;
    }
    setSubmitting(true);
    try {
      const foodRes = await nutritionApi.createCustomFood({
        name: customName.trim(),
        brand: customBrand.trim() || undefined,
        servingSizeG: customServingG || 100,
        servingLabel: customServingLabel.trim() || `${customServingG}g`,
        caloriesKcal: Number(customCalories),
        proteinG: Number(customProtein) || 0,
        carbsG: Number(customCarbs) || 0,
        fatG: Number(customFat) || 0,
        dietaryType: customDietaryType,
        custom: true,
      });

      const newFood = foodRes.data;
      await nutritionApi.createMeal({
        mealType: mealType,
        mealDate: date,
        items: [
          {
            foodId: newFood.id,
            quantity: 1,
          },
        ],
      });

      toast.success(`Logged ${customName} for ${mealType.toLowerCase()}`, 'Meal Logged');
      onMealLogged();
      onClose();
    } catch (err) {
      console.error('Failed to create and log custom food:', err);
      toast.error('Failed to save food. Please check the values.', 'Error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
      <div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-5 border-b border-surface-200 dark:border-surface-800 flex justify-between items-center bg-surface-50 dark:bg-surface-950/50">
          <div>
            <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">Log Meal</h3>
            <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">Record food intake for {date}</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Meal Type Selector & Tabs */}
        <div className="p-5 pb-0 space-y-4">
          <div className="flex gap-2 p-1 bg-surface-50 dark:bg-surface-950 rounded-xl border border-surface-200 dark:border-surface-800">
            {['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'].map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setMealType(type)}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg capitalize transition-all ${
                  mealType === type
                    ? 'bg-brand-600 text-white shadow-md'
                    : 'text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100'
                }`}
              >
                {type === 'SNACK' ? 'Snacks' : type.toLowerCase()}
              </button>
            ))}
          </div>

          <div className="flex border-b border-surface-200 dark:border-surface-800">
            <button
              onClick={() => setActiveTab('search')}
              className={`pb-2.5 px-4 text-xs font-semibold border-b-2 transition-all cursor-pointer ${
                activeTab === 'search'
                  ? 'border-brand-500 text-brand-400'
                  : 'border-transparent text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100'
              }`}
            >
              Search Food Library
            </button>
            <button
              onClick={() => setActiveTab('custom')}
              className={`pb-2.5 px-4 text-xs font-semibold border-b-2 transition-all cursor-pointer ${
                activeTab === 'custom'
                  ? 'border-brand-500 text-brand-400'
                  : 'border-transparent text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100'
              }`}
            >
              + Add Custom Food
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {activeTab === 'search' ? (
            <>
              {/* Search input */}
              <div className="relative">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search chicken, oats, eggs, rice..."
                  className="w-full pl-9 pr-4 py-2.5 bg-surface-50 dark:bg-surface-950 border border-surface-700 text-surface-900 dark:text-surface-100 rounded-xl text-xs focus:outline-none focus:border-brand-500"
                />
                <span className="absolute left-3 top-2.5 text-surface-400 dark:text-surface-500 text-xs">🔍</span>
              </div>

              {/* Dietary Filter Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <span className="text-[11px] text-surface-500 dark:text-surface-400 font-medium mr-1">Filter:</span>
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'VEG', label: 'Veg', badge: 'VEG' },
                    { id: 'EGG', label: 'Egg-Veg', badge: 'EGG' },
                    { id: 'NON_VEG', label: 'Non-Veg', badge: 'NON_VEG' },
                  ] as const
                ).map((f) => {
                  const isActive = dietaryFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setDietaryFilter(f.id as any)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-all cursor-pointer ${
                        isActive
                          ? 'bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100 border-brand-500 shadow-xs'
                          : 'bg-surface-50 dark:bg-surface-950/60 text-surface-600 dark:text-surface-400 border-surface-200 dark:border-surface-800 hover:text-surface-900 dark:hover:text-surface-100 hover:border-surface-400 dark:hover:border-surface-700'
                      }`}
                    >
                      {'badge' in f && <DietaryBadge type={f.badge} size="sm" />}
                      <span>{f.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Quick Actions: Repeat Yesterday's Meal & Recently Logged Foods */}
              {(matchingYesterdayMealItems.length > 0 || recentFoods.length > 0) && (
                <div className="space-y-2">
                  {matchingYesterdayMealItems.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRepeatYesterdaysMeal}
                      className="w-full py-2 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      <span>↻</span>
                      <span>
                        Repeat Yesterday&apos;s {mealType === 'SNACK' ? 'Snacks' : mealType.toLowerCase()} ({matchingYesterdayMealItems.length} {matchingYesterdayMealItems.length === 1 ? 'item' : 'items'})
                      </span>
                    </button>
                  )}
                  {recentFoods.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                        Recently Logged
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {recentFoods.map((rf) => (
                          <button
                            key={rf.id}
                            type="button"
                            onClick={() => setSelectedFood(rf)}
                            className="px-2.5 py-1 rounded-lg bg-surface-100 dark:bg-surface-800 hover:bg-brand-500/15 border border-surface-200 dark:border-surface-700 text-[11px] font-medium text-surface-800 dark:text-surface-200 transition-colors cursor-pointer"
                          >
                            + {rf.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Search Results List (keyboard-accessible buttons) */}
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1" role="listbox" aria-label="Food search results">
                {searching ? (
                  <div className="py-8 text-center text-xs text-surface-500 dark:text-surface-400">Searching food library...</div>
                ) : searchResults.length === 0 ? (
                  <div className="py-8 text-center text-xs text-surface-500 dark:text-surface-400">
                    No foods found for the selected filter. Try a different search query or select &quot;All&quot;.
                  </div>
                ) : (
                  searchResults.map((food) => {
                    const isSelected = selectedFood?.id === food.id;
                    const stagedCount = stagedItems.find((s) => s.food.id === food.id)?.quantity;
                    return (
                      <button
                        key={food.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedFood(food)}
                        className={`w-full text-left p-3 rounded-xl border cursor-pointer transition-all flex items-center justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                          isSelected
                            ? 'bg-brand-600/15 border-brand-500'
                            : 'bg-surface-50 dark:bg-surface-950/60 border-surface-200 dark:border-surface-800 hover:border-surface-400 dark:hover:border-surface-700'
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <DietaryBadge type={food.dietaryType} size="sm" />
                            <p className="text-xs font-semibold text-surface-900 dark:text-surface-100">{food.name}</p>
                            {food.brand && (
                              <span className="text-[10px] text-surface-500 dark:text-surface-400">({food.brand})</span>
                            )}
                            {stagedCount && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                In list ×{stagedCount}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-surface-600 dark:text-surface-400 pl-5">
                            {food.servingLabel || `${food.servingSizeG}g`} • {food.proteinG}g P • {food.carbsG}g C • {food.fatG}g F
                          </p>
                        </div>
                        <div className="text-right shrink-0 ml-2">
                          <span className="text-xs font-bold text-brand-600 dark:text-brand-400">
                            {food.caloriesKcal} kcal
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Quantity Selector & Summary preview */}
              {selectedFood && (
                <div className="p-4 bg-surface-50 dark:bg-surface-950 rounded-xl border border-surface-200 dark:border-surface-800 space-y-3">
                  <div className="flex justify-between items-center gap-2">
                    <div>
                      <p className="text-xs font-semibold text-surface-900 dark:text-surface-100">Quantity / Servings</p>
                      <p className="text-[10px] text-surface-600 dark:text-surface-400">
                        1 serving = {selectedFood.servingLabel || `${selectedFood.servingSizeG}g`}
                      </p>
                    </div>
                    <div className="flex items-center space-x-2">
                      <button
                        type="button"
                        onClick={() => setQuantity((prev) => Math.max(0.25, parseFloat((prev - 0.25).toFixed(2))))}
                        className="w-7 h-7 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 rounded-lg flex items-center justify-center text-xs font-bold"
                      >
                        -
                      </button>
                      <input
                        type="number"
                        step="0.25"
                        min="0.1"
                        value={quantity}
                        onChange={(e) => setQuantity(Math.max(0.1, parseFloat(e.target.value) || 1))}
                        className="w-14 text-center py-1 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-lg focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setQuantity((prev) => parseFloat((prev + 0.25).toFixed(2)))}
                        className="w-7 h-7 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 rounded-lg flex items-center justify-center text-xs font-bold"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 pt-2 border-t border-surface-850 text-center">
                    <div>
                      <span className="text-[10px] text-surface-500 dark:text-surface-400">Calories</span>
                      <p className="text-xs font-bold text-surface-900 dark:text-surface-100">
                        {Math.round(selectedFood.caloriesKcal * quantity)} kcal
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-surface-500 dark:text-surface-400">Protein</span>
                      <p className="text-xs font-bold text-blue-400">
                        {(selectedFood.proteinG * quantity).toFixed(1)}g
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-surface-500 dark:text-surface-400">Carbs</span>
                      <p className="text-xs font-bold text-emerald-400">
                        {(selectedFood.carbsG * quantity).toFixed(1)}g
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-surface-600 dark:text-surface-400">Fat</span>
                      <p className="text-xs font-bold text-amber-600 dark:text-amber-400">
                        {(selectedFood.fatG * quantity).toFixed(1)}g
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleStageSelectedFood}
                    className="w-full py-2 px-3 rounded-xl bg-brand-600/10 hover:bg-brand-600/20 border border-brand-500/40 text-brand-700 dark:text-brand-300 text-xs font-bold transition-all cursor-pointer"
                  >
                    + Add {selectedFood.name} to Selection (Keep Modal Open)
                  </button>
                </div>
              )}

              {/* Staged Multi-Select List */}
              {stagedItems.length > 0 && (
                <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                      Selected Foods ({stagedItems.length})
                    </p>
                    <p className="text-[11px] font-mono font-bold text-surface-800 dark:text-surface-200">
                      {Math.round(
                        stagedItems.reduce((sum, it) => sum + it.food.caloriesKcal * it.quantity, 0)
                      )}{' '}
                      kcal total
                    </p>
                  </div>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {stagedItems.map((it) => (
                      <div
                        key={it.food.id}
                        className="flex items-center justify-between text-xs bg-white dark:bg-surface-900 rounded-lg px-2.5 py-1.5 border border-surface-200 dark:border-surface-800"
                      >
                        <span className="truncate font-medium text-surface-900 dark:text-surface-100">
                          {it.food.name}{' '}
                          <span className="text-surface-500 dark:text-surface-400">× {it.quantity}</span>
                        </span>
                        <div className="flex items-center gap-2 shrink-0 ml-2">
                          <span className="font-mono text-[11px] text-brand-600 dark:text-brand-400">
                            {Math.round(it.food.caloriesKcal * it.quantity)} kcal
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveStagedFood(it.food.id)}
                            aria-label={`Remove ${it.food.name}`}
                            className="text-red-600 dark:text-red-400 hover:underline text-[11px] font-bold cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Custom Food Form */
            <form id="custom-food-form" onSubmit={handleAddCustomMeal} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-surface-600 dark:text-surface-300 uppercase mb-1">
                  Food Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Homemade Protein Smoothie"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="w-full px-3 py-2 bg-surface-50 dark:bg-surface-950 border border-surface-700 text-surface-900 dark:text-surface-100 rounded-xl text-xs focus:outline-none focus:border-brand-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-surface-600 dark:text-surface-300 uppercase mb-1.5">
                  Dietary Preference
                </label>
                <div className="flex gap-2">
                  {(
                    [
                      { id: 'VEG', label: 'Veg' },
                      { id: 'EGG', label: 'Egg-Veg' },
                      { id: 'NON_VEG', label: 'Non-Veg' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCustomDietaryType(opt.id)}
                      className={`flex-1 py-1.5 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                        customDietaryType === opt.id
                          ? 'bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100 border-brand-500 shadow-xs'
                          : 'bg-surface-50 dark:bg-surface-950/60 text-surface-600 dark:text-surface-400 border-surface-200 dark:border-surface-800 hover:text-surface-900 dark:hover:text-surface-100'
                      }`}
                    >
                      <DietaryBadge type={opt.id} size="sm" />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-surface-600 dark:text-surface-300 uppercase mb-1">
                    Brand (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., Homemade"
                    value={customBrand}
                    onChange={(e) => setCustomBrand(e.target.value)}
                    className="w-full px-3 py-2 bg-surface-50 dark:bg-surface-950 border border-surface-700 text-surface-900 dark:text-surface-100 rounded-xl text-xs focus:outline-none focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-surface-600 dark:text-surface-300 uppercase mb-1">
                    Serving (g)
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="100"
                    value={customServingG}
                    onChange={(e) => setCustomServingG(Number(e.target.value) || 100)}
                    className="w-full px-3 py-2 bg-surface-50 dark:bg-surface-950 border border-surface-700 text-surface-900 dark:text-surface-100 rounded-xl text-xs focus:outline-none focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-surface-600 dark:text-surface-300 uppercase mb-1">
                    Serving Label
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., 1 bowl"
                    value={customServingLabel}
                    onChange={(e) => setCustomServingLabel(e.target.value)}
                    className="w-full px-3 py-2 bg-surface-50 dark:bg-surface-950 border border-surface-700 text-surface-900 dark:text-surface-100 rounded-xl text-xs focus:outline-none focus:border-brand-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 pt-1">
                <div>
                  <label className="block text-[10px] font-semibold text-surface-600 dark:text-surface-300 uppercase mb-1">
                    Calories *
                  </label>
                  <input
                    type="number"
                    required
                    placeholder="kcal"
                    value={customCalories}
                    onChange={(e) => setCustomCalories(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 bg-surface-50 dark:bg-surface-950 border border-surface-700 text-surface-900 dark:text-surface-100 rounded-xl text-xs focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-surface-600 dark:text-surface-300 uppercase mb-1">
                    Protein (g)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="g"
                    value={customProtein}
                    onChange={(e) => setCustomProtein(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 bg-surface-50 dark:bg-surface-950 border border-surface-700 text-surface-900 dark:text-surface-100 rounded-xl text-xs focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-surface-600 dark:text-surface-300 uppercase mb-1">
                    Carbs (g)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="g"
                    value={customCarbs}
                    onChange={(e) => setCustomCarbs(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 bg-surface-50 dark:bg-surface-950 border border-surface-700 text-surface-900 dark:text-surface-100 rounded-xl text-xs focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-surface-600 dark:text-surface-300 uppercase mb-1">
                    Fat (g)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="g"
                    value={customFat}
                    onChange={(e) => setCustomFat(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 bg-surface-50 dark:bg-surface-950 border border-surface-700 text-surface-900 dark:text-surface-100 rounded-xl text-xs focus:outline-none"
                  />
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Footer actions */}
        <div className="p-4 border-t border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-300 text-xs font-semibold rounded-xl transition-all"
          >
            Cancel
          </button>
          {activeTab === 'search' ? (
            <button
              type="button"
              disabled={(stagedItems.length === 0 && !selectedFood) || submitting}
              onClick={handleAddSearchMeal}
              className="px-5 py-2 bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl shadow-lg shadow-brand-600/20 transition-all cursor-pointer"
            >
              {submitting
                ? 'Adding...'
                : stagedItems.length > 0
                ? `Log ${stagedItems.length} ${stagedItems.length === 1 ? 'Food' : 'Foods'}`
                : `Add to ${mealType.toLowerCase()}`}
            </button>
          ) : (
            <button
              type="submit"
              form="custom-food-form"
              disabled={submitting}
              className="px-5 py-2 bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl shadow-lg shadow-brand-600/20 transition-all cursor-pointer"
            >
              {submitting ? 'Saving...' : `Save & Log Food`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
