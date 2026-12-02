import { FOOD_CATALOG } from './catalog';
import { addDaysYmd, getLogicalDate, getWeekStartMonday, isWeekendLogical } from './date';
import type {
  FoodCatalogItem,
  FriedRiceFlavor,
  InventoryState,
  MealLogEntry,
  MealSlot,
  NutritionTargets,
} from './types';

export interface DailyNutritionSummary {
  logicalDate: string;
  kcalTarget: number;
  consumedKcal: number;
  /** can be negative when over target — never clamped to 0 (N-01) */
  remainingKcal: number;
  carbsG: number;
  proteinG: number;
  fatG: number;
  knownSodiumMg: number;
  unknownSodiumPacks: number;
  todayFriedRiceCount: number;
  isWeekend: boolean;
  weekendExtraScoopBadge: boolean;
}

export interface WeeklyNutritionSummary {
  weekStartDate: string;
  weeklyKcalBudget: number;
  weeklyConsumedKcal: number;
  weeklyRemaining: number;
  weeklySafe: boolean;
  knownSodiumMg: number;
  unknownSodiumPacks: number;
  /** knownSodiumMg / 7 rounded to 1 decimal place (N-06) */
  knownSodiumDailyAvg: number;
}

export interface LogMealResult {
  ok: boolean;
  reason?: 'DAILY_FRIED_RICE_LIMIT' | 'UNKNOWN_ITEM';
  entry?: MealLogEntry;
  inventory: InventoryState;
  mealLogs: MealLogEntry[];
  stockShortage?: boolean;
}

export interface FriedRiceSwapResult {
  kcalDelta: number;
  carbsDelta: number;
  proteinDelta: number;
  fatDelta: number;
  sodiumDelta: number;
  /** approx cooked rice grams equivalent for positive calorie savings */
  extraRiceG: number;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Compute daily totals & countdown remaining calories for a logical date.
 */
export function getDailyNutritionSummary(
  mealLogs: MealLogEntry[],
  logicalDate: string,
  targets: NutritionTargets,
): DailyNutritionSummary {
  const dayLogs = mealLogs.filter((m) => m.logicalDate === logicalDate);

  let consumedKcal = 0;
  let carbsG = 0;
  let proteinG = 0;
  let fatG = 0;
  let knownSodiumMg = 0;
  let unknownSodiumPacks = 0;
  let todayFriedRiceCount = 0;

  for (const log of dayLogs) {
    consumedKcal += log.kcal;
    carbsG += log.carbsG;
    proteinG += log.proteinG;
    fatG += log.fatG;
    if (log.sodiumMg === null) {
      unknownSodiumPacks += 1;
    } else {
      knownSodiumMg += log.sodiumMg;
    }
    if (log.category === 'fried_rice') {
      todayFriedRiceCount += 1;
    }
  }

  const weekend = isWeekendLogical(logicalDate);

  return {
    logicalDate,
    kcalTarget: targets.dailyKcal,
    consumedKcal: round1(consumedKcal),
    remainingKcal: round1(targets.dailyKcal - consumedKcal),
    carbsG: round1(carbsG),
    proteinG: round1(proteinG),
    fatG: round1(fatG),
    knownSodiumMg: Math.round(knownSodiumMg),
    unknownSodiumPacks,
    todayFriedRiceCount,
    isWeekend: weekend,
    weekendExtraScoopBadge: weekend,
  };
}

/**
 * Compute weekly (Mon~Sun, 7 logical days) nutrition summary (N-02, N-06).
 * Unknown-sodium packs are strictly excluded from knownSodiumMg and counted separately.
 */
export function getWeeklyNutritionSummary(
  mealLogs: MealLogEntry[],
  anyLogicalDateInWeek: string,
  targets: NutritionTargets,
): WeeklyNutritionSummary {
  const weekStart = getWeekStartMonday(anyLogicalDateInWeek);
  const weekEnd = addDaysYmd(weekStart, 6);
  const weekLogs = mealLogs.filter(
    (m) => m.logicalDate >= weekStart && m.logicalDate <= weekEnd,
  );

  let weeklyConsumedKcal = 0;
  let knownSodiumMg = 0;
  let unknownSodiumPacks = 0;

  for (const log of weekLogs) {
    weeklyConsumedKcal += log.kcal;
    if (log.sodiumMg === null) {
      unknownSodiumPacks += 1;
    } else {
      knownSodiumMg += log.sodiumMg;
    }
  }

  const weeklyRemaining = round1(targets.weeklyKcal - weeklyConsumedKcal);
  return {
    weekStartDate: weekStart,
    weeklyKcalBudget: targets.weeklyKcal,
    weeklyConsumedKcal: round1(weeklyConsumedKcal),
    weeklyRemaining,
    weeklySafe: weeklyRemaining >= 0,
    knownSodiumMg: Math.round(knownSodiumMg),
    unknownSodiumPacks,
    knownSodiumDailyAvg: round1(knownSodiumMg / 7),
  };
}

/**
 * Log a catalog item or custom meal entry with:
 * - 04:00 KST logical date boundary (N-04, N-10)
 * - Strict 1 fried rice pack per logical day guard (N-03, N-04)
 * - Non-negative inventory deduction with exact `deductedUnits` recorded for exact undo (N-08, N-09)
 */
export function logMealEntry(
  params: {
    mealLogs: MealLogEntry[];
    inventory: InventoryState;
    itemOrId: string | FoodCatalogItem;
    timestampIso: string;
    slot?: MealSlot;
    id?: string;
  },
): LogMealResult {
  const item =
    typeof params.itemOrId === 'string'
      ? FOOD_CATALOG[params.itemOrId]
      : params.itemOrId;

  if (!item) {
    return {
      ok: false,
      reason: 'UNKNOWN_ITEM',
      inventory: params.inventory,
      mealLogs: params.mealLogs,
    };
  }

  const logicalDate = getLogicalDate(params.timestampIso);

  // Enforce 1 fried rice pack per logical day (N-03, N-04)
  if (item.category === 'fried_rice') {
    const alreadyLoggedFriedRice = params.mealLogs.some(
      (m) => m.logicalDate === logicalDate && m.category === 'fried_rice',
    );
    if (alreadyLoggedFriedRice) {
      return {
        ok: false,
        reason: 'DAILY_FRIED_RICE_LIMIT',
        inventory: params.inventory,
        mealLogs: params.mealLogs,
      };
    }
  }

  const nextInventory: InventoryState = { ...params.inventory };
  let deductedUnits = 0;
  let stockShortage = false;

  if (item.stockKey) {
    const requestedUnits =
      item.stockKey === 'whey_half_scoops' ? (item.halfScoops ?? 2) : 1;
    const available = nextInventory[item.stockKey];
    deductedUnits = Math.min(available, requestedUnits);
    stockShortage = available < requestedUnits;
    nextInventory[item.stockKey] = available - deductedUnits;
  }

  const entry: MealLogEntry = {
    id: params.id ?? `meal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestampIso: params.timestampIso,
    logicalDate,
    slot: params.slot ?? item.defaultSlot,
    itemId: item.id,
    name: item.name,
    category: item.category,
    kcal: item.kcal,
    carbsG: item.carbsG,
    proteinG: item.proteinG,
    fatG: item.fatG,
    sodiumMg: item.sodiumMg,
    isSaltyTrigger: Boolean(item.isSaltyTrigger),
    stockKey: item.stockKey,
    deductedUnits,
    stockShortage,
  };

  return {
    ok: true,
    entry,
    inventory: nextInventory,
    mealLogs: [...params.mealLogs, entry],
    stockShortage,
  };
}

/**
 * Undo the most recent meal log (or a specific log id), restoring exact `deductedUnits` (N-08, N-09).
 */
export function undoMealEntry(
  mealLogs: MealLogEntry[],
  inventory: InventoryState,
  targetLogId?: string,
): {
  undone: MealLogEntry | null;
  mealLogs: MealLogEntry[];
  inventory: InventoryState;
} {
  if (mealLogs.length === 0) {
    return { undone: null, mealLogs, inventory };
  }

  const idx =
    targetLogId !== undefined
      ? mealLogs.findIndex((m) => m.id === targetLogId)
      : mealLogs.length - 1;

  if (idx < 0) {
    return { undone: null, mealLogs, inventory };
  }

  const target = mealLogs[idx];
  const nextInventory: InventoryState = { ...inventory };
  if (target.stockKey && target.deductedUnits > 0) {
    nextInventory[target.stockKey] += target.deductedUnits;
  }

  const nextLogs = [...mealLogs.slice(0, idx), ...mealLogs.slice(idx + 1)];
  return {
    undone: target,
    mealLogs: nextLogs,
    inventory: nextInventory,
  };
}

/**
 * Compare swapping one fried rice flavor to another (N-05: 야채 -> 깍두기 = -65 kcal, Na +100, extraRiceG 45).
 */
export function compareFriedRiceSwap(
  fromFlavor: FriedRiceFlavor,
  toFlavor: FriedRiceFlavor,
): FriedRiceSwapResult {
  const from = FOOD_CATALOG[fromFlavor];
  const to = FOOD_CATALOG[toFlavor];
  const kcalDelta = round1(to.kcal - from.kcal);
  const carbsDelta = round1(to.carbsG - from.carbsG);
  const proteinDelta = round1(to.proteinG - from.proteinG);
  const fatDelta = round1(to.fatG - from.fatG);
  const sodiumDelta = (to.sodiumMg ?? 0) - (from.sodiumMg ?? 0);
  // 210g cooked rice ≈ 301 kcal => ~1.433 kcal/g -> -65 kcal ≈ +45g rice
  const extraRiceG = kcalDelta < 0 ? Math.round((-kcalDelta / 301) * 210) : 0;

  return {
    kcalDelta,
    carbsDelta,
    proteinDelta,
    fatDelta,
    sodiumDelta,
    extraRiceG,
  };
}

export function refillGundamdak27(inv: InventoryState): InventoryState {
  return {
    ...inv,
    fried_veg: inv.fried_veg + 4,
    fried_tuna: inv.fried_tuna + 4,
    fried_kkak: inv.fried_kkak + 4,
    chk_salt: inv.chk_salt + 3,
    chk_pepper: inv.chk_pepper + 3,
    chk_tandoori: inv.chk_tandoori + 3,
    chk_lamb: inv.chk_lamb + 3,
    chk_paprika: inv.chk_paprika + 3,
  };
}

export function refillWhey64(inv: InventoryState): InventoryState {
  return {
    ...inv,
    whey_half_scoops: inv.whey_half_scoops + 128,
  };
}
