import { diffDaysYmd, getLogicalDate, isSundayLogical, normalizeKstIso } from './date';
import type { MealLogEntry, NutritionTargets, WeightEntry } from './types';

export interface SevenDayAverageResult {
  average: number | null;
  validCount: number;
  insufficientData: boolean;
}

export type TrendArrow = 'down' | 'flat' | 'up';

export interface VaultDisplayResult {
  mode: 'sealed' | 'openable';
  arrow: TrendArrow | null;
  /** undefined on weekday sealed mode so raw numbers stay hidden until Sunday (C-03) */
  average?: number | null;
  deltaFromLastWeek?: number | null;
  sealedCount: number;
}

export interface WeeklyCoachInput {
  weekNumber: number;
  currentTargets: NutritionTargets;
  /** week number when daily walk goal (7,000~8,000) was reached, or null if not yet */
  walkGoalReachedWeek: number | null;
  /** 2-week average weekly weight loss in kg/week (positive = losing weight) */
  twoWeekAvgLossPerWeek: number | null;
  /** last two individual weekly losses [week N-1, week N] in kg (positive = losing) */
  lastTwoWeeklyLosses: [number, number] | null;
  /** 4-week waist change in cm (negative = waist shrank, e.g. -0.5 or -1.0) */
  waistChange4wCm: number | null;
  /** whether reps improved at same weight in recent sessions */
  repsImprovedAtSameWeight: boolean;
  /** consecutive weeks with main lift weight drop */
  consecutiveLiftDropWeeks: number;
  /** number of relapse days in the current week */
  weeklyRelapseCount: number;
  // ===== 8-week withdrawal evaluation fields =====
  avg8WeekDailyProteinG?: number | null;
  followed3xProgression8w?: boolean;
  avg8WeekLossPerWeek?: number | null;
  /** consecutive weeks main lifts stalled or dropped (> 4 means 5+ weeks) */
  mainLiftStallWeeks?: number;
  /** LBM change in kg from baseline (negative = loss, e.g. -1.2) */
  lbmChangeKg?: number | null;
}

export interface WeeklyCoachVerdict {
  action: 'hold' | 'decrease_150' | 'increase_150' | 'switch_to_maintenance';
  nextKcalTarget: number;
  nextCarbsG: number;
  headline: string;
  reasons: [string, string];
  sleepCheck: boolean;
  macroFloorViolation: boolean;
  recommendPlannedGeneralMeals: boolean;
  switchToObservedMaintenance: boolean;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function kgToGrams(kg: number): number {
  return Math.round(kg * 1000);
}

/**
 * Determine if a morning weight jump (>= 500 g) within 72h (and logical days D+1..D+3)
 * of a salty trigger (참치볶음밥 or 외식/일반식) should be flagged as water retention (C-02, Astra P1 #7).
 */
export function evaluateWaterFlag(params: {
  logicalDate: string;
  /** optional exact ISO timestamp of morning measurement for strict <=72h check */
  measuredAtIso?: string;
  weightKg: number;
  prevNormalWeightKg: number | null;
  mealLogs: MealLogEntry[];
}): boolean {
  if (params.prevNormalWeightKg === null) return false;
  // Strict integer-gram comparison so 0.46 kg never rounds up to 0.5 kg (Astra P1 #7)
  const deltaGrams =
    kgToGrams(params.weightKg) - kgToGrams(params.prevNormalWeightKg);
  if (deltaGrams < 500) return false;

  const measuredMs = params.measuredAtIso
    ? Date.parse(normalizeKstIso(params.measuredAtIso))
    : null;

  const hasRecentSaltyTrigger = params.mealLogs.some((m) => {
    if (!m.isSaltyTrigger) return false;
    const daysDiff = diffDaysYmd(m.logicalDate, params.logicalDate);
    if (daysDiff < 1 || daysDiff > 3) return false;
    if (measuredMs !== null && Number.isFinite(measuredMs)) {
      const mealMs = Date.parse(normalizeKstIso(m.timestampIso));
      if (Number.isFinite(mealMs)) {
        const dt = measuredMs - mealMs;
        return dt > 0 && dt <= 72 * 60 * 60 * 1000;
      }
    }
    return true;
  });

  return hasRecentSaltyTrigger;
}

/**
 * Deduplicate weightLogs by logicalDate (latest entry wins per day) BEFORE applying
 * window/waterFlag/4-day checks so 4 weigh-ins on one day cannot fake 4 days (Astra P1 #6).
 */
export function deduplicateWeightLogsByDay(weightLogs: WeightEntry[]): WeightEntry[] {
  const byDay = new Map<string, WeightEntry>();
  for (const w of weightLogs) {
    byDay.set(w.logicalDate, w);
  }
  return [...byDay.values()].sort((a, b) => a.logicalDate.localeCompare(b.logicalDate));
}

/**
 * Compute 7-day moving average ending at `endLogicalDate` (inclusive, 7-day window).
 * Deduplicates by day first, excludes water-flagged days, requires >= 4 valid days (C-01, C-02, Astra P1 #6).
 */
export function computeSevenDayAverage(
  weightLogs: WeightEntry[],
  endLogicalDate: string,
): SevenDayAverageResult {
  const daily = deduplicateWeightLogsByDay(weightLogs);
  const valid = daily.filter((w) => {
    if (w.waterFlag) return false;
    const diff = diffDaysYmd(w.logicalDate, endLogicalDate);
    return diff >= 0 && diff <= 6;
  });

  if (valid.length < 4) {
    return {
      average: null,
      validCount: valid.length,
      insufficientData: true,
    };
  }

  const sum = valid.reduce((acc, w) => acc + w.weightKg, 0);
  return {
    average: round1(sum / valid.length),
    validCount: valid.length,
    insufficientData: false,
  };
}

/**
 * Weekday vault hides raw numbers and only shows trend arrow (flat within ±0.1 kg).
 * Sunday logical day (including Mon 03:30 KST) opens full numbers (C-03).
 */
export function getVaultDisplay(params: {
  nowIsoOrDate: Date | string;
  weightLogs: WeightEntry[];
  lastOpenedAverage: number | null;
}): VaultDisplayResult {
  const logicalDate = getLogicalDate(params.nowIsoOrDate);
  const sundayOpen = isSundayLogical(logicalDate);

  const daily = deduplicateWeightLogsByDay(params.weightLogs);
  const windowLogs = daily.filter((w) => {
    const diff = diffDaysYmd(w.logicalDate, logicalDate);
    return diff >= 0 && diff <= 6;
  });

  const avgResult = computeSevenDayAverage(daily, logicalDate);
  let arrow: TrendArrow | null = null;
  let delta: number | null = null;

  if (avgResult.average !== null && params.lastOpenedAverage !== null) {
    delta = round1(avgResult.average - params.lastOpenedAverage);
    const deltaG = kgToGrams(avgResult.average) - kgToGrams(params.lastOpenedAverage);
    if (Math.abs(deltaG) <= 100) {
      arrow = 'flat';
    } else if (deltaG < -100) {
      arrow = 'down';
    } else {
      arrow = 'up';
    }
  }

  if (!sundayOpen) {
    return {
      mode: 'sealed',
      arrow,
      sealedCount: windowLogs.length,
    };
  }

  return {
    mode: 'openable',
    arrow,
    average: avgResult.average,
    deltaFromLastWeek: delta,
    sealedCount: windowLogs.length,
  };
}

/**
 * Evaluate weekly coaching decision following strict priority rules (C-04 ~ C-10, Astra P1 #8).
 */
export function evaluateWeeklyCoaching(input: WeeklyCoachInput): WeeklyCoachVerdict {
  const { currentTargets } = input;
  const relapseWarn = input.weeklyRelapseCount >= 2;

  // 1. 8-week Popper withdrawal criterion (C-10)
  if (input.weekNumber >= 8) {
    const adherenceMet =
      (input.avg8WeekDailyProteinG ?? 0) >= 130 &&
      Boolean(input.followed3xProgression8w) &&
      kgToGrams(input.avg8WeekLossPerWeek ?? 0) >= 300;

    const liftStalledOver4w = (input.mainLiftStallWeeks ?? 0) > 4;
    const lbmDroppedOver1kg =
      input.lbmChangeKg !== null &&
      input.lbmChangeKg !== undefined &&
      kgToGrams(input.lbmChangeKg) < -1000;

    if (adherenceMet && (liftStalledOver4w || lbmDroppedOver1kg)) {
      const triggerText = liftStalledOver4w
        ? `주요 리프트가 ${input.mainLiftStallWeeks}주 정체·하락했습니다.`
        : `동일 조건 재측정에서 제지방이 ${Math.abs(input.lbmChangeKg!).toFixed(1)} kg 감소했습니다.`;
      return {
        action: 'switch_to_maintenance',
        nextKcalTarget: currentTargets.dailyKcal,
        nextCarbsG: currentTargets.carbsG,
        headline: '열량 적자를 종료하고 관찰된 유지열량으로 전환하세요',
        reasons: [
          `8주 철회 조건 충족: ${triggerText}`,
          '단백질·증량·감량 규칙을 모두 지켰으므로 이제 근성장을 우선합니다.',
        ],
        sleepCheck: true,
        macroFloorViolation: false,
        recommendPlannedGeneralMeals: relapseWarn,
        switchToObservedMaintenance: true,
      };
    }
  }

  // 2. Top-priority protection: +150 kcal (active from Week 3+; overrides plateau! C-08, Astra P1 #8)
  if (input.weekNumber >= 3) {
    const rapidLoss2w =
      input.lastTwoWeeklyLosses !== null &&
      kgToGrams(input.lastTwoWeeklyLosses[0]) > 600 &&
      kgToGrams(input.lastTwoWeeklyLosses[1]) > 600;
    const liftDrop2w = input.consecutiveLiftDropWeeks >= 2;

    if (rapidLoss2w || liftDrop2w) {
      const nextKcal = currentTargets.dailyKcal + 150;
      const nextCarbs = currentTargets.carbsG + 35;
      const why = liftDrop2w
        ? '주요 리프트 중량이 2주 연속 하락했습니다.'
        : '2주 연속 주당 0.6 kg을 초과해 너무 빠르게 감량됐습니다.';
      return {
        action: 'increase_150',
        nextKcalTarget: nextKcal,
        nextCarbsG: nextCarbs,
        headline: `근손실 방어: 하루 ${nextKcal.toLocaleString()} kcal (+150)로 올리세요`,
        reasons: [
          why,
          `탄수화물 +35 g(${nextCarbs} g) 보강과 함께 수면 7시간 확보를 점검하세요.`,
        ],
        sleepCheck: true,
        macroFloorViolation: false,
        recommendPlannedGeneralMeals: relapseWarn,
        switchToObservedMaintenance: false,
      };
    }
  }

  // 3. Weeks 1~3 fixed adaptation phase (C-04)
  if (input.weekNumber <= 3) {
    return {
      action: 'hold',
      nextKcalTarget: currentTargets.dailyKcal,
      nextCarbsG: currentTargets.carbsG,
      headline: `이번 주도 ${currentTargets.dailyKcal.toLocaleString()} kcal 유지하세요`,
      reasons: [
        `${input.weekNumber}주차 적응·관찰기(1~3주 고정)입니다.`,
        relapseWarn
          ? '이탈이 주 2회 이상 반복됐으니 굶지 말고 일반식 1~2끼를 주간 계획에 미리 넣으세요.'
          : '초기 수분 변동에 흔들리지 않고 루틴 정착에 집중합니다.',
      ],
      sleepCheck: false,
      macroFloorViolation: false,
      recommendPlannedGeneralMeals: relapseWarn,
      switchToObservedMaintenance: false,
    };
  }

  // 4. Relapse protection blocks further calorie cutting (C-09)
  if (relapseWarn) {
    return {
      action: 'hold',
      nextKcalTarget: currentTargets.dailyKcal,
      nextCarbsG: currentTargets.carbsG,
      headline: `열량을 줄이지 말고 일반식 1~2끼를 주간 계획에 미리 넣으세요`,
      reasons: [
        `이번 주 식단 이탈이 ${input.weeklyRelapseCount}회 반복됐습니다(굶기·추가 러닝 금지).`,
        `${currentTargets.dailyKcal.toLocaleString()} kcal를 유지하며 지속 가능한 구조를 먼저 잡습니다.`,
      ],
      sleepCheck: false,
      macroFloorViolation: false,
      recommendPlannedGeneralMeals: true,
      switchToObservedMaintenance: false,
    };
  }

  // 5. Week 4 progress checkpoint (C-05)
  if (
    input.weekNumber === 4 &&
    input.waistChange4wCm !== null &&
    input.waistChange4wCm < 0 &&
    input.repsImprovedAtSameWeight
  ) {
    return {
      action: 'hold',
      nextKcalTarget: currentTargets.dailyKcal,
      nextCarbsG: currentTargets.carbsG,
      headline: `이번 주도 ${currentTargets.dailyKcal.toLocaleString()} kcal 유지하세요`,
      reasons: [
        `4주차 점검: 허리 ${input.waistChange4wCm.toFixed(1)} cm 감소 & 같은 중량 반복수 증가.`,
        '체지방은 빠지고 근신경은 성장 중이므로 열량을 깎을 이유가 없습니다.',
      ],
      sleepCheck: false,
      macroFloorViolation: false,
      recommendPlannedGeneralMeals: false,
      switchToObservedMaintenance: false,
    };
  }

  // 6. Plateau check: active when (walkGoalReached + 2 weeks) OR Week 6 safety net (C-06, C-07, Astra P1 #8)
  const plateauActive =
    (input.walkGoalReachedWeek !== null &&
      input.weekNumber >= input.walkGoalReachedWeek + 2) ||
    input.weekNumber >= 6;

  if (plateauActive) {
    const lossBelowFloor =
      input.twoWeekAvgLossPerWeek !== null &&
      kgToGrams(input.twoWeekAvgLossPerWeek) < 200;
    // Must actually have a 4-week waist measurement showing < 1.0 cm shrinkage (Astra P1 #8)
    const waistUnchanged =
      input.waistChange4wCm !== null &&
      Math.round(input.waistChange4wCm * 10) > -10;

    if (lossBelowFloor && waistUnchanged) {
      const floorSafe =
        currentTargets.fatG >= 50 && currentTargets.proteinG >= 135;
      if (!floorSafe) {
        return {
          action: 'hold',
          nextKcalTarget: currentTargets.dailyKcal,
          nextCarbsG: currentTargets.carbsG,
          headline: `영양 하한 보호: ${currentTargets.dailyKcal.toLocaleString()} kcal 유지`,
          reasons: [
            '단백질(≥135 g) 또는 지방(≥50 g) 하한에 걸려 추가 감량을 보류합니다.',
            '식단 대신 일상 산책 걸음 수를 점검해 활동량으로 조정하세요.',
          ],
          sleepCheck: false,
          macroFloorViolation: true,
          recommendPlannedGeneralMeals: false,
          switchToObservedMaintenance: false,
        };
      }

      const nextKcal = currentTargets.dailyKcal - 150;
      const nextCarbs = Math.max(80, currentTargets.carbsG - 35);
      return {
        action: 'decrease_150',
        nextKcalTarget: nextKcal,
        nextCarbsG: nextCarbs,
        headline: `정체 감지: 하루 ${nextKcal.toLocaleString()} kcal (−150) 조정을 권장해요`,
        reasons: [
          `2주 평균 감량 ${input.twoWeekAvgLossPerWeek!.toFixed(2)} kg/주(<0.2) & 4주 허리 변화 1 cm 미만.`,
          `탄수화물만 −35 g(${nextCarbs} g) 줄이고 단백질 ${currentTargets.proteinG} g·지방 ${currentTargets.fatG} g은 지킵니다.`,
        ],
        sleepCheck: false,
        macroFloorViolation: false,
        recommendPlannedGeneralMeals: false,
        switchToObservedMaintenance: false,
      };
    }
  }

  return {
    action: 'hold',
    nextKcalTarget: currentTargets.dailyKcal,
    nextCarbsG: currentTargets.carbsG,
    headline: `이번 주도 ${currentTargets.dailyKcal.toLocaleString()} kcal 유지하세요`,
    reasons: [
      '계획된 감량·수행 범위 안에서 안정적으로 진행 중입니다.',
      '주요 리프트 하락 없이 단백질과 무릎 보호 기준만 꾸준히 지켜 주세요.',
    ],
    sleepCheck: false,
    macroFloorViolation: false,
    recommendPlannedGeneralMeals: false,
    switchToObservedMaintenance: false,
  };
}
