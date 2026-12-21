import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { AxiosError } from 'axios';
import { formatLocalDate } from '../features/nutrition/constants';

const daysAgoDate = (daysAgo: number): Date => {
  const d = new Date();
  d.setHours(8, 30, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d;
};

const daysAgoIso = (daysAgo: number, hour = 8, minute = 30): string => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};

const daysAgoDateStr = (daysAgo: number): string => formatLocalDate(daysAgoDate(daysAgo));

// ─── Exercises & Muscles ─────────────────────────────────────────────────────
export const DEMO_MUSCLES = [
  { id: 'demo-m-1', name: 'Pectoralis Major', muscleGroup: 'UPPER_BODY' },
  { id: 'demo-m-2', name: 'Latissimus Dorsi', muscleGroup: 'UPPER_BODY' },
  { id: 'demo-m-3', name: 'Deltoid', muscleGroup: 'UPPER_BODY' },
  { id: 'demo-m-4', name: 'Quadriceps', muscleGroup: 'LOWER_BODY' },
  { id: 'demo-m-5', name: 'Hamstrings', muscleGroup: 'LOWER_BODY' },
  { id: 'demo-m-6', name: 'Gluteus Maximus', muscleGroup: 'LOWER_BODY' },
];

export const DEMO_EXERCISES = [
  { id: 'demo-ex-bench', name: 'Barbell Bench Press', category: 'COMPOUND', equipment: 'BARBELL', isCustom: false },
  { id: 'demo-ex-incline', name: 'Incline Dumbbell Press', category: 'COMPOUND', equipment: 'DUMBBELL', isCustom: false },
  { id: 'demo-ex-ohp', name: 'Overhead Press', category: 'COMPOUND', equipment: 'BARBELL', isCustom: false },
  { id: 'demo-ex-squat', name: 'Barbell Squat', category: 'COMPOUND', equipment: 'BARBELL', isCustom: false },
  { id: 'demo-ex-deadlift', name: 'Barbell Deadlift', category: 'COMPOUND', equipment: 'BARBELL', isCustom: false },
  { id: 'demo-ex-row', name: 'Barbell Row', category: 'COMPOUND', equipment: 'BARBELL', isCustom: false },
  { id: 'demo-ex-pullup', name: 'Assisted Pull-Up', category: 'COMPOUND', equipment: 'MACHINE', isCustom: false },
  { id: 'demo-ex-run', name: 'Running', category: 'CARDIO', equipment: 'BODYWEIGHT', isCustom: false },
  { id: 'demo-ex-bike', name: 'Stationary Bike', category: 'CARDIO', equipment: 'MACHINE', isCustom: false },
];

const exRef = (id: string) => {
  const found = DEMO_EXERCISES.find((e) => e.id === id)!;
  return { id: found.id, name: found.name, category: found.category };
};

// ─── Workout Plans ───────────────────────────────────────────────────────────
export const DEMO_PLANS = [
  {
    id: 'demo-plan-ppl',
    name: 'Push / Pull / Legs (Recomp)',
    description: 'Progressive overload hypertrophy + 2 weekly cardio sessions.',
    goal: 'Body Recomposition',
    difficulty: 'INTERMEDIATE',
    targetFrequencyDays: 4,
    active: true,
    days: [
      {
        id: 'demo-day-push',
        dayNumber: 1,
        name: 'Push Day',
        weekday: 'MONDAY',
        exercises: [
          { id: 'dp-1', orderIndex: 0, targetSets: 3, targetReps: '6-8', restSeconds: 120, exerciseId: 'demo-ex-bench', exercise: exRef('demo-ex-bench') },
          { id: 'dp-2', orderIndex: 1, targetSets: 3, targetReps: '8-10', restSeconds: 90, exerciseId: 'demo-ex-incline', exercise: exRef('demo-ex-incline') },
          { id: 'dp-3', orderIndex: 2, targetSets: 3, targetReps: '6-8', restSeconds: 90, exerciseId: 'demo-ex-ohp', exercise: exRef('demo-ex-ohp') },
        ],
      },
      {
        id: 'demo-day-pull',
        dayNumber: 2,
        name: 'Pull Day',
        weekday: 'WEDNESDAY',
        exercises: [
          { id: 'dp-4', orderIndex: 0, targetSets: 3, targetReps: '5', restSeconds: 150, exerciseId: 'demo-ex-deadlift', exercise: exRef('demo-ex-deadlift') },
          { id: 'dp-5', orderIndex: 1, targetSets: 3, targetReps: '8', restSeconds: 90, exerciseId: 'demo-ex-row', exercise: exRef('demo-ex-row') },
          { id: 'dp-6', orderIndex: 2, targetSets: 3, targetReps: '8-10', restSeconds: 90, exerciseId: 'demo-ex-pullup', exercise: exRef('demo-ex-pullup') },
        ],
      },
      {
        id: 'demo-day-legs',
        dayNumber: 3,
        name: 'Legs & Cardio',
        weekday: 'FRIDAY',
        exercises: [
          { id: 'dp-7', orderIndex: 0, targetSets: 3, targetReps: '5-8', restSeconds: 150, exerciseId: 'demo-ex-squat', exercise: exRef('demo-ex-squat') },
          { id: 'dp-8', orderIndex: 1, targetSets: 1, targetReps: '5 km', restSeconds: 0, exerciseId: 'demo-ex-run', exercise: exRef('demo-ex-run') },
        ],
      },
    ],
  },
];

// ─── 90 Days of Workout History (Progressive Overload + Cardio) ──────────────
interface DemoSet {
  id: string;
  setNumber: number;
  setType: string;
  weightKg: number;
  reps: number;
  durationSeconds?: number | null;
  distanceMeters?: number | null;
  speedKph?: number | null;
  inclinePercent?: number | null;
  completed: boolean;
  notes?: string | null;
  exerciseName: string;
  exercise: { id: string; name: string; category: string };
}

interface DemoSession {
  id: string;
  planId: string | null;
  sessionName: string;
  startedAt: string;
  completedAt: string;
  durationMinutes: number;
  totalVolumeKg: number;
  rating: number | null;
  notes: string;
  sets: DemoSet[];
}

const buildDemoSessions = (): DemoSession[] => {
  const sessions: DemoSession[] = [];
  let setCounter = 1;
  const mkSet = (
    exId: string,
    setNumber: number,
    setType: string,
    weightKg: number,
    reps: number,
    extra: Partial<DemoSet> = {}
  ): DemoSet => {
    const ex = exRef(exId);
    return {
      id: `demo-set-${setCounter++}`,
      setNumber,
      setType,
      weightKg,
      reps,
      completed: true,
      exerciseName: ex.name,
      exercise: ex,
      ...extra,
    };
  };

  // 13 weeks × 3 sessions/week (Push, Pull, Legs+Cardio) = 39 sessions over 90 days
  for (let week = 0; week < 13; week++) {
    const baseDaysAgo = 89 - week * 7;
    const progress = week / 12; // 0.0 -> 1.0

    // ── Push Day ──────────────────────────────────────────────────
    const pushDayAgo = Math.max(2, baseDaysAgo);
    const benchW = Math.round((67.5 + progress * 20) * 2) / 2; // 67.5 -> 87.5 kg
    const benchReps = week % 2 === 0 ? 6 : 8;
    const incW = Math.round((22 + progress * 8) * 2) / 2; // 22 -> 30 kg
    const ohpW = Math.round((40 + progress * 12.5) * 2) / 2; // 40 -> 52.5 kg
    const pushSets: DemoSet[] = [
      mkSet('demo-ex-bench', 1, 'WARMUP', 40, 10),
      mkSet('demo-ex-bench', 2, 'WORKING', benchW, benchReps),
      mkSet('demo-ex-bench', 3, 'WORKING', benchW, benchReps),
      mkSet('demo-ex-bench', 4, 'WORKING', benchW, Math.max(5, benchReps - 1)),
      mkSet('demo-ex-incline', 1, 'WORKING', incW, 10),
      mkSet('demo-ex-incline', 2, 'WORKING', incW, 10),
      mkSet('demo-ex-ohp', 1, 'WORKING', ohpW, 6),
      mkSet('demo-ex-ohp', 2, 'WORKING', ohpW, 6),
    ];
    const pushVol = Math.round(
      pushSets
        .filter((s) => s.setType === 'WORKING')
        .reduce((sum, s) => sum + s.weightKg * s.reps, 0)
    );
    sessions.push({
      id: `demo-sess-push-${week}`,
      planId: 'demo-plan-ppl',
      sessionName: 'Push Day',
      startedAt: daysAgoIso(pushDayAgo, 7, 15),
      completedAt: daysAgoIso(pushDayAgo, 8, 12),
      durationMinutes: 57,
      totalVolumeKg: pushVol,
      rating: week >= 10 ? 5 : 4,
      notes: 'Synthetic demo session — progressive overload on Barbell Bench Press.',
      sets: pushSets,
    });

    // ── Pull Day (includes Assisted Pull-Up tracked separately) ──
    const pullDayAgo = Math.max(1, baseDaysAgo - 2);
    const deadW = Math.round((110 + progress * 30) * 2) / 2; // 110 -> 140 kg
    const rowW = Math.round((55 + progress * 15) * 2) / 2; // 55 -> 70 kg
    const assistW = Math.round((25 - progress * 12.5) * 2) / 2; // 25 -> 12.5 kg assistance
    const pullSets: DemoSet[] = [
      mkSet('demo-ex-deadlift', 1, 'WARMUP', 70, 5),
      mkSet('demo-ex-deadlift', 2, 'WORKING', deadW, 5),
      mkSet('demo-ex-deadlift', 3, 'WORKING', deadW, 5),
      mkSet('demo-ex-row', 1, 'WORKING', rowW, 8),
      mkSet('demo-ex-row', 2, 'WORKING', rowW, 8),
      mkSet('demo-ex-pullup', 1, 'ASSISTED', assistW, 8),
      mkSet('demo-ex-pullup', 2, 'ASSISTED', assistW, 8),
    ];
    const pullVol = Math.round(
      pullSets
        .filter((s) => s.setType === 'WORKING')
        .reduce((sum, s) => sum + s.weightKg * s.reps, 0)
    );
    sessions.push({
      id: `demo-sess-pull-${week}`,
      planId: 'demo-plan-ppl',
      sessionName: 'Pull Day',
      startedAt: daysAgoIso(pullDayAgo, 18, 0),
      completedAt: daysAgoIso(pullDayAgo, 19, 0),
      durationMinutes: 60,
      totalVolumeKg: pullVol,
      rating: 4,
      notes: 'Synthetic demo session — assisted pull-ups tracked separately from PRs.',
      sets: pullSets,
    });

    // ── Legs & Cardio (5km Run + time-only Bike to showcase accurate pace) ──
    const legDayAgo = Math.max(0, baseDaysAgo - 4);
    const squatW = Math.round((90 + progress * 25) * 2) / 2; // 90 -> 115 kg
    const runMinutes = Math.round((32.5 - progress * 5.0) * 10) / 10; // 32.5 -> 27.5 min for 5 km
    const runSeconds = Math.round(runMinutes * 60);
    const runSpeed = Number((5.0 / (runSeconds / 3600)).toFixed(1));
    const legSets: DemoSet[] = [
      mkSet('demo-ex-squat', 1, 'WARMUP', 60, 8),
      mkSet('demo-ex-squat', 2, 'WORKING', squatW, 5),
      mkSet('demo-ex-squat', 3, 'WORKING', squatW, 5),
      mkSet('demo-ex-squat', 4, 'WORKING', squatW, 5),
      mkSet('demo-ex-run', 1, 'WORKING', 0, 0, {
        distanceMeters: 5000,
        speedKph: runSpeed,
        durationSeconds: runSeconds,
      }),
      // Time-only cycling (no distance) — verifies cycling duration does NOT dilute running pace
      mkSet('demo-ex-bike', 1, 'WORKING', 0, 0, {
        durationSeconds: 1800,
        distanceMeters: null,
        speedKph: null,
      }),
    ];
    const legVol = Math.round(
      legSets
        .filter((s) => s.setType === 'WORKING' && s.exercise.category !== 'CARDIO')
        .reduce((sum, s) => sum + s.weightKg * s.reps, 0)
    );
    sessions.push({
      id: `demo-sess-legs-${week}`,
      planId: 'demo-plan-ppl',
      sessionName: 'Legs & Conditioning',
      startedAt: daysAgoIso(legDayAgo, 7, 30),
      completedAt: daysAgoIso(legDayAgo, 8, 45),
      durationMinutes: 75,
      totalVolumeKg: legVol,
      rating: 5,
      notes: 'Synthetic demo session — 5 km run + 30 min recovery spin.',
      sets: legSets,
    });
  }

  return sessions.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
};

export const DEMO_SESSIONS: DemoSession[] = buildDemoSessions();

// ─── 90 Days of Body Composition Reports (incl. Sample DEXA OCR Report) ──────
const makeReport = (
  id: string,
  daysAgo: number,
  reportType: string,
  source: 'OCR' | 'MANUAL',
  weight: number,
  bfPct: number,
  smm: number,
  conf: number | null,
  notes: string
) => {
  const fatMass = Number(((weight * bfPct) / 100).toFixed(1));
  const ffm = Number((weight - fatMass).toFixed(1));
  const bmi = Number((weight / (1.76 * 1.76)).toFixed(1));
  const bmr = Math.round(370 + 21.6 * ffm);
  const water = Number((ffm * 0.732).toFixed(1));
  const waterPct = Number(((water / weight) * 100).toFixed(1));
  return {
    id,
    userId: 'demo-user-0000',
    reportDate: daysAgoDateStr(daysAgo),
    reportType,
    source,
    aiConfidence: conf,
    userReviewed: true,
    notes,
    measurements: [
      { id: `${id}-w`, metricName: 'weight', metricValue: weight, metricUnit: 'kg', confidence: conf ?? 1, userCorrected: false, originalAiValue: source === 'OCR' ? weight : null },
      { id: `${id}-bfp`, metricName: 'body_fat_pct', metricValue: bfPct, metricUnit: '%', confidence: conf ?? 1, userCorrected: source === 'OCR' && id === 'demo-rep-1', originalAiValue: source === 'OCR' ? (id === 'demo-rep-1' ? bfPct + 0.3 : bfPct) : null },
      { id: `${id}-bfm`, metricName: 'body_fat_mass', metricValue: fatMass, metricUnit: 'kg', confidence: conf ?? 1, userCorrected: false, originalAiValue: source === 'OCR' ? fatMass : null },
      { id: `${id}-smm`, metricName: 'skeletal_muscle_mass', metricValue: smm, metricUnit: 'kg', confidence: conf ?? 1, userCorrected: false, originalAiValue: source === 'OCR' ? smm : null },
      { id: `${id}-ffm`, metricName: 'fat_free_mass', metricValue: ffm, metricUnit: 'kg', confidence: conf ?? 1, userCorrected: false, originalAiValue: source === 'OCR' ? ffm : null },
      { id: `${id}-water`, metricName: 'water_content', metricValue: water, metricUnit: 'kg', confidence: conf ?? 1, userCorrected: false, originalAiValue: source === 'OCR' ? water : null },
      { id: `${id}-wp`, metricName: 'water_percentage', metricValue: waterPct, metricUnit: '%', confidence: conf ?? 1, userCorrected: false, originalAiValue: source === 'OCR' ? waterPct : null },
      { id: `${id}-bmi`, metricName: 'bmi', metricValue: bmi, metricUnit: 'kg/m²', confidence: conf ?? 1, userCorrected: false, originalAiValue: source === 'OCR' ? bmi : null },
      { id: `${id}-bmr`, metricName: 'bmr', metricValue: bmr, metricUnit: 'kcal', confidence: conf ?? 1, userCorrected: false, originalAiValue: source === 'OCR' ? bmr : null },
      { id: `${id}-vf`, metricName: 'visceral_fat_level', metricValue: Math.max(4, Math.round(9 - (90 - daysAgo) / 25)), metricUnit: 'level', confidence: conf ?? 1, userCorrected: false, originalAiValue: source === 'OCR' ? 5 : null },
    ],
  };
};

export const DEMO_REPORTS = [
  makeReport('demo-rep-1', 2, 'DEXA', 'OCR', 74.6, 16.4, 36.1, 0.94, 'Sample synthetic DEXA scan report (90-day check-in).'),
  makeReport('demo-rep-2', 24, 'INBODY', 'OCR', 75.5, 17.6, 35.8, 0.91, 'Sample synthetic InBody scan report.'),
  makeReport('demo-rep-3', 46, 'INBODY', 'OCR', 76.4, 18.7, 35.5, 0.89, 'Sample synthetic InBody scan report.'),
  makeReport('demo-rep-4', 68, 'SCALE', 'MANUAL', 77.5, 19.8, 35.1, null, 'Manual morning scale reading.'),
  makeReport('demo-rep-5', 89, 'DEXA', 'OCR', 78.4, 20.8, 34.8, 0.93, 'Sample baseline synthetic DEXA scan report.'),
];

export const DEMO_TAPE_MEASUREMENTS = [
  { id: 'demo-tape-1', measuredAt: daysAgoIso(2), weightKg: 74.6, waistCm: 80.5, bellyCm: 82.0, chestCm: 102.0, leftBicepCm: 36.4, rightBicepCm: 36.6, hipsCm: 95.0, neckCm: 38.0 },
  { id: 'demo-tape-2', measuredAt: daysAgoIso(45), weightKg: 76.4, waistCm: 83.2, bellyCm: 85.0, chestCm: 101.2, leftBicepCm: 35.8, rightBicepCm: 36.0, hipsCm: 96.4, neckCm: 38.2 },
  { id: 'demo-tape-3', measuredAt: daysAgoIso(89), weightKg: 78.4, waistCm: 86.0, bellyCm: 88.2, chestCm: 100.5, leftBicepCm: 35.2, rightBicepCm: 35.4, hipsCm: 97.8, neckCm: 38.5 },
];

// ─── Nutrition (Goal, Foods, Today's + Yesterday's Meals) ────────────────────
export const DEMO_NUTRITION_GOAL = {
  id: 'demo-goal-1',
  caloriesKcal: 2200,
  proteinG: 165,
  carbsG: 220,
  fatG: 68,
  effectiveFrom: daysAgoDateStr(90),
};

export const DEMO_FOODS = [
  { id: 'demo-f-oats', name: 'Rolled Oats', brand: 'Quaker', servingSizeG: 60, servingLabel: '60g', caloriesKcal: 228, proteinG: 8, carbsG: 40, fatG: 4, dietaryType: 'VEG' },
  { id: 'demo-f-whey', name: 'Whey Protein Isolate', brand: 'Optimum', servingSizeG: 32, servingLabel: '1 scoop', caloriesKcal: 120, proteinG: 26, carbsG: 2, fatG: 1, dietaryType: 'VEG' },
  { id: 'demo-f-eggs', name: 'Boiled Whole Eggs', brand: 'Farm Fresh', servingSizeG: 100, servingLabel: '2 eggs', caloriesKcal: 155, proteinG: 13, carbsG: 1.1, fatG: 11, dietaryType: 'EGG' },
  { id: 'demo-f-chicken', name: 'Grilled Chicken Breast', brand: '', servingSizeG: 150, servingLabel: '150g', caloriesKcal: 248, proteinG: 46, carbsG: 0, fatG: 5.4, dietaryType: 'NON_VEG' },
  { id: 'demo-f-rice', name: 'Cooked Basmati Rice', brand: '', servingSizeG: 180, servingLabel: '1 cup', caloriesKcal: 210, proteinG: 4.4, carbsG: 46, fatG: 0.5, dietaryType: 'VEG' },
  { id: 'demo-f-paneer', name: 'Low-Fat Paneer', brand: 'Amul', servingSizeG: 100, servingLabel: '100g', caloriesKcal: 210, proteinG: 18, carbsG: 4, fatG: 13, dietaryType: 'VEG' },
  { id: 'demo-f-yogurt', name: 'Greek Yogurt (Plain)', brand: 'Epigamia', servingSizeG: 150, servingLabel: '1 cup', caloriesKcal: 130, proteinG: 14, carbsG: 8, fatG: 4, dietaryType: 'VEG' },
  { id: 'demo-f-banana', name: 'Banana', brand: '', servingSizeG: 120, servingLabel: '1 medium', caloriesKcal: 105, proteinG: 1.3, carbsG: 27, fatG: 0.4, dietaryType: 'VEG' },
  { id: 'demo-f-almonds', name: 'Roasted Almonds', brand: '', servingSizeG: 28, servingLabel: '1 handful', caloriesKcal: 164, proteinG: 6, carbsG: 6, fatG: 14, dietaryType: 'VEG' },
];

const mkMealItem = (id: string, foodId: string, quantity: number) => {
  const food = DEMO_FOODS.find((f) => f.id === foodId)!;
  return {
    id,
    foodId: food.id,
    quantity,
    food,
    caloriesKcal: Math.round(food.caloriesKcal * quantity),
    proteinG: Number((food.proteinG * quantity).toFixed(1)),
    carbsG: Number((food.carbsG * quantity).toFixed(1)),
    fatG: Number((food.fatG * quantity).toFixed(1)),
  };
};

const mkMeal = (id: string, mealDate: string, mealType: string, items: ReturnType<typeof mkMealItem>[]) => ({
  id,
  mealDate,
  mealType,
  items,
  totals: {
    calories: Math.round(items.reduce((s, i) => s + i.caloriesKcal, 0)),
    protein: Number(items.reduce((s, i) => s + i.proteinG, 0).toFixed(1)),
    carbs: Number(items.reduce((s, i) => s + i.carbsG, 0).toFixed(1)),
    fat: Number(items.reduce((s, i) => s + i.fatG, 0).toFixed(1)),
  },
});

const todayStr = formatLocalDate(new Date());
const yesterdayStr = daysAgoDateStr(1);

export const DEMO_MEALS = [
  mkMeal('demo-meal-t1', todayStr, 'BREAKFAST', [
    mkMealItem('dm-1', 'demo-f-oats', 1),
    mkMealItem('dm-2', 'demo-f-whey', 1),
    mkMealItem('dm-3', 'demo-f-banana', 1),
  ]),
  mkMeal('demo-meal-t2', todayStr, 'LUNCH', [
    mkMealItem('dm-4', 'demo-f-chicken', 1),
    mkMealItem('dm-5', 'demo-f-rice', 1.5),
  ]),
  mkMeal('demo-meal-t3', todayStr, 'SNACK', [
    mkMealItem('dm-6', 'demo-f-yogurt', 1),
    mkMealItem('dm-7', 'demo-f-almonds', 1),
  ]),
  mkMeal('demo-meal-y1', yesterdayStr, 'BREAKFAST', [
    mkMealItem('dm-8', 'demo-f-eggs', 1.5),
    mkMealItem('dm-9', 'demo-f-oats', 1),
  ]),
  mkMeal('demo-meal-y2', yesterdayStr, 'LUNCH', [
    mkMealItem('dm-10', 'demo-f-paneer', 1.5),
    mkMealItem('dm-11', 'demo-f-rice', 1),
  ]),
  mkMeal('demo-meal-y3', yesterdayStr, 'DINNER', [
    mkMealItem('dm-12', 'demo-f-chicken', 1.2),
    mkMealItem('dm-13', 'demo-f-rice', 1),
  ]),
];

// ─── Pre-Generated AI Insights ───────────────────────────────────────────────
export const DEMO_INSIGHTS = [
  {
    id: 'demo-ins-1',
    insightType: 'STRENGTH_PROGRESSION',
    confidence: 0.94,
    content:
      '[Demo Data] Your Barbell Bench Press climbed from 67.5 kg to 87.5 kg (+20 kg working weight; ~102 kg est. 1RM) over 90 days. Assisted pull-up assistance dropped from 25 kg to 12.5 kg and is tracked separately from working PRs.',
    createdAt: daysAgoIso(1, 9, 0),
  },
  {
    id: 'demo-ins-2',
    insightType: 'BODY_RECOMPOSITION',
    confidence: 0.91,
    content:
      '[Demo Data] Across 5 body composition records (incl. baseline & follow-up DEXA scans), body weight fell 3.8 kg (78.4 → 74.6 kg), body fat dropped 4.4 percentage points (20.8% → 16.4%), and skeletal muscle increased +1.3 kg (34.8 → 36.1 kg).',
    createdAt: daysAgoIso(2, 10, 0),
  },
  {
    id: 'demo-ins-3',
    insightType: 'CARDIO_EFFICIENCY',
    confidence: 0.89,
    content:
      '[Demo Data] Your 5 km running pace improved from 6:30 /km to 5:30 /km while stationary bike duration is kept separate so non-distance recovery rides never distort pace metrics.',
    createdAt: daysAgoIso(3, 10, 0),
  },
];

// ─── Dynamic Analytics Computation for Demo Sessions ─────────────────────────
function computeDemoAnalytics(params: Record<string, any>) {
  const fromMs = params.from ? new Date(params.from).getTime() : null;
  const cardioFilter = params.cardioFilter || 'ALL';
  const filtered = DEMO_SESSIONS.filter((s) => !fromMs || new Date(s.startedAt).getTime() >= fromMs);

  const cardioSet = new Set<string>();
  const strengthCounts = new Map<string, number>();
  for (const s of DEMO_SESSIONS) {
    for (const st of s.sets) {
      if (st.exercise.category === 'CARDIO') cardioSet.add(st.exercise.name);
      else strengthCounts.set(st.exercise.name, (strengthCounts.get(st.exercise.name) || 0) + 1);
    }
  }
  const cardioNames = Array.from(cardioSet).sort();
  const strengthNames = Array.from(strengthCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([n]) => n);
  const strengthExercise = params.strengthExercise || strengthNames[0] || '';

  // Cardio aggregation
  const cDayMap = new Map<string, { dist: number; dur: number; pDist: number; pDur: number; peak: number; sids: Set<string> }>();
  const cSessIds = new Set<string>();
  let totalKm = 0;
  let totalDurMin = 0;
  let totalPacedKm = 0;
  let totalPacedMin = 0;
  let peakSpd = 0;
  const cardioLogs: any[] = [];

  for (const s of filtered) {
    const dk = formatLocalDate(new Date(s.startedAt));
    for (const st of s.sets) {
      if (st.exercise.category !== 'CARDIO' || !st.completed) continue;
      if (cardioFilter !== 'ALL' && st.exercise.name !== cardioFilter) continue;
      const distKm = st.distanceMeters ? st.distanceMeters / 1000 : 0;
      const durMin = st.durationSeconds ? st.durationSeconds / 60 : 0;
      const spd = st.speedKph || (distKm > 0 && durMin > 0 ? distKm / (durMin / 60) : 0);
      cSessIds.add(s.id);
      totalKm += distKm;
      totalDurMin += durMin;
      peakSpd = Math.max(peakSpd, spd);
      const cur = cDayMap.get(dk) || { dist: 0, dur: 0, pDist: 0, pDur: 0, peak: 0, sids: new Set() };
      cur.dist += distKm;
      cur.dur += durMin;
      cur.peak = Math.max(cur.peak, spd);
      cur.sids.add(s.id);
      if (distKm > 0 && durMin > 0) {
        cur.pDist += distKm;
        cur.pDur += durMin;
        totalPacedKm += distKm;
        totalPacedMin += durMin;
      }
      cDayMap.set(dk, cur);
      cardioLogs.push({
        id: st.id,
        dateKey: dk,
        exerciseName: st.exercise.name,
        distanceKm: Number(distKm.toFixed(2)),
        speedKmh: Number(spd.toFixed(1)),
        durationMinutes: Number(durMin.toFixed(1)),
        inclinePct: st.inclinePercent ?? null,
      });
    }
  }
  const cardioDays = Array.from(cDayMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dateKey, v]) => ({
      dateKey,
      distanceKm: Number(v.dist.toFixed(2)),
      avgSpeedKmh: Number((v.pDist > 0 && v.pDur > 0 ? v.pDist / (v.pDur / 60) : 0).toFixed(1)),
      peakSpeedKmh: Number(v.peak.toFixed(1)),
      durationMinutes: Math.round(v.dur),
      pacedDurationMinutes: Math.round(v.pDur),
      avgInclinePct: null,
      sessionsCount: v.sids.size,
    }));

  // Strength aggregation
  const sDayMap = new Map<
    string,
    { maxW: number; best1Rm: number; vol: number; wCnt: number; aCnt: number; bestALabel: string; bestAW: number | null; bestAReps: number; label: string; sids: Set<string> }
  >();
  const sSessIds = new Set<string>();
  let totalAssistedSets = 0;
  let totalAssistedVol = 0;
  let bestAWOverall: number | null = null;
  let bestARepsOverall = 0;
  let bestALabelOverall = '';

  for (const s of filtered) {
    const dk = formatLocalDate(new Date(s.startedAt));
    for (const st of s.sets) {
      if (st.exercise.name !== strengthExercise || !st.completed) continue;
      sSessIds.add(s.id);
      const cur = sDayMap.get(dk) || {
        maxW: 0,
        best1Rm: 0,
        vol: 0,
        wCnt: 0,
        aCnt: 0,
        bestALabel: '',
        bestAW: null,
        bestAReps: 0,
        label: '',
        sids: new Set(),
      };
      cur.sids.add(s.id);
      if (st.setType === 'ASSISTED') {
        cur.aCnt += 1;
        totalAssistedSets += 1;
        totalAssistedVol += st.weightKg * st.reps;
        if (st.reps > 0 && (cur.bestAW === null || st.weightKg < cur.bestAW || (st.weightKg === cur.bestAW && st.reps > cur.bestAReps))) {
          cur.bestAW = st.weightKg;
          cur.bestAReps = st.reps;
          cur.bestALabel = `${st.weightKg}kg assist × ${st.reps}`;
        }
        if (st.reps > 0 && (bestAWOverall === null || st.weightKg < bestAWOverall || (st.weightKg === bestAWOverall && st.reps > bestARepsOverall))) {
          bestAWOverall = st.weightKg;
          bestARepsOverall = st.reps;
          bestALabelOverall = `${st.weightKg}kg assist × ${st.reps}`;
        }
      } else if (st.setType !== 'WARMUP') {
        cur.wCnt += 1;
        cur.vol += st.weightKg * st.reps;
        const est = st.reps === 1 ? st.weightKg : st.weightKg * (1 + st.reps / 30);
        if (est > cur.best1Rm) cur.best1Rm = est;
        if (st.weightKg >= cur.maxW) {
          cur.maxW = st.weightKg;
          cur.label = `${st.weightKg}kg × ${st.reps}`;
        }
      }
      sDayMap.set(dk, cur);
    }
  }
  const strengthDays = Array.from(sDayMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dateKey, v]) => ({
      dateKey,
      maxWeightKg: Number(v.maxW.toFixed(1)),
      est1RmKg: Number(v.best1Rm.toFixed(1)),
      volumeKg: Math.round(v.vol),
      bestSetLabel: v.label || (v.aCnt > 0 ? v.bestALabel || 'Assisted only' : 'Warm-up only'),
      workingSetsCount: v.wCnt,
      assistedSetsCount: v.aCnt,
      assistedBestWeightKg: v.bestAW,
      assistedBestSetLabel: v.bestALabel,
      sessionsCount: v.sids.size,
    }));

  return {
    cardioNames,
    strengthNames,
    strengthExercise,
    cardioDays,
    cardioSummary: {
      totalKm: Number(totalKm.toFixed(2)),
      totalMin: Math.round(totalDurMin),
      pacedMin: Math.round(totalPacedMin),
      avgSpeedKmh: Number((totalPacedKm > 0 && totalPacedMin > 0 ? totalPacedKm / (totalPacedMin / 60) : 0).toFixed(1)),
      peakSpeedKmh: Number(peakSpd.toFixed(1)),
      sessionsCount: cSessIds.size,
      activeDays: cardioDays.length,
    },
    cardioLogs: cardioLogs.sort((a, b) => b.dateKey.localeCompare(a.dateKey)).slice(0, 20),
    strengthDays,
    strengthSummary: {
      bestWeight: strengthDays.reduce((m, d) => Math.max(m, d.maxWeightKg), 0),
      best1Rm: strengthDays.reduce((m, d) => Math.max(m, d.est1RmKg), 0),
      totalVolume: strengthDays.reduce((s, d) => s + d.volumeKg, 0),
      sessionsCount: sSessIds.size,
      activeDays: strengthDays.length,
      assistedSetsCount: totalAssistedSets,
      assistedVolume: Math.round(totalAssistedVol),
      bestAssistedWeight: bestAWOverall,
      bestAssistedSetLabel: bestALabelOverall,
    },
  };
}

// ─── Axios In-Memory Demo Adapter ────────────────────────────────────────────
const okResponse = (config: InternalAxiosRequestConfig, data: any): AxiosResponse => ({
  data,
  status: 200,
  statusText: 'OK',
  headers: {},
  config,
});

const readOnlyError = (config: InternalAxiosRequestConfig): AxiosError => {
  const message = 'Demo mode is read-only. Create a free account to save your own workouts, meals, and scans.';
  return new AxiosError(message, 'DEMO_READ_ONLY', config, null, {
    data: { code: 'DEMO_READ_ONLY', message },
    status: 403,
    statusText: 'Forbidden',
    headers: {},
    config,
  });
};

export const demoAdapter: AxiosAdapter = async (config) => {
  const method = (config.method || 'get').toLowerCase();
  const rawUrl = (config.url || '').split('?')[0] || '';
  const path = rawUrl.replace(/^\/api\/v1/, '');
  const params: Record<string, any> = config.params || {};

  // Allow safe client-side simulation for "Generate Insights"
  if (method === 'post' && path === '/ai/analyze-progress') {
    return okResponse(config, { insights: DEMO_INSIGHTS });
  }

  // Block all other mutations safely so demo remains isolated & read-only
  if (method !== 'get') {
    throw readOnlyError(config);
  }

  // ── Profile & Notifications ─────────────────────────────────────
  if (path === '/profile') {
    return okResponse(config, {
      userId: 'demo-user-0000',
      displayName: 'Alex Morgan (Demo)',
      heightCm: 176,
      unitPreference: 'METRIC',
    });
  }
  if (path === '/notifications') {
    return okResponse(config, { content: [], unreadCount: 0 });
  }

  // ── Workouts & Analytics ────────────────────────────────────────
  if (path === '/muscles') return okResponse(config, DEMO_MUSCLES);
  if (path === '/exercises') return okResponse(config, { content: DEMO_EXERCISES });
  if (path === '/workout-plans') return okResponse(config, { content: DEMO_PLANS });
  if (path === '/workout-sessions/analytics') return okResponse(config, computeDemoAnalytics(params));
  if (path === '/workout-sessions') {
    const size = Math.min(Number(params.size) || 20, 200);
    const page = Number(params.page) || 0;
    const start = page * size;
    const slice = DEMO_SESSIONS.slice(start, start + size);
    const hasMore = start + size < DEMO_SESSIONS.length;
    return okResponse(config, {
      content: slice,
      hasMore,
      last: !hasMore,
      page,
      size,
      nextCursor: hasMore ? `demo-page-${page + 1}` : null,
    });
  }

  // ── Body Composition ────────────────────────────────────────────
  if (path === '/body-composition/reports') {
    return okResponse(config, { content: DEMO_REPORTS });
  }
  if (path.startsWith('/body-composition/reports/')) {
    const id = path.split('/').pop();
    return okResponse(config, DEMO_REPORTS.find((r) => r.id === id) || DEMO_REPORTS[0]);
  }
  if (path === '/body-composition/trends') {
    return okResponse(config, { reports: DEMO_REPORTS });
  }
  if (path === '/body-measurements') {
    return okResponse(config, { content: DEMO_TAPE_MEASUREMENTS });
  }

  // ── Nutrition ───────────────────────────────────────────────────
  if (path === '/nutrition-goals/current') return okResponse(config, DEMO_NUTRITION_GOAL);
  if (path === '/foods') {
    const q = String(params.search || '').trim().toLowerCase();
    const dt = params.dietaryType ? String(params.dietaryType).toUpperCase() : null;
    const filtered = DEMO_FOODS.filter((f) => {
      if (q && !f.name.toLowerCase().includes(q) && !(f.brand || '').toLowerCase().includes(q)) return false;
      if (dt && f.dietaryType !== dt) return false;
      return true;
    });
    return okResponse(config, { content: filtered });
  }
  if (path === '/meals') {
    const targetDate = params.date;
    const filtered = targetDate ? DEMO_MEALS.filter((m) => m.mealDate === targetDate) : DEMO_MEALS;
    return okResponse(config, { content: filtered });
  }
  if (path === '/meals/daily-summary') {
    const targetDate = params.date || todayStr;
    const filtered = DEMO_MEALS.filter((m) => m.mealDate === targetDate);
    return okResponse(config, {
      date: targetDate,
      totalCalories: filtered.reduce((s, m) => s + m.totals.calories, 0),
      totalProtein: filtered.reduce((s, m) => s + m.totals.protein, 0),
      totalCarbs: filtered.reduce((s, m) => s + m.totals.carbs, 0),
      totalFat: filtered.reduce((s, m) => s + m.totals.fat, 0),
    });
  }

  // ── AI Insights ─────────────────────────────────────────────────
  if (path === '/ai/insights') return okResponse(config, { insights: DEMO_INSIGHTS });

  return okResponse(config, { content: [] });
};
