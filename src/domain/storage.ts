import { createInitialInventory } from './catalog';
import { computeWeek1RampWeight, createInitialExercises } from './workout';
import type {
  AppState,
  ExerciseId,
  ExerciseProgressState,
  InventoryState,
  NutritionTargets,
  UserProfile,
} from './types';

export const CURRENT_SCHEMA_VERSION = 2;
export const STORAGE_KEY = 'my1850_pocket_coach_state';

export function createDefaultTargets(): NutritionTargets {
  return {
    dailyKcal: 1850,
    weeklyKcal: 12950,
    carbsG: 195,
    proteinG: 140,
    fatG: 57,
    sodiumGoalMg: 2000,
  };
}

/**
 * Privacy-first initial state (S-03): ZERO personal stats hardcoded.
 */
export function createInitialState(): AppState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    needsOnboarding: true,
    theme: 'light',
    profile: {
      heightCm: null,
      startWeightKg: null,
      startBodyFatPct: null,
      startLeanBodyMassKg: null,
      measurementMethod: null,
      baselineWalkSteps: null,
      initialWeights: {
        bench: null,
        lat_pulldown: null,
        leg_press: null,
      },
      startDate: null,
    },
    targets: createDefaultTargets(),
    inventory: createInitialInventory(),
    mealLogs: [],
    exercises: createInitialExercises(),
    workoutLogs: [],
    running: {
      currentMinutes: 20,
      consecutiveCleanSessions: 0,
      walkTargetFrozenThisWeek: false,
      freezeWeekStart: null,
      logs: [],
    },
    kneeLogs: [],
    weightLogs: [],
    weeklyCheckins: [],
    walkGoalReachedWeek: null,
    currentWalkTargetSteps: 6000,
    currentWeekNumber: 1,
    lastBackupAtIso: null,
    steadyWeeksCount: 0,
  };
}

export function completeOnboarding(
  state: AppState,
  profileInput: UserProfile,
): AppState {
  const ffm =
    profileInput.startWeightKg !== null && profileInput.startBodyFatPct !== null
      ? Math.round(
          profileInput.startWeightKg * (1 - profileInput.startBodyFatPct / 100) * 10,
        ) / 10
      : profileInput.startLeanBodyMassKg;

  // Bounded 80~85% ramp-up via computeWeek1RampWeight (Astra P1 #5)
  const benchRamp =
    profileInput.initialWeights.bench !== null
      ? computeWeek1RampWeight(profileInput.initialWeights.bench, 2.5)
      : null;
  const latRamp =
    profileInput.initialWeights.lat_pulldown !== null
      ? computeWeek1RampWeight(profileInput.initialWeights.lat_pulldown, 1)
      : null;
  const legRamp =
    profileInput.initialWeights.leg_press !== null
      ? computeWeek1RampWeight(profileInput.initialWeights.leg_press, 5)
      : null;

  const walkStart = profileInput.baselineWalkSteps ?? 5000;

  return {
    ...state,
    needsOnboarding: false,
    profile: {
      ...profileInput,
      startLeanBodyMassKg: ffm,
    },
    currentWalkTargetSteps: Math.min(8000, walkStart + 1000),
    exercises: createInitialExercises({
      bench: benchRamp ?? profileInput.initialWeights.bench ?? undefined,
      lat_pulldown: latRamp ?? profileInput.initialWeights.lat_pulldown ?? undefined,
      leg_press: legRamp ?? profileInput.initialWeights.leg_press ?? undefined,
    }),
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isNonNegFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function isNonNegSafeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

function validateInventory(inv: unknown): boolean {
  if (!isPlainObject(inv)) return false;
  const keys: Array<keyof InventoryState> = [
    'fried_veg',
    'fried_tuna',
    'fried_kkak',
    'chk_salt',
    'chk_pepper',
    'chk_tandoori',
    'chk_lamb',
    'chk_paprika',
    'whey_half_scoops',
  ];
  return keys.every((k) => isNonNegSafeInt(inv[k]));
}

function validateTargets(t: unknown): boolean {
  if (!isPlainObject(t)) return false;
  return (
    isNonNegFinite(t.dailyKcal) &&
    isNonNegFinite(t.weeklyKcal) &&
    isNonNegFinite(t.carbsG) &&
    isNonNegFinite(t.proteinG) &&
    isNonNegFinite(t.fatG) &&
    isNonNegFinite(t.sodiumGoalMg)
  );
}

function validateMealLogs(arr: unknown): boolean {
  if (!Array.isArray(arr)) return false;
  return arr.every((item) => {
    if (!isPlainObject(item)) return false;
    return (
      typeof item.id === 'string' &&
      typeof item.logicalDate === 'string' &&
      typeof item.timestampIso === 'string' &&
      isNonNegFinite(item.kcal) &&
      isNonNegFinite(item.carbsG) &&
      isNonNegFinite(item.proteinG) &&
      isNonNegFinite(item.fatG) &&
      (item.sodiumMg === null || isNonNegFinite(item.sodiumMg)) &&
      isNonNegSafeInt(item.deductedUnits)
    );
  });
}

function validateWorkoutLogs(arr: unknown): boolean {
  if (!Array.isArray(arr)) return false;
  return arr.every((item) => {
    if (!isPlainObject(item)) return false;
    return (
      typeof item.id === 'string' &&
      typeof item.logicalDate === 'string' &&
      Array.isArray(item.exercises)
    );
  });
}

function validateWeightLogs(arr: unknown): boolean {
  if (!Array.isArray(arr)) return false;
  return arr.every((item) => {
    if (!isPlainObject(item)) return false;
    return (
      typeof item.logicalDate === 'string' &&
      isNonNegFinite(item.weightKg) &&
      typeof item.waterFlag === 'boolean'
    );
  });
}

function validateRunning(r: unknown): boolean {
  if (!isPlainObject(r)) return false;
  return (
    (r.currentMinutes === 20 || r.currentMinutes === 25 || r.currentMinutes === 30) &&
    isNonNegSafeInt(r.consecutiveCleanSessions) &&
    Array.isArray(r.logs)
  );
}

/**
 * Idempotent migration from older schemaVersion (v1 -> v2) with per-exercise field merge (S-01, Astra P0 #1).
 */
export function migrateState(raw: Record<string, unknown>): AppState {
  const base = createInitialState();
  const ver = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1;

  const rawExercises = isPlainObject(raw.exercises) ? raw.exercises : {};
  const mergedExercises = { ...base.exercises };
  for (const id of Object.keys(base.exercises) as ExerciseId[]) {
    const oldEx = rawExercises[id];
    if (isPlainObject(oldEx)) {
      mergedExercises[id] = {
        ...base.exercises[id],
        ...(oldEx as Partial<ExerciseProgressState>),
      };
    }
  }

  const migrated: AppState = {
    ...base,
    ...(raw as Partial<AppState>),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    profile: {
      ...base.profile,
      ...((isPlainObject(raw.profile) ? raw.profile : {}) as Partial<UserProfile>),
      initialWeights: {
        ...base.profile.initialWeights,
        ...((isPlainObject(raw.profile) && isPlainObject(raw.profile.initialWeights)
          ? raw.profile.initialWeights
          : {}) as Partial<UserProfile['initialWeights']>),
      },
    },
    targets: {
      ...base.targets,
      ...((isPlainObject(raw.targets) ? raw.targets : {}) as Partial<NutritionTargets>),
    },
    inventory: {
      ...base.inventory,
      ...((isPlainObject(raw.inventory) ? raw.inventory : {}) as Partial<InventoryState>),
    },
    running: {
      ...base.running,
      ...((isPlainObject(raw.running) ? raw.running : {}) as Partial<AppState['running']>),
      freezeWeekStart:
        isPlainObject(raw.running) && typeof raw.running.freezeWeekStart === 'string'
          ? raw.running.freezeWeekStart
          : null,
    },
    exercises: mergedExercises,
    mealLogs: Array.isArray(raw.mealLogs) ? (raw.mealLogs as AppState['mealLogs']) : [],
    workoutLogs: Array.isArray(raw.workoutLogs)
      ? (raw.workoutLogs as AppState['workoutLogs'])
      : [],
    kneeLogs: Array.isArray(raw.kneeLogs) ? (raw.kneeLogs as AppState['kneeLogs']) : [],
    weightLogs: Array.isArray(raw.weightLogs)
      ? (raw.weightLogs as AppState['weightLogs'])
      : [],
    weeklyCheckins: Array.isArray(raw.weeklyCheckins)
      ? (raw.weeklyCheckins as AppState['weeklyCheckins'])
      : [],
  };

  if (ver < 2) {
    if (typeof migrated.steadyWeeksCount !== 'number') {
      migrated.steadyWeeksCount = 0;
    }
    if (migrated.lastBackupAtIso === undefined) {
      migrated.lastBackupAtIso = null;
    }
  }

  return migrated;
}

export function exportBackupJson(state: AppState): string {
  return JSON.stringify(state, null, 2);
}

export type ImportBackupError =
  | 'PARSE_ERROR'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_SCHEMA';

export interface ImportBackupResult {
  ok: boolean;
  error?: ImportBackupError;
  state: AppState;
}

/**
 * Strictly validate BEFORE merging defaults so malformed elements (null in mealLogs, negative stock,
 * non-array weightLogs, Infinity) NEVER corrupt existing state (S-02, Astra P0 #1).
 */
export function importBackupJson(
  jsonText: string,
  currentState: AppState,
): ImportBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'PARSE_ERROR', state: currentState };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'INVALID_SCHEMA', state: currentState };
  }

  if (
    typeof parsed.schemaVersion !== 'number' ||
    !Number.isSafeInteger(parsed.schemaVersion) ||
    parsed.schemaVersion < 1
  ) {
    return { ok: false, error: 'INVALID_SCHEMA', state: currentState };
  }

  if (parsed.schemaVersion > CURRENT_SCHEMA_VERSION) {
    return { ok: false, error: 'UNSUPPORTED_VERSION', state: currentState };
  }

  // Strict structural & element validation before migration
  if (
    !isPlainObject(parsed.profile) ||
    !validateTargets(parsed.targets) ||
    !validateInventory(parsed.inventory) ||
    !validateMealLogs(parsed.mealLogs) ||
    !isPlainObject(parsed.exercises) ||
    !validateWorkoutLogs(parsed.workoutLogs) ||
    !validateRunning(parsed.running)
  ) {
    return { ok: false, error: 'INVALID_SCHEMA', state: currentState };
  }

  // Optional arrays in v1 must still be valid arrays if present (e.g. weightLogs:{} must fail!)
  if ('weightLogs' in parsed && !validateWeightLogs(parsed.weightLogs)) {
    return { ok: false, error: 'INVALID_SCHEMA', state: currentState };
  }
  if ('kneeLogs' in parsed && !Array.isArray(parsed.kneeLogs)) {
    return { ok: false, error: 'INVALID_SCHEMA', state: currentState };
  }
  if ('weeklyCheckins' in parsed && !Array.isArray(parsed.weeklyCheckins)) {
    return { ok: false, error: 'INVALID_SCHEMA', state: currentState };
  }

  const migrated = migrateState(parsed);
  return { ok: true, state: migrated };
}

export function loadStateFromStorage(storage?: Pick<Storage, 'getItem'>): AppState {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return createInitialState();
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const res = importBackupJson(raw, createInitialState());
    return res.ok ? res.state : createInitialState();
  } catch {
    return createInitialState();
  }
}

export function saveStateToStorage(
  state: AppState,
  storage?: Pick<Storage, 'setItem'>,
): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return false;
    store.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
