import { describe, expect, it } from 'vitest';
import {
  createInitialInventory,
  FOOD_CATALOG,
  getTotalFriedRiceStock,
  getWheyScoops,
} from './catalog';
import {
  computeSevenDayAverage,
  evaluateWaterFlag,
  evaluateWeeklyCoaching,
  getVaultDisplay,
} from './coaching';
import { getLogicalDate, getWeekStartMonday } from './date';
import {
  compareFriedRiceSwap,
  getDailyNutritionSummary,
  getWeeklyNutritionSummary,
  logMealEntry,
  undoMealEntry,
} from './nutrition';
import {
  completeOnboarding,
  createDefaultTargets,
  createInitialState,
  CURRENT_SCHEMA_VERSION,
  exportBackupJson,
  importBackupJson,
  migrateState,
} from './storage';
import type { FoodCatalogItem, MealLogEntry, RunningState, WeightEntry } from './types';
import {
  computeWeek1RampWeight,
  createInitialExercises,
  evaluateExerciseProgression,
  evaluateKneeSafety,
  getWorkoutDayPlan,
  isWalkTargetFrozenForDate,
  recordRunningSession,
} from './workout';

const TARGETS = createDefaultTargets();

describe('1. 식단 · 재고 · 카운트다운 (N-01 ~ N-10)', () => {
  it('N-01: 일 목표 1,850에서 아침→점심→운동전후→저녁 체크 시 남은 열량 차감 및 음수 유지', () => {
    const inv = createInitialInventory();
    let logs: MealLogEntry[] = [];
    const ts = '2026-12-01T08:00:00+09:00';
    const customMeals: FoodCatalogItem[] = [
      { id: 'c1', name: '아침', shortName: '아침', category: 'custom', defaultSlot: 'breakfast', kcal: 407, carbsG: 12.5, proteinG: 25.5, fatG: 28.3, sodiumMg: 210 },
      { id: 'c2', name: '점심', shortName: '점심', category: 'custom', defaultSlot: 'lunch', kcal: 464, carbsG: 74, proteinG: 29.7, fatG: 5.5, sodiumMg: 820 },
      { id: 'c3', name: '운동전후', shortName: '간식', category: 'custom', defaultSlot: 'workout_snack', kcal: 279, carbsG: 27.5, proteinG: 37, fatG: 2.3, sodiumMg: 160 },
      { id: 'c4', name: '저녁', shortName: '저녁', category: 'custom', defaultSlot: 'dinner', kcal: 702, carbsG: 81.5, proteinG: 47, fatG: 20.9, sodiumMg: 310 },
    ];
    const expectedRem = [1443, 979, 700, -2];
    customMeals.forEach((meal, i) => {
      const r = logMealEntry({ mealLogs: logs, inventory: inv, itemOrId: meal, timestampIso: ts });
      logs = r.mealLogs;
      const summary = getDailyNutritionSummary(logs, '2026-12-01', TARGETS);
      expect(summary.remainingKcal).toBe(expectedRem[i]);
    });
  });

  it('N-02: 주간 예산 12,950 경계값 (1,840 / 1,850 / 1,860)', () => {
    const baseLogs: MealLogEntry[] = [];
    const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
    // Note: week of 2026-12-01 (Tue) starts Mon 2026-11-30 ~ Sun 2026-12-06
    const weekDays = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
    void days;
    weekDays.forEach((d, idx) => {
      baseLogs.push({
        id: `d_${idx}`,
        timestampIso: `${d}T12:00:00+09:00`,
        logicalDate: d,
        slot: 'lunch',
        itemId: 'x',
        name: 'day',
        category: 'custom',
        kcal: 1850,
        carbsG: 195,
        proteinG: 140,
        fatG: 57,
        sodiumMg: 1500,
        isSaltyTrigger: false,
        deductedUnits: 0,
        stockShortage: false,
      });
    });

    const cases: Array<[number, number, boolean]> = [
      [1840, 10, true],
      [1850, 0, true],
      [1860, -10, false],
    ];
    for (const [day7Kcal, expRem, expSafe] of cases) {
      const logs = [
        ...baseLogs,
        { ...baseLogs[0], id: 'd7', logicalDate: '2026-12-06', kcal: day7Kcal },
      ];
      const w = getWeeklyNutritionSummary(logs, '2026-12-06', TARGETS);
      expect(w.weeklyRemaining).toBe(expRem);
      expect(w.weeklySafe).toBe(expSafe);
    }
  });

  it('N-03: 같은 논리일 볶음밥 하루 1팩 가드 및 재고·영양 불변', () => {
    let inv = createInitialInventory();
    let logs: MealLogEntry[] = [];
    const r1 = logMealEntry({ mealLogs: logs, inventory: inv, itemOrId: 'fried_veg', timestampIso: '2026-12-01T12:00:00+09:00' });
    expect(r1.ok).toBe(true);
    inv = r1.inventory;
    logs = r1.mealLogs;
    expect(getTotalFriedRiceStock(inv)).toBe(11);
    expect(inv.fried_veg).toBe(3);

    const r2 = logMealEntry({ mealLogs: logs, inventory: inv, itemOrId: 'fried_kkak', timestampIso: '2026-12-01T19:00:00+09:00' });
    expect(r2.ok).toBe(false);
    expect(r2.reason).toBe('DAILY_FRIED_RICE_LIMIT');
    expect(getTotalFriedRiceStock(r2.inventory)).toBe(11);
    expect(r2.inventory.fried_kkak).toBe(4);
    const s = getDailyNutritionSummary(r2.mealLogs, '2026-12-01', TARGETS);
    expect(s.consumedKcal).toBe(460);
    expect(s.knownSodiumMg).toBe(800);
    expect(s.todayFriedRiceCount).toBe(1);
  });

  it('N-04: 04:00 경계 볶음밥 하루 1팩 가드 (03:30 차단 / 04:00 허용)', () => {
    const inv = createInitialInventory();
    const r1 = logMealEntry({ mealLogs: [], inventory: inv, itemOrId: 'fried_veg', timestampIso: '2026-12-01T23:00:00+09:00' });
    const r2 = logMealEntry({ mealLogs: r1.mealLogs, inventory: r1.inventory, itemOrId: 'fried_kkak', timestampIso: '2026-12-02T03:30:00+09:00' });
    expect(r2.ok).toBe(false);
    expect(getTotalFriedRiceStock(r2.inventory)).toBe(11);

    const r3 = logMealEntry({ mealLogs: r2.mealLogs, inventory: r2.inventory, itemOrId: 'fried_kkak', timestampIso: '2026-12-02T04:00:00+09:00' });
    expect(r3.ok).toBe(true);
    expect(r3.entry?.logicalDate).toBe('2026-12-02');
    expect(getTotalFriedRiceStock(r3.inventory)).toBe(10);
  });

  it('N-05: 야채 → 깍두기 맛 교체 델타 및 밥 +45g 여유', () => {
    const swap = compareFriedRiceSwap('fried_veg', 'fried_kkak');
    expect(swap.kcalDelta).toBe(-65);
    expect(swap.carbsDelta).toBe(-14);
    expect(swap.proteinDelta).toBe(1);
    expect(swap.fatDelta).toBe(-1.5);
    expect(swap.sodiumDelta).toBe(100);
    expect(swap.extraRiceG).toBe(45);
  });

  it('N-06: 나트륨 미표기 3종 합산 제외 & 주평균 4380/7 = 625.7 mg/일', () => {
    let inv = createInitialInventory();
    let logs: MealLogEntry[] = [];
    const items: Array<[string, string]> = [
      ['fried_veg', '2026-11-30T12:00:00+09:00'],
      ['fried_tuna', '2026-12-01T12:00:00+09:00'],
      ['fried_kkak', '2026-12-02T12:00:00+09:00'],
      ['fried_kkak', '2026-12-03T12:00:00+09:00'],
      ['chk_salt', '2026-11-30T19:00:00+09:00'],
      ['chk_paprika', '2026-12-01T19:00:00+09:00'],
      ['chk_pepper', '2026-12-02T19:00:00+09:00'],
      ['chk_tandoori', '2026-12-03T19:00:00+09:00'],
      ['chk_lamb', '2026-12-04T19:00:00+09:00'],
    ];
    for (const [id, ts] of items) {
      const r = logMealEntry({ mealLogs: logs, inventory: inv, itemOrId: id, timestampIso: ts });
      expect(r.ok).toBe(true);
      logs = r.mealLogs;
      inv = r.inventory;
    }
    const w = getWeeklyNutritionSummary(logs, '2026-12-03', TARGETS);
    expect(w.knownSodiumMg).toBe(4380);
    expect(w.unknownSodiumPacks).toBe(3);
    expect(w.knownSodiumDailyAvg).toBe(625.7);
  });

  it('N-07: 리치초코 스쿱 0.5 단위 무오차 차감 및 주말 +1스쿱 배지', () => {
    let inv = createInitialInventory();
    let logs: MealLogEntry[] = [];
    const mon = logMealEntry({ mealLogs: logs, inventory: inv, itemOrId: 'whey_1_5', timestampIso: '2026-11-30T18:00:00+09:00' });
    logs = mon.mealLogs;
    inv = mon.inventory;
    expect(getWheyScoops(inv)).toBe(62.5);
    const monS = getDailyNutritionSummary(logs, '2026-11-30', TARGETS);
    expect(monS.consumedKcal).toBe(210);
    expect(monS.proteinG).toBe(37.5);
    expect(monS.carbsG).toBe(4.5);
    expect(monS.fatG).toBe(4.5);
    expect(monS.knownSodiumMg).toBe(240);

    const sat1 = logMealEntry({ mealLogs: logs, inventory: inv, itemOrId: 'whey_1_5', timestampIso: '2026-12-05T15:00:00+09:00' });
    expect(getWheyScoops(sat1.inventory)).toBe(61.0);
    const sat2 = logMealEntry({ mealLogs: sat1.mealLogs, inventory: sat1.inventory, itemOrId: 'whey_1_0', timestampIso: '2026-12-05T21:00:00+09:00' });
    expect(getWheyScoops(sat2.inventory)).toBe(60.0);
    const satS = getDailyNutritionSummary(sat2.mealLogs, '2026-12-05', TARGETS);
    expect(satS.consumedKcal).toBe(350);
    expect(satS.proteinG).toBe(62.5);
    expect(satS.carbsG).toBe(7.5);
    expect(satS.fatG).toBe(7.5);
    expect(satS.knownSodiumMg).toBe(400);
    expect(satS.weekendExtraScoopBadge).toBe(true);
  });

  it('N-08: undo 복원 (스쿱 / 빈 기록 무동작 / 볶음밥 가드 해제)', () => {
    const inv0 = createInitialInventory();
    const r1 = logMealEntry({ mealLogs: [], inventory: inv0, itemOrId: 'whey_1_5', timestampIso: '2026-12-01T18:00:00+09:00' });
    const u1 = undoMealEntry(r1.mealLogs, r1.inventory);
    expect(getWheyScoops(u1.inventory)).toBe(64.0);
    expect(getDailyNutritionSummary(u1.mealLogs, '2026-12-01', TARGETS).consumedKcal).toBe(0);

    const uEmpty = undoMealEntry(u1.mealLogs, u1.inventory);
    expect(uEmpty.undone).toBeNull();
    expect(getWheyScoops(uEmpty.inventory)).toBe(64.0);

    const f1 = logMealEntry({ mealLogs: [], inventory: inv0, itemOrId: 'fried_veg', timestampIso: '2026-12-01T12:00:00+09:00' });
    const uf = undoMealEntry(f1.mealLogs, f1.inventory);
    expect(uf.inventory.fried_veg).toBe(4);
    const fAgain = logMealEntry({ mealLogs: uf.mealLogs, inventory: uf.inventory, itemOrId: 'fried_kkak', timestampIso: '2026-12-01T13:00:00+09:00' });
    expect(fAgain.ok).toBe(true);
  });

  it('N-09: 재고 1.0에서 1.5스쿱 기록 시 0 하한 방어 및 undo 시 정확히 1.0 복원', () => {
    const invLow = { ...createInitialInventory(), whey_half_scoops: 2 }; // 1.0 scoop
    const r = logMealEntry({ mealLogs: [], inventory: invLow, itemOrId: 'whey_1_5', timestampIso: '2026-12-01T18:00:00+09:00' });
    expect(r.ok).toBe(true);
    expect(getWheyScoops(r.inventory)).toBe(0);
    expect(r.entry?.deductedUnits).toBe(2); // 1.0 scoop = 2 half-scoops
    expect(r.entry?.kcal).toBe(210);
    expect(r.stockShortage).toBe(true);

    const u = undoMealEntry(r.mealLogs, r.inventory);
    expect(getWheyScoops(u.inventory)).toBe(1.0);

    const invZero = { ...createInitialInventory(), whey_half_scoops: 0 };
    const rZero = logMealEntry({ mealLogs: [], inventory: invZero, itemOrId: 'whey_1_0', timestampIso: '2026-12-01T19:00:00+09:00' });
    expect(getWheyScoops(rZero.inventory)).toBe(0);
  });

  it('N-10: 새벽 04:00 KST 논리일 및 주 경계 정확성', () => {
    expect(getLogicalDate('2026-12-03T03:59:59+09:00')).toBe('2026-12-02');
    expect(getLogicalDate('2026-12-03T04:00:00+09:00')).toBe('2026-12-03');
    const monEarly = getLogicalDate('2026-12-07T03:59:00+09:00');
    const monNormal = getLogicalDate('2026-12-07T04:00:00+09:00');
    expect(monEarly).toBe('2026-12-06');
    expect(getWeekStartMonday(monEarly)).toBe('2026-11-30');
    expect(monNormal).toBe('2026-12-07');
    expect(getWeekStartMonday(monNormal)).toBe('2026-12-07');
  });
});

describe('2. 웨이트 · 증량 · 무릎 · 러닝/산책 (W-01 ~ W-13)', () => {
  it('W-01: 1주차 A/B 전 종목 2세트 = 회당 10세트, 초기 중량 80~85% 램프업', () => {
    const ramped = computeWeek1RampWeight(40, 2.5);
    expect(ramped).toBeGreaterThanOrEqual(32);
    expect(ramped).toBeLessThanOrEqual(34);
    const ex = createInitialExercises({ bench: ramped, lat_pulldown: 27, leg_press: 65 });
    const planA = getWorkoutDayPlan({ routine: 'A', weekNumber: 1, exercises: ex, canUpgradeTo13Sets: false, todayKneePain: 0, todayDate: '2026-12-01', kneeHistory: [] });
    const planB = getWorkoutDayPlan({ routine: 'B', weekNumber: 1, exercises: ex, canUpgradeTo13Sets: false, todayKneePain: 0, todayDate: '2026-12-03', kneeHistory: [] });
    expect(planA.totalSets).toBe(10);
    expect(planB.totalSets).toBe(10);
    expect(planA.items.every((i) => i.sets === 2)).toBe(true);
    expect(planA.rirGuide).toContain('3~4');
  });

  it('W-02 & W-03: 2주차 12세트, 3주차 조건 미충족 시 12세트 유지, 충족 시 RDL/힙쓰러스트만 3세트→13세트', () => {
    const ex = createInitialExercises();
    const w2A = getWorkoutDayPlan({ routine: 'A', weekNumber: 2, exercises: ex, canUpgradeTo13Sets: true, todayKneePain: 0, todayDate: '2026-12-08', kneeHistory: [] });
    const w2B = getWorkoutDayPlan({ routine: 'B', weekNumber: 2, exercises: ex, canUpgradeTo13Sets: true, todayKneePain: 0, todayDate: '2026-12-10', kneeHistory: [] });
    expect(w2A.totalSets).toBe(12);
    expect(w2B.totalSets).toBe(12);

    const w3No = getWorkoutDayPlan({ routine: 'A', weekNumber: 3, exercises: ex, canUpgradeTo13Sets: false, todayKneePain: 0, todayDate: '2026-12-15', kneeHistory: [] });
    expect(w3No.totalSets).toBe(12);

    const w3A = getWorkoutDayPlan({ routine: 'A', weekNumber: 3, exercises: ex, canUpgradeTo13Sets: true, todayKneePain: 0, todayDate: '2026-12-15', kneeHistory: [] });
    const w3B = getWorkoutDayPlan({ routine: 'B', weekNumber: 3, exercises: ex, canUpgradeTo13Sets: true, todayKneePain: 0, todayDate: '2026-12-17', kneeHistory: [] });
    expect(w3A.totalSets).toBe(13);
    expect(w3A.items.find((i) => i.exerciseId === 'barbell_rdl')?.sets).toBe(3);
    expect(w3B.totalSets).toBe(13);
    expect(w3B.items.find((i) => i.exerciseId === 'hip_thrust')?.sets).toBe(3);
  });

  it('W-04: 전 세트 상한 미달 또는 RIR<2 시 증량 거부', () => {
    const bench = { ...createInitialExercises().bench, weightKg: 32.5 };
    const r1 = evaluateExerciseProgression({ exercise: bench, reps: [10, 10, 9], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(r1.increased).toBe(false);
    expect(r1.reason).toBe('NOT_ALL_SETS_AT_TOP');
    expect(r1.nextState.weightKg).toBe(32.5);

    const r2 = evaluateExerciseProgression({ exercise: bench, reps: [10, 10, 10], feeling: 'just_right', formConsistent: true, kneePain: 0 });
    expect(r2.increased).toBe(false);
    expect(r2.nextState.weightKg).toBe(32.5);
  });

  it('W-05: 상체 복합 1회 증량 (+2.5kg, 첫 증량 firstPinUnlock:true / 머신 핀 +1칸)', () => {
    const bench = { ...createInitialExercises().bench, weightKg: 32.5 };
    const r1 = evaluateExerciseProgression({ exercise: bench, reps: [10, 10, 10], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(r1.increased).toBe(true);
    expect(r1.nextState.weightKg).toBe(35);
    expect(r1.firstPinUnlock).toBe(true);
    expect(r1.pendingSecondConfirm).toBe(false);

    const r2 = evaluateExerciseProgression({ exercise: r1.nextState, reps: [10, 10, 10], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(r2.nextState.weightKg).toBe(37.5);
    expect(r2.firstPinUnlock).toBe(false);

    const lat = createInitialExercises().lat_pulldown;
    const rLat = evaluateExerciseProgression({ exercise: lat, reps: [12, 12, 12], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(rLat.pinIncreased).toBe(true);
    expect(rLat.nextState.machinePin).toBe((lat.machinePin ?? 5) + 1);
  });

  it('W-06: 고립·덤벨 최소 증량 폭 (+1 / +2 / 머신 핀+1, pending 없음)', () => {
    const sr1 = { ...createInitialExercises().side_raise, weightKg: 6, minIncrementKg: 1 };
    const r1 = evaluateExerciseProgression({ exercise: sr1, reps: [15, 15], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(r1.nextState.weightKg).toBe(7);

    const sr2 = { ...sr1, minIncrementKg: 2 };
    const r2 = evaluateExerciseProgression({ exercise: sr2, reps: [15, 15], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(r2.nextState.weightKg).toBe(8);

    const dbRdl = createInitialExercises().db_rdl;
    const rDb = evaluateExerciseProgression({ exercise: dbRdl, reps: [10, 10], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(rDb.increased).toBe(true);
    expect(rDb.pendingSecondConfirm).toBe(false);

    const lc = createInitialExercises().leg_curl;
    const rLc = evaluateExerciseProgression({ exercise: lc, reps: [15, 15], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(rLc.pinIncreased).toBe(true);
    expect(rLc.nextState.machinePin).toBe((lc.machinePin ?? 4) + 1);
  });

  it('W-07 ~ W-09: 하체 복합 연속 2회 확인 (레그프레스 +5, RDL/힙쓰러스트 +2.5, 실패·무릎3+·대체 시 리셋)', () => {
    const leg = { ...createInitialExercises().leg_press, weightKg: 70 };
    const s1 = evaluateExerciseProgression({ exercise: leg, reps: [15, 15], feeling: 'room_2plus', formConsistent: true, kneePain: 1 });
    expect(s1.increased).toBe(false);
    expect(s1.pendingSecondConfirm).toBe(true);
    expect(s1.nextState.weightKg).toBe(70);

    const s2 = evaluateExerciseProgression({ exercise: s1.nextState, reps: [15, 15], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(s2.increased).toBe(true);
    expect(s2.nextState.weightKg).toBe(75);
    expect(s2.pendingSecondConfirm).toBe(false);

    // RDL +2.5, Hip thrust +2.5
    const rdlPending = { ...createInitialExercises().barbell_rdl, weightKg: 40, pendingSecondConfirm: true };
    const rRdl = evaluateExerciseProgression({ exercise: rdlPending, reps: [10, 10], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(rRdl.nextState.weightKg).toBe(42.5);

    const htPending = { ...createInitialExercises().hip_thrust, weightKg: 60, pendingSecondConfirm: true };
    const rHt = evaluateExerciseProgression({ exercise: htPending, reps: [12, 12], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(rHt.nextState.weightKg).toBe(62.5);

    // W-09 resets
    const failReps = evaluateExerciseProgression({ exercise: s1.nextState, reps: [15, 14], feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(failReps.nextState.pendingSecondConfirm).toBe(false);

    const failKnee = evaluateExerciseProgression({ exercise: s1.nextState, reps: [15, 15], feeling: 'room_2plus', formConsistent: true, kneePain: 3 });
    expect(failKnee.nextState.pendingSecondConfirm).toBe(false);

    const failSub = evaluateExerciseProgression({ exercise: s1.nextState, reps: [15, 15], feeling: 'room_2plus', formConsistent: true, kneePain: 3, wasSubstituted: true });
    expect(failSub.nextState.pendingSecondConfirm).toBe(false);
  });

  it('W-10: 증량 직후 하한 미달 시 이전 중량 복귀, 일반 세션 하한 미달은 유지', () => {
    const benchUp = { ...createInitialExercises().bench, weightKg: 35, previousWeightKg: 32.5, justIncreased: true };
    const rB = evaluateExerciseProgression({ exercise: benchUp, reps: [9, 8, 7], feeling: 'too_hard', formConsistent: true, kneePain: 0 });
    expect(rB.revertedToPrevious).toBe(true);
    expect(rB.nextState.weightKg).toBe(32.5);

    const legUp = { ...createInitialExercises().leg_press, weightKg: 75, previousWeightKg: 70, justIncreased: true };
    const rL = evaluateExerciseProgression({ exercise: legUp, reps: [12, 9], feeling: 'too_hard', formConsistent: true, kneePain: 0 });
    expect(rL.revertedToPrevious).toBe(true);
    expect(rL.nextState.weightKg).toBe(70);

    const normal = { ...createInitialExercises().bench, weightKg: 35, previousWeightKg: 32.5, justIncreased: false };
    const rN = evaluateExerciseProgression({ exercise: normal, reps: [9, 8, 7], feeling: 'too_hard', formConsistent: true, kneePain: 0 });
    expect(rN.revertedToPrevious).toBe(false);
    expect(rN.nextState.weightKg).toBe(35);
  });

  it('W-11 & W-12: 무릎 3+ 대체·자체 중량·볼륨 50%·파란 배지 우선, 7일 지속/레드플래그 시 진료 경고', () => {
    const ex = createInitialExercises({ leg_press: 70 });
    const pA = getWorkoutDayPlan({ routine: 'A', weekNumber: 2, exercises: ex, canUpgradeTo13Sets: false, todayKneePain: 3, todayDate: '2026-12-01', kneeHistory: [] });
    const subA = pA.items.find((i) => i.substitutedFrom === 'leg_press');
    expect(subA?.exerciseId).toBe('hip_bridge');
    expect(subA?.targetWeightKg).toBe(0); // never 70kg!
    expect(pA.blueShieldBadge).toBe(true);
    expect(pA.medicalAlert).toBe(false);
    expect(pA.nextLowerVolumeMultiplier).toBe(0.5);
    expect(pA.runningFallbackText).toContain('평지 걷기');

    const pB = getWorkoutDayPlan({ routine: 'B', weekNumber: 2, exercises: ex, canUpgradeTo13Sets: false, todayKneePain: 3, todayDate: '2026-12-03', kneeHistory: [] });
    const subB = pB.items.find((i) => i.substitutedFrom === 'leg_press');
    expect(subB?.exerciseId).toBe('leg_curl');
    expect(subB?.targetWeightKg).toBe(20);
    expect(subB?.altNote).toContain('월싯');

    const day7 = evaluateKneeSafety({
      todayPain: 3,
      todayDate: '2026-12-08',
      historyLogs: [{ logicalDate: '2026-12-01', pain: 3, redFlags: { severeSwelling: false, locking: false, givingWay: false, cannotBearWeight: false } }],
    });
    expect(day7.blueShieldBadge).toBe(true);
    expect(day7.medicalAlert).toBe(true);

    const redFlag = evaluateKneeSafety({
      todayPain: 2,
      todayDate: '2026-12-01',
      redFlags: { cannotBearWeight: true },
      historyLogs: [],
    });
    expect(redFlag.blueShieldBadge).toBe(true);
    expect(redFlag.medicalAlert).toBe(true);
  });

  it('W-13: 러닝 20→25→30분 연속 2주(각 주 2회) 무통 증량 & 증량 주간 전체 산책 동결', () => {
    let run: RunningState = { currentMinutes: 20, consecutiveCleanSessions: 0, walkTargetFrozenThisWeek: false, freezeWeekStart: null, logs: [] };
    // Week 1 (Mon 11-30): Tue 12-01, Sat 12-05
    run = recordRunningSession(run, { logicalDate: '2026-12-01', minutes: 20, mode: 'zone2_run', painDuring: false, nextDayWorse: false });
    run = recordRunningSession(run, { logicalDate: '2026-12-05', minutes: 20, mode: 'zone2_run', painDuring: false, nextDayWorse: false });
    expect(run.currentMinutes).toBe(20);
    expect(run.walkTargetFrozenThisWeek).toBe(false);

    // Week 2 (Mon 12-07): Tue 12-08 (3rd), Sat 12-12 (4th -> step up to 25 & freeze week of Mon 12-14)
    run = recordRunningSession(run, { logicalDate: '2026-12-08', minutes: 20, mode: 'zone2_run', painDuring: false, nextDayWorse: false });
    expect(run.currentMinutes).toBe(20);
    run = recordRunningSession(run, { logicalDate: '2026-12-12', minutes: 20, mode: 'zone2_run', painDuring: false, nextDayWorse: false });
    expect(run.currentMinutes).toBe(25);
    expect(run.walkTargetFrozenThisWeek).toBe(true);
    expect(run.freezeWeekStart).toBe('2026-12-14');
    expect(isWalkTargetFrozenForDate(run, '2026-12-15')).toBe(true);
    expect(isWalkTargetFrozenForDate(run, '2026-12-21')).toBe(false);

    // Pain resets streak
    const painRun = recordRunningSession({ currentMinutes: 20, consecutiveCleanSessions: 3, walkTargetFrozenThisWeek: false, freezeWeekStart: null, logs: [] }, {
      logicalDate: '2026-12-12', minutes: 20, mode: 'zone2_run', painDuring: false, nextDayWorse: true,
    });
    expect(painRun.currentMinutes).toBe(20);
    expect(painRun.consecutiveCleanSessions).toBe(0);
    expect(painRun.walkTargetFrozenThisWeek).toBe(false);

    // Cap at 30 min
    const capRun = recordRunningSession({ currentMinutes: 30, consecutiveCleanSessions: 3, walkTargetFrozenThisWeek: false, freezeWeekStart: null, logs: [] }, {
      logicalDate: '2026-12-26', minutes: 30, mode: 'zone2_run', painDuring: false, nextDayWorse: false,
    });
    expect(capRun.currentMinutes).toBe(30);
    expect(capRun.walkTargetFrozenThisWeek).toBe(false);
    expect(capRun.freezeWeekStart).toBeNull();
  });
});

describe('3. 체중 금고 · 주간 코칭 (C-01 ~ C-10)', () => {
  it('C-01: 7일 이동평균 (7개=70.7 / 3개=insufficientData / 4개=유효 평균)', () => {
    const seven: WeightEntry[] = [
      { logicalDate: '2026-11-30', weightKg: 71.0, waterFlag: false },
      { logicalDate: '2026-12-01', weightKg: 70.8, waterFlag: false },
      { logicalDate: '2026-12-02', weightKg: 70.9, waterFlag: false },
      { logicalDate: '2026-12-03', weightKg: 70.6, waterFlag: false },
      { logicalDate: '2026-12-04', weightKg: 70.7, waterFlag: false },
      { logicalDate: '2026-12-05', weightKg: 70.5, waterFlag: false },
      { logicalDate: '2026-12-06', weightKg: 70.4, waterFlag: false },
    ];
    expect(computeSevenDayAverage(seven, '2026-12-06').average).toBe(70.7);
    expect(computeSevenDayAverage(seven.slice(0, 3), '2026-12-06')).toMatchObject({ average: null, insufficientData: true });
    const four = computeSevenDayAverage(seven.slice(0, 4), '2026-12-06');
    expect(four.insufficientData).toBe(false);
    expect(four.average).toBe(70.8);
  });

  it('C-02: 참치볶음밥 뒤 72시간 내 +0.5kg 이상 급등 waterFlag 및 7일 평균 제외', () => {
    const r = logMealEntry({ mealLogs: [], inventory: createInitialInventory(), itemOrId: 'fried_tuna', timestampIso: '2026-12-01T12:00:00+09:00' });
    expect(evaluateWaterFlag({ logicalDate: '2026-12-02', weightKg: 71.0, prevNormalWeightKg: 70.5, mealLogs: r.mealLogs })).toBe(true);
    expect(evaluateWaterFlag({ logicalDate: '2026-12-04', weightKg: 71.0, prevNormalWeightKg: 70.5, mealLogs: r.mealLogs })).toBe(true);
    expect(evaluateWaterFlag({ logicalDate: '2026-12-02', weightKg: 70.9, prevNormalWeightKg: 70.5, mealLogs: r.mealLogs })).toBe(false);
    expect(evaluateWaterFlag({ logicalDate: '2026-12-05', weightKg: 71.0, prevNormalWeightKg: 70.5, mealLogs: r.mealLogs })).toBe(false);
  });

  it('C-03: 평일 금고 화살표만(숫자 undefined) / 일요일·월요일 03:30 개봉 허용', () => {
    const mkLogsWed = (w: number): WeightEntry[] => [
      { logicalDate: '2026-11-29', weightKg: w, waterFlag: false },
      { logicalDate: '2026-11-30', weightKg: w, waterFlag: false },
      { logicalDate: '2026-12-01', weightKg: w, waterFlag: false },
      { logicalDate: '2026-12-02', weightKg: w, waterFlag: false },
    ];
    const mkLogsSun = (w: number): WeightEntry[] => [
      { logicalDate: '2026-12-01', weightKg: w, waterFlag: false },
      { logicalDate: '2026-12-02', weightKg: w, waterFlag: false },
      { logicalDate: '2026-12-03', weightKg: w, waterFlag: false },
      { logicalDate: '2026-12-06', weightKg: w, waterFlag: false },
    ];
    const wedDown = getVaultDisplay({ nowIsoOrDate: '2026-12-02T10:00:00+09:00', weightLogs: mkLogsWed(70.3), lastOpenedAverage: 70.7 });
    expect(wedDown.mode).toBe('sealed');
    expect(wedDown.arrow).toBe('down');
    expect(wedDown.average).toBeUndefined();

    const wedFlat = getVaultDisplay({ nowIsoOrDate: '2026-12-02T10:00:00+09:00', weightLogs: mkLogsWed(70.7), lastOpenedAverage: 70.7 });
    expect(wedFlat.arrow).toBe('flat');

    const wedUp = getVaultDisplay({ nowIsoOrDate: '2026-12-02T10:00:00+09:00', weightLogs: mkLogsWed(71.2), lastOpenedAverage: 70.7 });
    expect(wedUp.arrow).toBe('up');

    const sun = getVaultDisplay({ nowIsoOrDate: '2026-12-06T22:00:00+09:00', weightLogs: mkLogsSun(70.3), lastOpenedAverage: 70.7 });
    expect(sun.mode).toBe('openable');
    expect(sun.average).toBe(70.3);

    const monEarly = getVaultDisplay({ nowIsoOrDate: '2026-12-07T03:30:00+09:00', weightLogs: mkLogsSun(70.3), lastOpenedAverage: 70.7 });
    expect(monEarly.mode).toBe('openable');
    expect(monEarly.average).toBe(70.3);
  });

  it('C-04 ~ C-07: 1~3주 고정, 4주 진행 유지, 산책 도달+2주 & 6주 안전판 정체 −150 kcal + 하한 보호', () => {
    // C-04
    const w2 = evaluateWeeklyCoaching({
      weekNumber: 2, currentTargets: TARGETS, walkGoalReachedWeek: null, twoWeekAvgLossPerWeek: 0.05,
      lastTwoWeeklyLosses: [0.05, 0.05], waistChange4wCm: 0, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(w2.action).toBe('hold');
    expect(w2.nextKcalTarget).toBe(1850);

    // C-05
    const w4 = evaluateWeeklyCoaching({
      weekNumber: 4, currentTargets: TARGETS, walkGoalReachedWeek: null, twoWeekAvgLossPerWeek: 0.15,
      lastTwoWeeklyLosses: [0.15, 0.15], waistChange4wCm: -0.5, repsImprovedAtSameWeight: true, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(w4.action).toBe('hold');

    // C-06a & C-06b
    const c6a = evaluateWeeklyCoaching({
      weekNumber: 4, currentTargets: TARGETS, walkGoalReachedWeek: 3, twoWeekAvgLossPerWeek: 0.15,
      lastTwoWeeklyLosses: [0.15, 0.15], waistChange4wCm: -0.5, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(c6a.action).toBe('hold');

    const c6b = evaluateWeeklyCoaching({
      weekNumber: 5, currentTargets: TARGETS, walkGoalReachedWeek: 3, twoWeekAvgLossPerWeek: 0.15,
      lastTwoWeeklyLosses: [0.15, 0.15], waistChange4wCm: -0.5, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(c6b.action).toBe('decrease_150');
    expect(c6b.nextKcalTarget).toBe(1700);
    expect(c6b.nextCarbsG).toBe(160);

    // Macro floor violation check
    const c6Floor = evaluateWeeklyCoaching({
      weekNumber: 5, currentTargets: { ...TARGETS, fatG: 48 }, walkGoalReachedWeek: 3, twoWeekAvgLossPerWeek: 0.15,
      lastTwoWeeklyLosses: [0.15, 0.15], waistChange4wCm: -0.5, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(c6Floor.action).toBe('hold');
    expect(c6Floor.macroFloorViolation).toBe(true);

    // C-07: 6-week safety net
    const c7a = evaluateWeeklyCoaching({
      weekNumber: 5, currentTargets: TARGETS, walkGoalReachedWeek: null, twoWeekAvgLossPerWeek: 0.15,
      lastTwoWeeklyLosses: [0.15, 0.15], waistChange4wCm: -0.5, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(c7a.action).toBe('hold');

    const c7b = evaluateWeeklyCoaching({
      weekNumber: 6, currentTargets: TARGETS, walkGoalReachedWeek: null, twoWeekAvgLossPerWeek: 0.15,
      lastTwoWeeklyLosses: [0.15, 0.15], waistChange4wCm: -0.5, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(c7b.action).toBe('decrease_150');
    expect(c7b.nextKcalTarget).toBe(1700);

    const c7c = evaluateWeeklyCoaching({ ...{ weekNumber: 6, currentTargets: TARGETS, walkGoalReachedWeek: null, twoWeekAvgLossPerWeek: 0.20, lastTwoWeeklyLosses: [0.20, 0.20], waistChange4wCm: -0.5, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0 } });
    expect(c7c.action).toBe('hold');

    const c7d = evaluateWeeklyCoaching({ weekNumber: 6, currentTargets: TARGETS, walkGoalReachedWeek: null, twoWeekAvgLossPerWeek: 0.15, lastTwoWeeklyLosses: [0.15, 0.15], waistChange4wCm: -1.0, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0 });
    expect(c7d.action).toBe('hold');
  });

  it('C-08 & C-09: 최우선 +150 방어(정체 우선) & 주 2회+ 이탈 일반식 선편성·삭감 차단', () => {
    const c8a = evaluateWeeklyCoaching({
      weekNumber: 6, currentTargets: TARGETS, walkGoalReachedWeek: 3, twoWeekAvgLossPerWeek: 0.675,
      lastTwoWeeklyLosses: [0.70, 0.65], waistChange4wCm: -1.5, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(c8a.action).toBe('increase_150');
    expect(c8a.nextKcalTarget).toBe(2000);
    expect(c8a.nextCarbsG).toBe(230);
    expect(c8a.sleepCheck).toBe(true);

    const c8b = evaluateWeeklyCoaching({
      weekNumber: 6, currentTargets: TARGETS, walkGoalReachedWeek: 3, twoWeekAvgLossPerWeek: 0.65,
      lastTwoWeeklyLosses: [0.60, 0.70], waistChange4wCm: -1.5, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(c8b.action).toBe('hold');

    const c8c = evaluateWeeklyCoaching({
      weekNumber: 6, currentTargets: TARGETS, walkGoalReachedWeek: 3, twoWeekAvgLossPerWeek: 0.10,
      lastTwoWeeklyLosses: [0.10, 0.10], waistChange4wCm: 0, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 2, weeklyRelapseCount: 0,
    });
    expect(c8c.action).toBe('increase_150');

    const c8d = evaluateWeeklyCoaching({
      weekNumber: 6, currentTargets: TARGETS, walkGoalReachedWeek: 3, twoWeekAvgLossPerWeek: 0.30,
      lastTwoWeeklyLosses: [0.30, 0.30], waistChange4wCm: -1.0, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 1, weeklyRelapseCount: 0,
    });
    expect(c8d.action).toBe('hold');

    const c9 = evaluateWeeklyCoaching({
      weekNumber: 6, currentTargets: TARGETS, walkGoalReachedWeek: 3, twoWeekAvgLossPerWeek: 0.10,
      lastTwoWeeklyLosses: [0.10, 0.10], waistChange4wCm: 0, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 2,
    });
    expect(c9.action).toBe('hold');
    expect(c9.recommendPlannedGeneralMeals).toBe(true);
  });

  it('C-10: 8주 철회 조건 경계값 (5주 정체 / 제지방 -1.2 / -1.0 / 4주 / 감량 0.25 / 7주차)', () => {
    const base8 = {
      weekNumber: 8, currentTargets: TARGETS, walkGoalReachedWeek: 3, twoWeekAvgLossPerWeek: 0.35,
      lastTwoWeeklyLosses: [0.35, 0.35] as [number, number], waistChange4wCm: -1.0, repsImprovedAtSameWeight: false,
      consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
      avg8WeekDailyProteinG: 138, followed3xProgression8w: true, avg8WeekLossPerWeek: 0.35,
    };
    expect(evaluateWeeklyCoaching({ ...base8, mainLiftStallWeeks: 5 }).switchToObservedMaintenance).toBe(true);
    expect(evaluateWeeklyCoaching({ ...base8, lbmChangeKg: -1.2 }).switchToObservedMaintenance).toBe(true);
    expect(evaluateWeeklyCoaching({ ...base8, lbmChangeKg: -1.0 }).switchToObservedMaintenance).toBe(false);
    expect(evaluateWeeklyCoaching({ ...base8, mainLiftStallWeeks: 4 }).switchToObservedMaintenance).toBe(false);
    expect(evaluateWeeklyCoaching({ ...base8, mainLiftStallWeeks: 5, avg8WeekLossPerWeek: 0.25 }).switchToObservedMaintenance).toBe(false);
    expect(evaluateWeeklyCoaching({ ...base8, weekNumber: 7, mainLiftStallWeeks: 5 }).switchToObservedMaintenance).toBe(false);
  });
});

describe('4. 저장소 스키마 · 마이그레이션 · 프라이버시 (S-01 ~ S-03)', () => {
  it('S-01: v1 → v2 0손실 마이그레이션 및 멱등성', () => {
    const v1Raw: Record<string, unknown> = {
      schemaVersion: 1,
      needsOnboarding: false,
      profile: { heightCm: 175, startWeightKg: 75, startBodyFatPct: 20, startLeanBodyMassKg: 60, measurementMethod: '인바디', baselineWalkSteps: 5000, initialWeights: { bench: 40, lat_pulldown: 30, leg_press: 80 }, startDate: '2026-11-01' },
      targets: TARGETS,
      inventory: { ...createInitialInventory(), fried_veg: 2, whey_half_scoops: 100 },
      mealLogs: Array.from({ length: 30 }, (_, i) => ({
        id: `m_${i}`, timestampIso: '2026-11-15T12:00:00+09:00', logicalDate: '2026-11-15', slot: 'lunch',
        itemId: 'fried_veg', name: '야채', category: 'fried_rice', kcal: 460, carbsG: 73, proteinG: 28, fatG: 6, sodiumMg: 800,
        isSaltyTrigger: false, deductedUnits: 1, stockShortage: false,
      })),
      exercises: createInitialExercises(),
      workoutLogs: Array.from({ length: 12 }, (_, i) => ({
        id: `w_${i}`, logicalDate: '2026-11-15', routine: 'A', weekNumber: 1, kneePain: 0, finishedWithin60Min: true, nextDayKneeWorse: false, exercises: [],
      })),
      running: { currentMinutes: 25, consecutiveCleanSessions: 2, walkTargetFrozenThisWeek: false, logs: [] },
    };

    const m1 = migrateState(v1Raw);
    expect(m1.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(m1.mealLogs).toHaveLength(30);
    expect(m1.workoutLogs).toHaveLength(12);
    expect(m1.inventory.fried_veg).toBe(2);
    expect(m1.inventory.whey_half_scoops).toBe(100);

    const m2 = migrateState(m1 as unknown as Record<string, unknown>);
    expect(m2).toEqual(m1);
  });

  it('S-02: 깨진 JSON / 미지원 버전 / 스키마 누락 시 무손상 에러 반환 + 정상 라운드트립', () => {
    const cur = createInitialState();
    const badJson = importBackupJson('{"schemaVersion":2,"logs":[', cur);
    expect(badJson.ok).toBe(false);
    expect(badJson.error).toBe('PARSE_ERROR');
    expect(badJson.state).toBe(cur);

    const futureVer = importBackupJson(JSON.stringify({ ...cur, schemaVersion: CURRENT_SCHEMA_VERSION + 1 }), cur);
    expect(futureVer.ok).toBe(false);
    expect(futureVer.error).toBe('UNSUPPORTED_VERSION');
    expect(futureVer.state).toBe(cur);

    const missingKey = importBackupJson(JSON.stringify({ schemaVersion: 2 }), cur);
    expect(missingKey.ok).toBe(false);
    expect(missingKey.error).toBe('INVALID_SCHEMA');
    expect(missingKey.state).toBe(cur);

    const exported = exportBackupJson(cur);
    const reimported = importBackupJson(exported, cur);
    expect(reimported.ok).toBe(true);
    expect(reimported.state).toEqual(cur);
  });

  it('S-03: 첫 실행 개인 수치 전부 null + needsOnboarding:true → 온보딩 완료 후 false', () => {
    const init = createInitialState();
    expect(init.needsOnboarding).toBe(true);
    expect(init.profile.heightCm).toBeNull();
    expect(init.profile.startWeightKg).toBeNull();
    expect(init.profile.startBodyFatPct).toBeNull();
    expect(init.profile.baselineWalkSteps).toBeNull();
    expect(init.profile.initialWeights.bench).toBeNull();
    expect(init.profile.initialWeights.lat_pulldown).toBeNull();
    expect(init.profile.initialWeights.leg_press).toBeNull();
    expect(FOOD_CATALOG.chk_salt.proteinG).toBe(23); // product DB intact

    const done = completeOnboarding(init, {
      heightCm: 175,
      startWeightKg: 75,
      startBodyFatPct: 20,
      startLeanBodyMassKg: null,
      measurementMethod: '인바디',
      baselineWalkSteps: 5000,
      initialWeights: { bench: 40, lat_pulldown: 32, leg_press: 80 },
      startDate: '2026-12-02',
    });
    expect(done.needsOnboarding).toBe(false);
    expect(done.profile.startLeanBodyMassKg).toBe(60);
    expect(done.exercises.bench.weightKg).toBe(32.5);
  });
});

describe('5. 아스트라 Stage 2 감사 회귀 테스트 (A-01 ~ A-10)', () => {
  it('A-01: 오염된 백업(mealLogs:[null], weightLogs:{}, 음수 재고) 전면 차단', () => {
    const cur = createInitialState();
    const validObj = JSON.parse(exportBackupJson(cur));

    expect(importBackupJson(JSON.stringify({ ...validObj, mealLogs: [null] }), cur).ok).toBe(false);
    expect(importBackupJson(JSON.stringify({ ...validObj, weightLogs: {} }), cur).ok).toBe(false);
    expect(
      importBackupJson(
        JSON.stringify({ ...validObj, inventory: { ...validObj.inventory, fried_veg: -1 } }),
        cur,
      ).ok,
    ).toBe(false);
  });

  it('A-03: 같은 주에 4회 러닝 기록 시 25분 조기 증량 차단', () => {
    let run: RunningState = { currentMinutes: 20, consecutiveCleanSessions: 0, walkTargetFrozenThisWeek: false, freezeWeekStart: null, logs: [] };
    for (const d of ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']) {
      run = recordRunningSession(run, { logicalDate: d, minutes: 20, mode: 'zone2_run', painDuring: false, nextDayWorse: false });
    }
    expect(run.currentMinutes).toBe(20);
    expect(run.freezeWeekStart).toBeNull();
  });

  it('A-04: 머신 핀 복원 & 불완전 세트수([10] vs 3세트) 증량 차단 & 인클라인 +2.5kg', () => {
    const lat = createInitialExercises().lat_pulldown;
    const up = evaluateExerciseProgression({ exercise: lat, reps: [12, 12, 12], plannedSets: 3, feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(up.nextState.machinePin).toBe(6);
    expect(up.nextState.weightKg).toBe(lat.weightKg); // pin only, weight unchanged
    const rev = evaluateExerciseProgression({ exercise: up.nextState, reps: [9, 8, 7], plannedSets: 3, feeling: 'too_hard', formConsistent: true, kneePain: 0 });
    expect(rev.revertedToPrevious).toBe(true);
    expect(rev.nextState.machinePin).toBe(5);

    const bench = createInitialExercises().bench;
    const incomplete = evaluateExerciseProgression({ exercise: bench, reps: [10], plannedSets: 3, feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(incomplete.increased).toBe(false);

    const inc = createInitialExercises().incline_db;
    const incUp = evaluateExerciseProgression({ exercise: inc, reps: [12, 12, 12], plannedSets: 3, feeling: 'room_2plus', formConsistent: true, kneePain: 0 });
    expect(incUp.nextState.weightKg).toBe(inc.weightKg + 2.5);
  });

  it('A-05: 초기 벤치 15kg 온보딩 시 12.5kg(80~85% 범위) 처방, 20kg 과다 처방 방지', () => {
    expect(computeWeek1RampWeight(15, 2.5)).toBe(12.5);
    const done = completeOnboarding(createInitialState(), {
      heightCm: 170, startWeightKg: 70, startBodyFatPct: 22, startLeanBodyMassKg: null,
      measurementMethod: '인바디', baselineWalkSteps: 4000,
      initialWeights: { bench: 15, lat_pulldown: 20, leg_press: 50 }, startDate: '2026-12-02',
    });
    expect(done.exercises.bench.weightKg).toBe(12.5);
  });

  it('A-06: 같은 날 4회 체중 입력으로 4일 기준 우회 불가', () => {
    const sameDay: WeightEntry[] = [
      { logicalDate: '2026-12-06', weightKg: 70, waterFlag: false },
      { logicalDate: '2026-12-06', weightKg: 70, waterFlag: false },
      { logicalDate: '2026-12-06', weightKg: 70, waterFlag: false },
      { logicalDate: '2026-12-06', weightKg: 70, waterFlag: false },
    ];
    expect(computeSevenDayAverage(sameDay, '2026-12-06')).toMatchObject({ average: null, insufficientData: true });
  });

  it('A-07: 수분 플래그 72시간 정밀 시간 체크 & 0.46kg 반올림 오탐 차단', () => {
    const r = logMealEntry({ mealLogs: [], inventory: createInitialInventory(), itemOrId: 'fried_tuna', timestampIso: '2026-12-01T04:10:00+09:00' });
    // 75h50m later -> false!
    expect(evaluateWaterFlag({ logicalDate: '2026-12-04', measuredAtIso: '2026-12-04T08:00:00+09:00', weightKg: 71.0, prevNormalWeightKg: 70.5, mealLogs: r.mealLogs })).toBe(false);
    // +0.46kg -> false!
    expect(evaluateWaterFlag({ logicalDate: '2026-12-02', measuredAtIso: '2026-12-02T08:00:00+09:00', weightKg: 70.96, prevNormalWeightKg: 70.5, mealLogs: r.mealLogs })).toBe(false);
  });

  it('A-08: 허리 미측정(null) 시 −150 삭감 차단 & 70.6-70.4 부동소수 경계(0.20) 정상 유지', () => {
    const noWaist = evaluateWeeklyCoaching({
      weekNumber: 6, currentTargets: TARGETS, walkGoalReachedWeek: null, twoWeekAvgLossPerWeek: 0.15,
      lastTwoWeeklyLosses: [0.15, 0.15], waistChange4wCm: null, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(noWaist.action).toBe('hold');

    const floatEdge = evaluateWeeklyCoaching({
      weekNumber: 6, currentTargets: TARGETS, walkGoalReachedWeek: null, twoWeekAvgLossPerWeek: 70.6 - 70.4,
      lastTwoWeeklyLosses: [0.2, 0.2], waistChange4wCm: -0.5, repsImprovedAtSameWeight: false, consecutiveLiftDropWeeks: 0, weeklyRelapseCount: 0,
    });
    expect(floatEdge.action).toBe('hold');
  });

  it('A-09 & A-10: 오프셋 없는 KST 문자열 정상 해석 & 무통 기록 후 7일 경고 리셋', () => {
    expect(getLogicalDate('2026-12-07T03:30:00')).toBe('2026-12-06');
    const resetKnee = evaluateKneeSafety({
      todayPain: 3,
      todayDate: '2026-12-09',
      historyLogs: [
        { logicalDate: '2026-12-01', pain: 3, redFlags: { severeSwelling: false, locking: false, givingWay: false, cannotBearWeight: false } },
        { logicalDate: '2026-12-02', pain: 0, redFlags: { severeSwelling: false, locking: false, givingWay: false, cannotBearWeight: false } },
      ],
    });
    expect(resetKnee.medicalAlert).toBe(false);
  });
});
