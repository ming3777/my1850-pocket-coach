import { addDaysYmd, diffDaysYmd, getWeekStartMonday } from './date';
import type {
  ExerciseId,
  ExerciseProgressState,
  KneeSafetyLog,
  RunningState,
  SetFeeling,
  WorkoutRoutineDay,
} from './types';

export interface PlannedExerciseItem {
  exerciseId: ExerciseId;
  displayName: string;
  sets: number;
  repMin: number;
  repMax: number;
  targetWeightKg: number;
  restSeconds: number;
  /** original exercise id if swapped for knee protection (e.g. 'leg_press') */
  substitutedFrom?: ExerciseId;
  /** optional note such as isometric wall-sit alternative */
  altNote?: string;
}

export interface WorkoutDayPlan {
  routine: WorkoutRoutineDay;
  weekNumber: number;
  totalSets: number;
  rirGuide: string;
  items: PlannedExerciseItem[];
  blueShieldBadge: boolean;
  medicalAlert: boolean;
  runningFallbackText: string | null;
  nextLowerVolumeMultiplier: number;
}

export interface ProgressionResult {
  nextState: ExerciseProgressState;
  increased: boolean;
  pinIncreased: boolean;
  firstPinUnlock: boolean;
  revertedToPrevious: boolean;
  pendingSecondConfirm: boolean;
  reason:
    | 'INCREASED'
    | 'PENDING_SECOND_CONFIRM'
    | 'NOT_ALL_SETS_AT_TOP'
    | 'RIR_OR_FORM_NOT_MET'
    | 'KNEE_UNSAFE'
    | 'REVERTED_TO_PREVIOUS'
    | 'BELOW_MIN_HOLD';
}

export const MAIN_LIFT_IDS: ExerciseId[] = [
  'bench',
  'incline_db',
  'lat_pulldown',
  'seated_row',
  'barbell_rdl',
  'hip_thrust',
  'leg_press',
];

/**
 * Compute Week-1 ramp-up starting weight strictly inside [80%, 85%] of prior limit (Astra P1 #5).
 * Returns null if no valid increment fits inside [0.80, 0.85].
 */
export function computeWeek1RampWeight(priorLimitKg: number, step = 2.5): number | null {
  if (!Number.isFinite(priorLimitKg) || priorLimitKg <= 0 || step <= 0) return null;
  const lo = Math.ceil((priorLimitKg * 0.8) / step);
  const hi = Math.floor((priorLimitKg * 0.85) / step);
  if (lo > hi) return null;
  const targetStep = Math.round((priorLimitKg * 0.825) / step);
  const clamped = Math.min(hi, Math.max(lo, targetStep));
  return Math.round(step * clamped * 100) / 100;
}

export function createInitialExercises(initialWeights?: {
  bench?: number | null;
  lat_pulldown?: number | null;
  leg_press?: number | null;
}): Record<ExerciseId, ExerciseProgressState> {
  const benchBase = initialWeights?.bench ?? 32.5;
  const latBase = initialWeights?.lat_pulldown ?? 27;
  const legBase = initialWeights?.leg_press ?? 65;

  return {
    bench: {
      id: 'bench',
      name: '벤치프레스',
      ruleType: 'upper_compound_barbell',
      weightKg: benchBase,
      previousWeightKg: null,
      justIncreased: false,
      minIncrementKg: 2.5,
      repMin: 8,
      repMax: 10,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    lat_pulldown: {
      id: 'lat_pulldown',
      name: '랫풀다운',
      ruleType: 'upper_compound_machine',
      weightKg: latBase,
      previousWeightKg: null,
      justIncreased: false,
      machinePin: 5,
      previousMachinePin: null,
      minIncrementKg: 2.5,
      repMin: 8,
      repMax: 12,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    barbell_rdl: {
      id: 'barbell_rdl',
      name: '바벨 RDL',
      ruleType: 'lower_compound',
      weightKg: 35,
      previousWeightKg: null,
      justIncreased: false,
      minIncrementKg: 2.5,
      repMin: 8,
      repMax: 10,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    db_rdl: {
      id: 'db_rdl',
      name: '덤벨 RDL',
      ruleType: 'isolation_or_db',
      weightKg: 10,
      previousWeightKg: null,
      justIncreased: false,
      minIncrementKg: 2,
      repMin: 8,
      repMax: 10,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    leg_press: {
      id: 'leg_press',
      name: '하이풋 레그프레스',
      ruleType: 'lower_compound',
      weightKg: legBase,
      previousWeightKg: null,
      justIncreased: false,
      minIncrementKg: 5,
      repMin: 10,
      repMax: 15,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    hip_bridge: {
      id: 'hip_bridge',
      name: '힙브리지 (맨몸·무릎 보호)',
      ruleType: 'isolation_or_db',
      weightKg: 0,
      previousWeightKg: null,
      justIncreased: false,
      minIncrementKg: 2.5,
      repMin: 12,
      repMax: 15,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    db_shoulder: {
      id: 'db_shoulder',
      name: '덤벨 숄더프레스',
      ruleType: 'isolation_or_db',
      weightKg: 8,
      previousWeightKg: null,
      justIncreased: false,
      minIncrementKg: 1,
      repMin: 10,
      repMax: 12,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    incline_db: {
      id: 'incline_db',
      name: '인클라인 덤벨프레스',
      ruleType: 'upper_compound_barbell', // 상체 복합 +2.5 kg (Astra P1 #4 정합)
      weightKg: 12,
      previousWeightKg: null,
      justIncreased: false,
      minIncrementKg: 2.5,
      repMin: 8,
      repMax: 12,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    seated_row: {
      id: 'seated_row',
      name: '시티드 케이블 로우',
      ruleType: 'upper_compound_machine',
      weightKg: 25,
      previousWeightKg: null,
      justIncreased: false,
      machinePin: 5,
      previousMachinePin: null,
      minIncrementKg: 2.5,
      repMin: 8,
      repMax: 12,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    hip_thrust: {
      id: 'hip_thrust',
      name: '힙쓰러스트',
      ruleType: 'lower_compound',
      weightKg: 50,
      previousWeightKg: null,
      justIncreased: false,
      minIncrementKg: 2.5,
      repMin: 10,
      repMax: 12,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    side_raise: {
      id: 'side_raise',
      name: '사이드 레터럴 레이즈',
      ruleType: 'isolation_or_db',
      weightKg: 5,
      previousWeightKg: null,
      justIncreased: false,
      minIncrementKg: 1,
      repMin: 12,
      repMax: 15,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
    leg_curl: {
      id: 'leg_curl',
      name: '라잉/시티드 레그컬',
      ruleType: 'isolation_or_db',
      weightKg: 20,
      previousWeightKg: null,
      justIncreased: false,
      machinePin: 4,
      previousMachinePin: null,
      minIncrementKg: 2.5,
      repMin: 10,
      repMax: 15,
      pendingSecondConfirm: false,
      hasEverUnlocked: false,
    },
  };
}

/**
 * Evaluate knee safety status: blueShieldBadge + medicalAlert (W-11, W-12, Astra P2 #10).
 * A painless log (pain < 3) resets the persistence window so stale months-old pain never lingers.
 */
export function evaluateKneeSafety(params: {
  todayPain: number;
  todayDate: string;
  redFlags?: Partial<KneeSafetyLog['redFlags']>;
  historyLogs: KneeSafetyLog[];
}): {
  blueShieldBadge: boolean;
  medicalAlert: boolean;
  nextLowerVolumeMultiplier: number;
  runningFallbackText: string | null;
} {
  const rf = params.redFlags;
  const hasRedFlag = Boolean(
    rf?.severeSwelling || rf?.locking || rf?.givingWay || rf?.cannotBearWeight,
  );
  const painAlert = params.todayPain >= 3;

  // Find the most recent painless log strictly before todayDate (Astra P2 #10)
  const priorPainlessDates = params.historyLogs
    .filter((l) => l.pain < 3 && l.logicalDate < params.todayDate)
    .map((l) => l.logicalDate)
    .sort();
  const lastPainlessDate =
    priorPainlessDates.length > 0
      ? priorPainlessDates[priorPainlessDates.length - 1]
      : null;

  const activeAlerts = params.historyLogs
    .filter(
      (l) =>
        l.pain >= 3 &&
        l.logicalDate <= params.todayDate &&
        (lastPainlessDate === null || l.logicalDate > lastPainlessDate),
    )
    .sort((a, b) => a.logicalDate.localeCompare(b.logicalDate));

  let persisted7Days = false;
  if (painAlert && activeAlerts.length > 0) {
    const earliest = activeAlerts[0].logicalDate;
    if (diffDaysYmd(earliest, params.todayDate) >= 7) {
      persisted7Days = true;
    }
  }

  const blueShieldBadge = painAlert || hasRedFlag;
  const medicalAlert = hasRedFlag || persisted7Days;

  return {
    blueShieldBadge,
    medicalAlert,
    nextLowerVolumeMultiplier: blueShieldBadge ? 0.5 : 1,
    runningFallbackText: blueShieldBadge
      ? '평지 걷기 또는 안장 높이 맞춘 실내 사이클'
      : null,
  };
}

const LOWER_BODY_IDS: ReadonlySet<ExerciseId> = new Set([
  'barbell_rdl',
  'db_rdl',
  'hip_thrust',
  'leg_press',
  'hip_bridge',
  'leg_curl',
]);

/**
 * Generate the A or B workout day plan obeying Week 1(10) -> Week 2(12) -> Week 3+(13) ramp-up
 * and knee 3+ substitutions with proper exerciseId & own load (W-01~03, W-11~12, Astra P0 #2).
 */
export function getWorkoutDayPlan(params: {
  routine: WorkoutRoutineDay;
  weekNumber: number;
  exercises: Record<ExerciseId, ExerciseProgressState>;
  canUpgradeTo13Sets: boolean;
  todayKneePain: number;
  todayDate: string;
  kneeRedFlags?: Partial<KneeSafetyLog['redFlags']>;
  kneeHistory: KneeSafetyLog[];
  reduceLowerVolumeHalf?: boolean;
}): WorkoutDayPlan {
  const knee = evaluateKneeSafety({
    todayPain: params.todayKneePain,
    todayDate: params.todayDate,
    redFlags: params.kneeRedFlags,
    historyLogs: params.kneeHistory,
  });

  const isWeek1 = params.weekNumber <= 1;
  const is13Sets =
    params.weekNumber >= 3 && params.canUpgradeTo13Sets && !knee.blueShieldBadge;

  const rirGuide = isWeek1
    ? '여유 3~4회 남기기 (적응기)'
    : is13Sets
      ? '여유 1~2회 남기기'
      : '여유 2~3회 남기기';

  const makeItem = (
    id: ExerciseId,
    sets: number,
    restSeconds: number,
    opts?: {
      overrideReps?: [number, number];
      substitutedFrom?: ExerciseId;
      altNote?: string;
    },
  ): PlannedExerciseItem => {
    const ex = params.exercises[id];
    const finalSets =
      params.reduceLowerVolumeHalf && LOWER_BODY_IDS.has(id)
        ? Math.max(1, Math.round(sets * 0.5))
        : sets;
    return {
      exerciseId: id,
      displayName: ex.name,
      sets: finalSets,
      repMin: opts?.overrideReps ? opts.overrideReps[0] : ex.repMin,
      repMax: opts?.overrideReps ? opts.overrideReps[1] : ex.repMax,
      targetWeightKg: ex.weightKg,
      restSeconds,
      substitutedFrom: opts?.substitutedFrom,
      altNote: opts?.altNote,
    };
  };

  let items: PlannedExerciseItem[];
  if (params.routine === 'A') {
    const legItem = knee.blueShieldBadge
      ? makeItem('hip_bridge', 2, 90, {
          overrideReps: [12, 15],
          substitutedFrom: 'leg_press',
        })
      : makeItem('leg_press', 2, 120);
    items = [
      makeItem('bench', isWeek1 ? 2 : 3, 120),
      makeItem('lat_pulldown', isWeek1 ? 2 : 3, 120),
      makeItem('barbell_rdl', is13Sets ? 3 : 2, 120),
      legItem,
      makeItem('db_shoulder', 2, 90),
    ];
  } else {
    const legItem = knee.blueShieldBadge
      ? makeItem('leg_curl', 2, 90, {
          overrideReps: [12, 15],
          substitutedFrom: 'leg_press',
          altNote: '대안: 등척성 월싯 30~45초 × 2~3세트',
        })
      : makeItem('leg_press', 2, 120);
    items = [
      makeItem('incline_db', isWeek1 ? 2 : 3, 120),
      makeItem('seated_row', isWeek1 ? 2 : 3, 120),
      makeItem('hip_thrust', is13Sets ? 3 : 2, 120),
      legItem,
      makeItem('side_raise', 2, 60),
    ];
  }

  const totalSets = items.reduce((acc, it) => acc + it.sets, 0);

  return {
    routine: params.routine,
    weekNumber: params.weekNumber,
    totalSets,
    rirGuide,
    items,
    blueShieldBadge: knee.blueShieldBadge,
    medicalAlert: knee.medicalAlert,
    runningFallbackText: knee.runningFallbackText,
    nextLowerVolumeMultiplier: knee.nextLowerVolumeMultiplier,
  };
}

/**
 * Evaluate exercise progression after completing a workout session (W-04 ~ W-10, Astra P1 #4).
 */
export function evaluateExerciseProgression(params: {
  exercise: ExerciseProgressState;
  reps: number[];
  /** optional planned set count to guard against incomplete sessions like [10] for 3 sets */
  plannedSets?: number;
  feeling: SetFeeling;
  formConsistent: boolean;
  kneePain: number;
  wasSubstituted?: boolean;
}): ProgressionResult {
  const {
    exercise,
    reps,
    plannedSets,
    feeling,
    formConsistent,
    kneePain,
    wasSubstituted,
  } = params;

  if (wasSubstituted) {
    return {
      nextState: { ...exercise, pendingSecondConfirm: false },
      increased: false,
      pinIncreased: false,
      firstPinUnlock: false,
      revertedToPrevious: false,
      pendingSecondConfirm: false,
      reason: 'KNEE_UNSAFE',
    };
  }

  // Check lower bound miss -> revert ONLY if immediately after an increase (W-10, Astra P1 #4 pin revert)
  const missedMin = reps.some((r) => r < exercise.repMin);
  if (missedMin) {
    if (exercise.justIncreased) {
      const hasPrevWeight = exercise.previousWeightKg !== null;
      const hasPrevPin =
        exercise.previousMachinePin !== undefined && exercise.previousMachinePin !== null;
      if (hasPrevWeight || hasPrevPin) {
        return {
          nextState: {
            ...exercise,
            weightKg: hasPrevWeight ? exercise.previousWeightKg! : exercise.weightKg,
            previousWeightKg: null,
            machinePin: hasPrevPin ? exercise.previousMachinePin! : exercise.machinePin,
            previousMachinePin: null,
            justIncreased: false,
            pendingSecondConfirm: false,
          },
          increased: false,
          pinIncreased: false,
          firstPinUnlock: false,
          revertedToPrevious: true,
          pendingSecondConfirm: false,
          reason: 'REVERTED_TO_PREVIOUS',
        };
      }
    }
    return {
      nextState: {
        ...exercise,
        justIncreased: false,
        pendingSecondConfirm: false,
      },
      increased: false,
      pinIncreased: false,
      firstPinUnlock: false,
      revertedToPrevious: false,
      pendingSecondConfirm: false,
      reason: 'BELOW_MIN_HOLD',
    };
  }

  if (exercise.ruleType === 'lower_compound' && kneePain >= 3) {
    return {
      nextState: {
        ...exercise,
        justIncreased: false,
        pendingSecondConfirm: false,
      },
      increased: false,
      pinIncreased: false,
      firstPinUnlock: false,
      revertedToPrevious: false,
      pendingSecondConfirm: false,
      reason: 'KNEE_UNSAFE',
    };
  }

  // Must complete all planned sets AND hit repMax on every set (W-04a, Astra P1 #4)
  const metSetCount = plannedSets === undefined || reps.length >= plannedSets;
  const allSetsAtTop =
    metSetCount && reps.length > 0 && reps.every((r) => r >= exercise.repMax);
  if (!allSetsAtTop) {
    return {
      nextState: {
        ...exercise,
        justIncreased: false,
        pendingSecondConfirm: false,
      },
      increased: false,
      pinIncreased: false,
      firstPinUnlock: false,
      revertedToPrevious: false,
      pendingSecondConfirm: false,
      reason: 'NOT_ALL_SETS_AT_TOP',
    };
  }

  if (feeling !== 'room_2plus' || !formConsistent) {
    return {
      nextState: {
        ...exercise,
        justIncreased: false,
        pendingSecondConfirm: false,
      },
      increased: false,
      pinIncreased: false,
      firstPinUnlock: false,
      revertedToPrevious: false,
      pendingSecondConfirm: false,
      reason: 'RIR_OR_FORM_NOT_MET',
    };
  }

  // Lower compound: 2 consecutive clean sessions (+5 kg ONLY for leg_press, +2.5 kg for RDL/hip_thrust)
  if (exercise.ruleType === 'lower_compound') {
    if (!exercise.pendingSecondConfirm) {
      return {
        nextState: {
          ...exercise,
          justIncreased: false,
          pendingSecondConfirm: true,
        },
        increased: false,
        pinIncreased: false,
        firstPinUnlock: false,
        revertedToPrevious: false,
        pendingSecondConfirm: true,
        reason: 'PENDING_SECOND_CONFIRM',
      };
    }

    const increment = exercise.id === 'leg_press' ? 5 : 2.5;
    const isFirstUnlock = !exercise.hasEverUnlocked;
    return {
      nextState: {
        ...exercise,
        previousWeightKg: exercise.weightKg,
        weightKg: exercise.weightKg + increment,
        justIncreased: true,
        pendingSecondConfirm: false,
        hasEverUnlocked: true,
      },
      increased: true,
      pinIncreased: false,
      firstPinUnlock: isFirstUnlock,
      revertedToPrevious: false,
      pendingSecondConfirm: false,
      reason: 'INCREASED',
    };
  }

  // Upper compound machine -> +1 pin only, preserving weightKg & saving previousMachinePin (Astra P1 #4)
  if (exercise.ruleType === 'upper_compound_machine') {
    const isFirstUnlock = !exercise.hasEverUnlocked;
    const curPin = exercise.machinePin ?? 1;
    return {
      nextState: {
        ...exercise,
        previousWeightKg: exercise.weightKg,
        previousMachinePin: curPin,
        machinePin: curPin + 1,
        justIncreased: true,
        pendingSecondConfirm: false,
        hasEverUnlocked: true,
      },
      increased: true,
      pinIncreased: true,
      firstPinUnlock: isFirstUnlock,
      revertedToPrevious: false,
      pendingSecondConfirm: false,
      reason: 'INCREASED',
    };
  }

  // Upper compound barbell (bench & incline_db) -> +2.5 kg immediately (W-05, Astra P1 #4)
  if (exercise.ruleType === 'upper_compound_barbell') {
    const isFirstUnlock = !exercise.hasEverUnlocked;
    return {
      nextState: {
        ...exercise,
        previousWeightKg: exercise.weightKg,
        weightKg: exercise.weightKg + 2.5,
        justIncreased: true,
        pendingSecondConfirm: false,
        hasEverUnlocked: true,
      },
      increased: true,
      pinIncreased: false,
      firstPinUnlock: isFirstUnlock,
      revertedToPrevious: false,
      pendingSecondConfirm: false,
      reason: 'INCREASED',
    };
  }

  // Isolation / Dumbbell -> minimal increment (+1 or +2 kg, or machine pin +1 without changing kg)
  const isFirstUnlock = !exercise.hasEverUnlocked;
  const isMachineIsolation = exercise.machinePin !== undefined;
  if (isMachineIsolation) {
    const curPin = exercise.machinePin ?? 1;
    return {
      nextState: {
        ...exercise,
        previousWeightKg: exercise.weightKg,
        previousMachinePin: curPin,
        machinePin: curPin + 1,
        justIncreased: true,
        pendingSecondConfirm: false,
        hasEverUnlocked: true,
      },
      increased: true,
      pinIncreased: true,
      firstPinUnlock: isFirstUnlock,
      revertedToPrevious: false,
      pendingSecondConfirm: false,
      reason: 'INCREASED',
    };
  }

  return {
    nextState: {
      ...exercise,
      previousWeightKg: exercise.weightKg,
      weightKg: exercise.weightKg + exercise.minIncrementKg,
      justIncreased: true,
      pendingSecondConfirm: false,
      hasEverUnlocked: true,
    },
    increased: true,
    pinIncreased: false,
    firstPinUnlock: isFirstUnlock,
    revertedToPrevious: false,
    pendingSecondConfirm: false,
    reason: 'INCREASED',
  };
}

/**
 * Helper to check if walk target is frozen for a given logical date (Astra P1 #3).
 */
export function isWalkTargetFrozenForDate(
  running: RunningState,
  logicalDate: string,
): boolean {
  if (!running.freezeWeekStart) return false;
  return getWeekStartMonday(logicalDate) === running.freezeWeekStart;
}

/**
 * Evaluate running progression 20 -> 25 -> 30 min (W-13, Astra P1 #3).
 * Requires 2 consecutive logical weeks each having >= 2 clean Zone 2 sessions at currentMinutes
 * (no pain during & no next-day worsening). Same-week 4 sessions will NOT prematurely step up.
 * Sets freezeWeekStart = next week Monday so walk target stays frozen for the entire step-up week.
 */
export function recordRunningSession(
  running: RunningState,
  session: {
    id?: string;
    logicalDate: string;
    minutes: number;
    mode: 'zone2_run' | 'flat_walk' | 'indoor_cycle';
    painDuring: boolean;
    nextDayWorse: boolean;
  },
): RunningState {
  const newLog = {
    id: session.id ?? `run_${Date.now()}`,
    logicalDate: session.logicalDate,
    minutes: session.minutes,
    mode: session.mode,
    painDuring: session.painDuring,
    nextDayWorse: session.nextDayWorse,
  };

  const nextLogs = [...running.logs, newLog];

  // Any pain or next-day worse resets streak & clears freeze
  if (session.painDuring || session.nextDayWorse || session.mode !== 'zone2_run') {
    return {
      currentMinutes: running.currentMinutes,
      consecutiveCleanSessions: 0,
      walkTargetFrozenThisWeek: false,
      freezeWeekStart: null,
      logs: nextLogs,
    };
  }

  const curWeekStart = getWeekStartMonday(session.logicalDate);
  const prevWeekStart = addDaysYmd(curWeekStart, -7);

  // Already at 30 min cap: keep 30 min, no new freeze week (W-13c)
  if (running.currentMinutes >= 30) {
    return {
      currentMinutes: 30,
      consecutiveCleanSessions: running.consecutiveCleanSessions + 1,
      walkTargetFrozenThisWeek: false,
      freezeWeekStart: null,
      logs: nextLogs,
    };
  }

  // Gather all logs in [prevWeekStart .. curWeekStart+6] at currentMinutes
  const twoWeekLogs = nextLogs.filter(
    (l) => l.logicalDate >= prevWeekStart && l.logicalDate <= addDaysYmd(curWeekStart, 6),
  );
  const anyPainInTwoWeeks = twoWeekLogs.some((l) => l.painDuring || l.nextDayWorse);

  const prevWeekClean = twoWeekLogs.filter(
    (l) =>
      getWeekStartMonday(l.logicalDate) === prevWeekStart &&
      l.mode === 'zone2_run' &&
      l.minutes >= running.currentMinutes &&
      !l.painDuring &&
      !l.nextDayWorse,
  ).length;

  const curWeekClean = twoWeekLogs.filter(
    (l) =>
      getWeekStartMonday(l.logicalDate) === curWeekStart &&
      l.mode === 'zone2_run' &&
      l.minutes >= running.currentMinutes &&
      !l.painDuring &&
      !l.nextDayWorse,
  ).length;

  const nextStreak = running.consecutiveCleanSessions + 1;

  if (!anyPainInTwoWeeks && prevWeekClean >= 2 && curWeekClean >= 2) {
    const nextMin: 20 | 25 | 30 = running.currentMinutes === 20 ? 25 : 30;
    const effectiveFreezeWeek = addDaysYmd(curWeekStart, 7);
    return {
      currentMinutes: nextMin,
      consecutiveCleanSessions: 0,
      walkTargetFrozenThisWeek: true,
      freezeWeekStart: effectiveFreezeWeek,
      logs: nextLogs,
    };
  }

  return {
    currentMinutes: running.currentMinutes,
    consecutiveCleanSessions: nextStreak,
    walkTargetFrozenThisWeek: isWalkTargetFrozenForDate(running, session.logicalDate),
    freezeWeekStart: running.freezeWeekStart,
    logs: nextLogs,
  };
}
