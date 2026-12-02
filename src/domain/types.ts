export type MealSlot = 'breakfast' | 'lunch' | 'workout_snack' | 'dinner';

export type FoodCategory =
  | 'fried_rice'
  | 'chicken'
  | 'whey'
  | 'preset_meal'
  | 'eating_out'
  | 'custom';

export type FriedRiceFlavor = 'fried_veg' | 'fried_tuna' | 'fried_kkak';
export type ChickenFlavor =
  | 'chk_salt'
  | 'chk_pepper'
  | 'chk_tandoori'
  | 'chk_lamb'
  | 'chk_paprika';

export interface FoodCatalogItem {
  id: string;
  name: string;
  shortName: string;
  category: FoodCategory;
  defaultSlot: MealSlot;
  kcal: number;
  carbsG: number;
  proteinG: number;
  fatG: number;
  /** null means manufacturer DB had no confirmed sodium value — excluded from weekly average */
  sodiumMg: number | null;
  /** triggers 48~72h water retention flag on morning weight */
  isSaltyTrigger?: boolean;
  /** stock key deducted on log */
  stockKey?: FriedRiceFlavor | ChickenFlavor | 'whey_half_scoops';
  /** half-scoops deducted when stockKey === 'whey_half_scoops' (1.5 scoop = 3 half-scoops) */
  halfScoops?: number;
}

export interface MealLogEntry {
  id: string;
  timestampIso: string;
  logicalDate: string; // YYYY-MM-DD (04:00 KST boundary)
  slot: MealSlot;
  itemId: string;
  name: string;
  category: FoodCategory;
  kcal: number;
  carbsG: number;
  proteinG: number;
  fatG: number;
  sodiumMg: number | null;
  isSaltyTrigger: boolean;
  stockKey?: FriedRiceFlavor | ChickenFlavor | 'whey_half_scoops';
  /** exact units deducted from inventory (packs or half-scoops) so undo restores accurately */
  deductedUnits: number;
  stockShortage: boolean;
}

export interface InventoryState {
  fried_veg: number;
  fried_tuna: number;
  fried_kkak: number;
  chk_salt: number;
  chk_pepper: number;
  chk_tandoori: number;
  chk_lamb: number;
  chk_paprika: number;
  /** stored in integer half-scoops (64.0 scoops = 128) to avoid floating-point drift */
  whey_half_scoops: number;
}

export type ExerciseRuleType =
  | 'upper_compound_barbell'
  | 'upper_compound_machine'
  | 'isolation_or_db'
  | 'lower_compound';

export type ExerciseId =
  | 'bench'
  | 'lat_pulldown'
  | 'barbell_rdl'
  | 'db_rdl'
  | 'leg_press'
  | 'hip_bridge'
  | 'db_shoulder'
  | 'incline_db'
  | 'seated_row'
  | 'hip_thrust'
  | 'side_raise'
  | 'leg_curl';

export type WorkoutRoutineDay = 'A' | 'B';
export type SetFeeling = 'room_2plus' | 'just_right' | 'too_hard';

export interface ExerciseProgressState {
  id: ExerciseId;
  name: string;
  ruleType: ExerciseRuleType;
  weightKg: number;
  previousWeightKg: number | null;
  justIncreased: boolean;
  /** machine pin index for machine exercises (optional) */
  machinePin?: number;
  previousMachinePin?: number | null;
  /** increment for isolation/dumbbell (1 or 2 kg) */
  minIncrementKg: number;
  repMin: number;
  repMax: number;
  pendingSecondConfirm: boolean;
  hasEverUnlocked: boolean;
}

export interface WorkoutSessionLog {
  id: string;
  logicalDate: string;
  routine: WorkoutRoutineDay;
  weekNumber: number;
  kneePain: number; // 0~10
  finishedWithin60Min: boolean;
  nextDayKneeWorse: boolean;
  exercises: Array<{
    exerciseId: ExerciseId;
    weightKg: number;
    reps: number[];
    feeling: SetFeeling;
    formConsistent: boolean;
    substitutedTo?: string;
  }>;
}

export interface RunningState {
  currentMinutes: 20 | 25 | 30;
  consecutiveCleanSessions: number; // needs 2 consecutive weeks x 2 clean sessions
  walkTargetFrozenThisWeek: boolean;
  /** Monday YYYY-MM-DD of the week where +5 min takes effect & walking target is frozen */
  freezeWeekStart: string | null;
  logs: Array<{
    id: string;
    logicalDate: string;
    minutes: number;
    mode: 'zone2_run' | 'flat_walk' | 'indoor_cycle';
    painDuring: boolean;
    nextDayWorse: boolean;
  }>;
}

export interface KneeSafetyLog {
  logicalDate: string;
  pain: number; // 0~10
  redFlags: {
    severeSwelling: boolean;
    locking: boolean;
    givingWay: boolean;
    cannotBearWeight: boolean;
  };
}

export interface WeightEntry {
  logicalDate: string;
  weightKg: number;
  waterFlag: boolean;
}

export interface WeeklyCheckin {
  weekNumber: number;
  weekStartDate: string; // Monday YYYY-MM-DD
  waistCm: number | null;
  avgWalkSteps: number | null;
  leanBodyMassKg: number | null;
  bodyFatPct: number | null;
  relapseCount: number;
  openedSundayVault: boolean;
}

export interface UserProfile {
  heightCm: number | null;
  startWeightKg: number | null;
  startBodyFatPct: number | null;
  startLeanBodyMassKg: number | null;
  measurementMethod: string | null;
  baselineWalkSteps: number | null;
  initialWeights: {
    bench: number | null;
    lat_pulldown: number | null;
    leg_press: number | null;
  };
  startDate: string | null; // YYYY-MM-DD
}

export interface NutritionTargets {
  dailyKcal: number;
  weeklyKcal: number;
  carbsG: number;
  proteinG: number;
  fatG: number;
  sodiumGoalMg: number;
}

export interface AppState {
  schemaVersion: number;
  needsOnboarding: boolean;
  theme: 'light' | 'dark';
  profile: UserProfile;
  targets: NutritionTargets;
  inventory: InventoryState;
  mealLogs: MealLogEntry[];
  exercises: Record<ExerciseId, ExerciseProgressState>;
  workoutLogs: WorkoutSessionLog[];
  running: RunningState;
  kneeLogs: KneeSafetyLog[];
  weightLogs: WeightEntry[];
  weeklyCheckins: WeeklyCheckin[];
  walkGoalReachedWeek: number | null;
  currentWalkTargetSteps: number;
  currentWeekNumber: number;
  lastBackupAtIso: string | null;
  steadyWeeksCount: number; // 흔들림 기각 N주
}
