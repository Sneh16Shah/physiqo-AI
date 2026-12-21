export interface NutritionGoalValues {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

/**
 * Single source of truth for fallback nutrition goals when a user has not yet
 * saved a custom goal in `nutrition_goals`. Matches backend SQL defaults
 * (`COALESCE(..., 2000/150/200/65)` in `backend-go/internal/handlers/nutrition.go`).
 */
export const DEFAULT_NUTRITION_GOAL: NutritionGoalValues = {
  caloriesKcal: 2000,
  proteinG: 150,
  carbsG: 200,
  fatG: 65,
};

export const formatLocalDate = (d: Date = new Date()): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
