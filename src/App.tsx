import { useEffect, useState } from 'react';
import { Dumbbell, Lock, Moon, Sun, Utensils } from 'lucide-react';
import { OnboardingView } from './components/OnboardingView';
import { SummaryTab } from './components/SummaryTab';
import { TodayTab } from './components/TodayTab';
import { WorkoutTab } from './components/WorkoutTab';
import { FOOD_CATALOG } from './domain/catalog';
import { deduplicateWeightLogsByDay, evaluateWaterFlag } from './domain/coaching';
import { getLogicalDate, getWeekStartMonday } from './domain/date';
import {
  getWeeklyNutritionSummary,
  logMealEntry,
  refillGundamdak27,
  refillWhey64,
  undoMealEntry,
} from './domain/nutrition';
import {
  completeOnboarding,
  importBackupJson,
  loadStateFromStorage,
  saveStateToStorage,
} from './domain/storage';
import type {
  AppState,
  ExerciseId,
  FoodCatalogItem,
  KneeSafetyLog,
  MealSlot,
  SetFeeling,
  UserProfile,
  WorkoutRoutineDay,
} from './domain/types';
import { evaluateExerciseProgression, recordRunningSession } from './domain/workout';

type ActiveTab = 'today' | 'workout' | 'summary';

export default function App() {
  const [state, setState] = useState<AppState>(() => loadStateFromStorage());
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');
  const [lastBanner, setLastBanner] = useState<{
    text: string;
    tone: 'success' | 'warn' | 'info';
  } | null>(null);

  // Sync dark/light class & persist to localStorage
  useEffect(() => {
    document.documentElement.classList.toggle('dark', state.theme === 'dark');
    saveStateToStorage(state);
  }, [state]);

  // Reset vertical scroll to top when switching tabs or finishing onboarding
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setLastBanner(null);
  }, [activeTab, state.needsOnboarding]);

  // Ask browser for persistent storage once (best-effort; paired with JSON backup!)
  useEffect(() => {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }
  }, []);

  const nowIso = new Date().toISOString();
  const logicalDate = getLogicalDate(nowIso);

  if (state.needsOnboarding) {
    return (
      <OnboardingView
        initialProfile={state.profile}
        onComplete={(profile: UserProfile) => {
          setState((prev) => completeOnboarding(prev, profile));
        }}
      />
    );
  }

  function handleLogMeal(itemOrId: string | FoodCatalogItem, slot?: MealSlot) {
    const ts = new Date().toISOString();
    const prevInv = state.inventory;
    const res = logMealEntry({
      mealLogs: state.mealLogs,
      inventory: prevInv,
      itemOrId,
      timestampIso: ts,
      slot,
    });

    if (!res.ok) {
      if (res.reason === 'DAILY_FRIED_RICE_LIMIT') {
        setLastBanner({
          text: '⚠️ 오늘은 볶음밥 1팩 약속! 두 번째 팩은 내일로 아껴 두세요.',
          tone: 'warn',
        });
      }
      return;
    }

    const nextState: AppState = {
      ...state,
      inventory: res.inventory,
      mealLogs: res.mealLogs,
    };
    setState(nextState);

    const weekly = getWeeklyNutritionSummary(res.mealLogs, logicalDate, state.targets);
    const weeklyTag = weekly.weeklySafe
      ? `주간 ${weekly.weeklyKcalBudget.toLocaleString()} 안전`
      : `주간 ${Math.abs(weekly.weeklyRemaining)} 초과`;

    const item = typeof itemOrId === 'string' ? FOOD_CATALOG[itemOrId] : itemOrId;
    if (item?.stockKey && item.stockKey !== 'whey_half_scoops') {
      const before = prevInv[item.stockKey];
      const after = res.inventory[item.stockKey];
      setLastBanner({
        text: `✓ ${item.shortName} (${before}→${after}팩) · ${weeklyTag}`,
        tone: 'success',
      });
    } else if (item) {
      setLastBanner({
        text: `✓ ${item.shortName} (−${item.kcal} kcal 남음 반영) · ${weeklyTag}`,
        tone: 'success',
      });
    }
  }

  function handleUndoLast() {
    const res = undoMealEntry(state.mealLogs, state.inventory);
    if (!res.undone) return;
    setState((prev) => ({
      ...prev,
      mealLogs: res.mealLogs,
      inventory: res.inventory,
    }));
    setLastBanner({
      text: `↩ ${res.undone.name} 기록 취소됨 (재고·열량 복원)`,
      tone: 'info',
    });
  }

  function handleRemoveLog(logId: string) {
    const res = undoMealEntry(state.mealLogs, state.inventory, logId);
    if (!res.undone) return;
    setState((prev) => ({
      ...prev,
      mealLogs: res.mealLogs,
      inventory: res.inventory,
    }));
    setLastBanner({
      text: `↩ ${res.undone.name} 삭제됨`,
      tone: 'info',
    });
  }

  function handleRecordRelapse() {
    const wkStart = getWeekStartMonday(logicalDate);
    setState((prev) => {
      const exists = prev.weeklyCheckins.some((c) => c.weekNumber === prev.currentWeekNumber);
      const nextCheckins = exists
        ? prev.weeklyCheckins.map((c) =>
            c.weekNumber === prev.currentWeekNumber
              ? { ...c, relapseCount: c.relapseCount + 1 }
              : c,
          )
        : [
            ...prev.weeklyCheckins,
            {
              weekNumber: prev.currentWeekNumber,
              weekStartDate: wkStart,
              waistCm: null,
              avgWalkSteps: null,
              leanBodyMassKg: null,
              bodyFatPct: null,
              relapseCount: 1,
              openedSundayVault: false,
            },
          ];
      return { ...prev, weeklyCheckins: nextCheckins };
    });
  }

  function handleLogKnee(log: KneeSafetyLog) {
    setState((prev) => {
      const filtered = prev.kneeLogs.filter((k) => k.logicalDate !== log.logicalDate);
      return { ...prev, kneeLogs: [...filtered, log] };
    });
  }

  function handleCompleteExercise(params: {
    exerciseId: ExerciseId;
    substitutedFrom?: ExerciseId;
    reps: number[];
    plannedSets: number;
    feeling: SetFeeling;
    formConsistent: boolean;
    kneePain: number;
    routine: WorkoutRoutineDay;
  }) {
    const currentEx = state.exercises[params.exerciseId];
    const prog = evaluateExerciseProgression({
      exercise: currentEx,
      reps: params.reps,
      plannedSets: params.plannedSets,
      feeling: params.feeling,
      formConsistent: params.formConsistent,
      kneePain: params.kneePain,
    });

    setState((prev) => {
      const nextExercises = {
        ...prev.exercises,
        [params.exerciseId]: prog.nextState,
      };
      // If substituted from leg_press due to knee 3+, reset leg_press pendingSecondConfirm (W-09c)
      if (params.substitutedFrom) {
        const orig = prev.exercises[params.substitutedFrom];
        const resetRes = evaluateExerciseProgression({
          exercise: orig,
          reps: [],
          feeling: params.feeling,
          formConsistent: false,
          kneePain: params.kneePain,
          wasSubstituted: true,
        });
        nextExercises[params.substitutedFrom] = resetRes.nextState;
      }

      const nextLogs = [
        ...prev.workoutLogs,
        {
          id: `wk_${Date.now()}`,
          logicalDate,
          routine: params.routine,
          weekNumber: prev.currentWeekNumber,
          kneePain: params.kneePain,
          finishedWithin60Min: true,
          nextDayKneeWorse: false,
          exercises: [
            {
              exerciseId: params.exerciseId,
              weightKg: currentEx.weightKg,
              reps: params.reps,
              feeling: params.feeling,
              formConsistent: params.formConsistent,
              substitutedTo: params.substitutedFrom ? currentEx.name : undefined,
            },
          ],
        },
      ];
      return { ...prev, exercises: nextExercises, workoutLogs: nextLogs };
    });

    if (prog.increased) {
      const nextLabel = prog.pinIncreased
        ? `머신 핀 ${prog.nextState.machinePin}칸 (+1칸)`
        : `${prog.nextState.weightKg}kg (+${prog.nextState.weightKg - currentEx.weightKg}kg)`;
      return {
        headline: `다음 세션 목표 ${nextLabel} 해금 완료!`,
        firstPinUnlock: prog.firstPinUnlock,
        tone: 'unlock' as const,
      };
    }
    if (prog.pendingSecondConfirm) {
      return {
        headline: '1/2회 확인 완료! 무릎 보호 규칙상 다음 번 한 번 더 무통 상한 달성 시 증량돼요.',
        firstPinUnlock: false,
        tone: 'pending' as const,
      };
    }
    if (prog.revertedToPrevious) {
      return {
        headline: `목표 하한 미달 — 안전하게 이전 중량(${prog.nextState.weightKg}kg)으로 복귀합니다.`,
        firstPinUnlock: false,
        tone: 'revert' as const,
      };
    }
    if (prog.reason === 'NOT_ALL_SETS_AT_TOP') {
      return {
        headline: `일부 세트가 목표 상한(${currentEx.repMax}회) 미만이라 ${currentEx.weightKg}kg을 유지합니다.`,
        firstPinUnlock: false,
        tone: 'info' as const,
      };
    }
    return {
      headline: `깔끔히 기록 완료! 다음 세션도 ${prog.nextState.weightKg}kg으로 진행합니다.`,
      firstPinUnlock: false,
      tone: 'info' as const,
    };
  }

  function handleCompleteRunning(params: {
    minutes: number;
    mode: 'zone2_run' | 'flat_walk' | 'indoor_cycle';
    painDuring: boolean;
    nextDayWorse: boolean;
  }): string {
    const nextRun = recordRunningSession(state.running, {
      logicalDate,
      ...params,
    });
    setState((prev) => ({ ...prev, running: nextRun }));
    if (nextRun.currentMinutes > state.running.currentMinutes) {
      return `🎉 2주 연속 무통 통과! 다음 주부터 ${nextRun.currentMinutes}분으로 올라가며 산책 목표는 자동 동결됩니다.`;
    }
    if (params.painDuring || params.nextDayWorse) {
      return '무릎 보호를 위해 현재 시간을 유지하고 2주 카운트를 초기화했습니다.';
    }
    return `✓ 유산소 ${params.minutes}분 기록 완료! (연속 무통 ${nextRun.consecutiveCleanSessions}회)`;
  }

  function handleLogWeight(weightKg: number): { waterFlag: boolean } {
    const normalLogs = deduplicateWeightLogsByDay(state.weightLogs).filter(
      (w) => !w.waterFlag && w.logicalDate < logicalDate,
    );
    const prevNormal =
      normalLogs.length > 0
        ? normalLogs[normalLogs.length - 1].weightKg
        : state.profile.startWeightKg;

    const waterFlag = evaluateWaterFlag({
      logicalDate,
      measuredAtIso: new Date().toISOString(),
      weightKg,
      prevNormalWeightKg: prevNormal,
      mealLogs: state.mealLogs,
    });

    setState((prev) => {
      const withoutToday = prev.weightLogs.filter((w) => w.logicalDate !== logicalDate);
      return {
        ...prev,
        weightLogs: [...withoutToday, { logicalDate, weightKg, waterFlag }],
      };
    });

    return { waterFlag };
  }

  function handleSaveWeeklyCheckin(params: {
    waistCm: number | null;
    avgWalkSteps: number | null;
    leanBodyMassKg: number | null;
    bodyFatPct: number | null;
  }) {
    const wkStart = getWeekStartMonday(logicalDate);
    setState((prev) => {
      const exists = prev.weeklyCheckins.some((c) => c.weekNumber === prev.currentWeekNumber);
      const nextCheckins = exists
        ? prev.weeklyCheckins.map((c) =>
            c.weekNumber === prev.currentWeekNumber ? { ...c, ...params } : c,
          )
        : [
            ...prev.weeklyCheckins,
            {
              weekNumber: prev.currentWeekNumber,
              weekStartDate: wkStart,
              ...params,
              relapseCount: 0,
              openedSundayVault: false,
            },
          ];

      const reachedGoal =
        prev.walkGoalReachedWeek ??
        (params.avgWalkSteps !== null && params.avgWalkSteps >= 7000
          ? prev.currentWeekNumber
          : null);

      return {
        ...prev,
        weeklyCheckins: nextCheckins,
        walkGoalReachedWeek: reachedGoal,
      };
    });
  }

  function handleOpenSundayVault() {
    const wkStart = getWeekStartMonday(logicalDate);
    setState((prev) => {
      const exists = prev.weeklyCheckins.some((c) => c.weekNumber === prev.currentWeekNumber);
      const alreadyOpened = prev.weeklyCheckins.find(
        (c) => c.weekNumber === prev.currentWeekNumber,
      )?.openedSundayVault;
      const nextCheckins = exists
        ? prev.weeklyCheckins.map((c) =>
            c.weekNumber === prev.currentWeekNumber
              ? { ...c, openedSundayVault: true }
              : c,
          )
        : [
            ...prev.weeklyCheckins,
            {
              weekNumber: prev.currentWeekNumber,
              weekStartDate: wkStart,
              waistCm: null,
              avgWalkSteps: null,
              leanBodyMassKg: null,
              bodyFatPct: null,
              relapseCount: 0,
              openedSundayVault: true,
            },
          ];
      return {
        ...prev,
        weeklyCheckins: nextCheckins,
        steadyWeeksCount: alreadyOpened ? prev.steadyWeeksCount : prev.steadyWeeksCount + 1,
      };
    });
  }

  return (
    <div className="min-h-screen max-w-[430px] mx-auto flex flex-col">
      {/* 심플 상단 바 */}
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[var(--bg-app)]/90 px-4 py-3 flex items-center justify-between border-b border-[var(--border-card)]">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-emerald-600 text-white font-black text-xs flex items-center justify-center num">
            1850
          </span>
          <span className="text-[17px] font-black txt-strong tracking-tight">
            MY 1850 포켓 코치
          </span>
        </div>
        <button
          type="button"
          onClick={() =>
            setState((prev) => ({
              ...prev,
              theme: prev.theme === 'light' ? 'dark' : 'light',
            }))
          }
          aria-label="테마 전환"
          className="w-10 h-10 rounded-xl card-surf flex items-center justify-center txt-strong"
        >
          {state.theme === 'light' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
        </button>
      </header>

      {/* 메인 콘텐츠 */}
      <main className="flex-1 px-4 pt-4 safe-pb">
        {activeTab === 'today' && (
          <TodayTab
            state={state}
            logicalDate={logicalDate}
            lastBanner={lastBanner}
            onLogItem={handleLogMeal}
            onUndoLast={handleUndoLast}
            onRemoveLog={handleRemoveLog}
            onRecordRelapse={handleRecordRelapse}
          />
        )}
        {activeTab === 'workout' && (
          <WorkoutTab
            state={state}
            logicalDate={logicalDate}
            onLogKnee={handleLogKnee}
            onCompleteExercise={handleCompleteExercise}
            onCompleteRunning={handleCompleteRunning}
          />
        )}
        {activeTab === 'summary' && (
          <SummaryTab
            state={state}
            logicalDate={logicalDate}
            nowIso={nowIso}
            onLogWeight={handleLogWeight}
            onSaveWeeklyCheckin={handleSaveWeeklyCheckin}
            onOpenSundayVault={handleOpenSundayVault}
            onApplyCoachTarget={(nextKcal, nextCarbsG) =>
              setState((prev) => ({
                ...prev,
                targets: {
                  ...prev.targets,
                  dailyKcal: nextKcal,
                  weeklyKcal: nextKcal * 7,
                  carbsG: nextCarbsG,
                },
              }))
            }
            onRefill27={() =>
              setState((prev) => ({ ...prev, inventory: refillGundamdak27(prev.inventory) }))
            }
            onRefillWhey={() =>
              setState((prev) => ({ ...prev, inventory: refillWhey64(prev.inventory) }))
            }
            onImportBackup={(text) => {
              const res = importBackupJson(text, state);
              if (!res.ok) {
                return { ok: false, message: `⚠️ 복원 실패 (${res.error}) — 기존 기록은 안전합니다.` };
              }
              setState(res.state);
              return { ok: true, message: '✓ 백업 데이터를 정상 복원했습니다!' };
            }}
            onBackupDownloaded={() =>
              setState((prev) => ({ ...prev, lastBackupAtIso: new Date().toISOString() }))
            }
            onToggleTheme={() =>
              setState((prev) => ({
                ...prev,
                theme: prev.theme === 'light' ? 'dark' : 'light',
              }))
            }
            onChangeWeek={(week) => setState((prev) => ({ ...prev, currentWeekNumber: week }))}
            onReopenOnboarding={() => setState((prev) => ({ ...prev, needsOnboarding: true }))}
          />
        )}
      </main>

      {/* 하단 3탭 네비게이션 */}
      <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] tabbar-safe z-40 px-4 pt-2 grid grid-cols-3">
        {(
          [
            ['today', '오늘', Utensils],
            ['workout', '운동', Dumbbell],
            ['summary', '결산', Lock],
          ] as const
        ).map(([id, label, Icon]) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`tab-${id}`}
              onClick={() => setActiveTab(id)}
              className={`py-1.5 flex flex-col items-center gap-1 text-[13px] font-extrabold ${
                isActive ? 'text-emerald-600 dark:text-emerald-400' : 'txt-muted'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
