import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Flame, Shield, Sun, Timer } from 'lucide-react';
import { getLogicalDayOfWeek } from '../domain/date';
import {
  evaluateExerciseProgression,
  getWorkoutDayPlan,
  isWalkTargetFrozenForDate,
} from '../domain/workout';
import type {
  AppState,
  ExerciseId,
  KneeSafetyLog,
  SetFeeling,
  WorkoutRoutineDay,
} from '../domain/types';

interface Props {
  state: AppState;
  logicalDate: string;
  onLogKnee: (log: KneeSafetyLog) => void;
  onCompleteExercise: (params: {
    exerciseId: ExerciseId;
    substitutedFrom?: ExerciseId;
    reps: number[];
    plannedSets: number;
    feeling: SetFeeling;
    formConsistent: boolean;
    kneePain: number;
    routine: WorkoutRoutineDay;
  }) => {
    headline: string;
    firstPinUnlock: boolean;
    tone: 'unlock' | 'pending' | 'info' | 'revert';
  };
  onCompleteRunning: (params: {
    minutes: number;
    mode: 'zone2_run' | 'flat_walk' | 'indoor_cycle';
    painDuring: boolean;
    nextDayWorse: boolean;
  }) => string;
}

export function WorkoutTab({
  state,
  logicalDate,
  onLogKnee,
  onCompleteExercise,
  onCompleteRunning,
}: Props) {
  const dow = getLogicalDayOfWeek(logicalDate); // 0=Sun, 1=Mon..6=Sat
  const defaultMode: 'weights' | 'running' = dow === 2 || dow === 6 ? 'running' : 'weights';
  const [mode, setMode] = useState<'weights' | 'running'>(defaultMode);
  const [routine, setRoutine] = useState<WorkoutRoutineDay>(dow === 3 ? 'B' : 'A');

  // Latest knee pain for today
  const todayKneeLog = [...state.kneeLogs]
    .reverse()
    .find((l) => l.logicalDate === logicalDate);
  const [kneePain, setKneePain] = useState<number>(todayKneeLog?.pain ?? 0);
  const [redFlags, setRedFlags] = useState<KneeSafetyLog['redFlags']>(
    todayKneeLog?.redFlags ?? {
      severeSwelling: false,
      locking: false,
      givingWay: false,
      cannotBearWeight: false,
    },
  );
  const [showRedFlags, setShowRedFlags] = useState(false);

  // Screen Wake Lock API (keeps screen awake during workout rest timer!)
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    let mounted = true;
    async function acquireWakeLock() {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock) {
          const sentinel = await nav.wakeLock.request('screen');
          if (mounted) {
            wakeLockRef.current = sentinel;
            setWakeLockActive(true);
          } else {
            await sentinel.release();
          }
        }
      } catch {
        setWakeLockActive(false);
      }
    }
    acquireWakeLock();
    return () => {
      mounted = false;
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, []);

  // Rest timer state
  const [restRemaining, setRestRemaining] = useState<number>(0);
  useEffect(() => {
    if (restRemaining <= 0) return;
    const id = window.setInterval(() => {
      setRestRemaining((prev) => {
        if (prev <= 1) {
          if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [restRemaining]);

  const lastSession = state.workoutLogs[state.workoutLogs.length - 1];
  const canUpgradeTo13Sets = Boolean(
    lastSession && lastSession.finishedWithin60Min && !lastSession.nextDayKneeWorse,
  );
  const reduceLowerHalf = Boolean(lastSession && lastSession.kneePain >= 3);

  const plan = getWorkoutDayPlan({
    routine,
    weekNumber: state.currentWeekNumber,
    exercises: state.exercises,
    canUpgradeTo13Sets,
    todayKneePain: kneePain,
    todayDate: logicalDate,
    kneeRedFlags: redFlags,
    kneeHistory: state.kneeLogs,
    reduceLowerVolumeHalf: reduceLowerHalf,
  });

  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const activeItem = plan.items[Math.min(selectedIdx, plan.items.length - 1)];
  const activeExerciseState = state.exercises[activeItem.exerciseId];

  const [completedReps, setCompletedReps] = useState<number[]>([]);
  const [currentSetReps, setCurrentSetReps] = useState<number>(activeItem.repMax);
  const [feedback, setFeedback] = useState<{
    headline: string;
    firstPinUnlock: boolean;
    tone: 'unlock' | 'pending' | 'info' | 'revert';
  } | null>(null);

  // Sync default reps when switching exercise
  useEffect(() => {
    setCompletedReps([]);
    setCurrentSetReps(activeItem.repMax);
    setFeedback(null);
  }, [activeItem.exerciseId, activeItem.repMax, routine, kneePain]);

  // Running form state
  const [runMode, setRunMode] = useState<'zone2_run' | 'flat_walk' | 'indoor_cycle'>(
    plan.blueShieldBadge ? 'flat_walk' : 'zone2_run',
  );
  const [runPainDuring, setRunPainDuring] = useState(false);
  const [runNextDayWorse, setRunNextDayWorse] = useState(false);
  const [runFeedback, setRunFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (plan.blueShieldBadge) {
      setRunMode('flat_walk');
    }
  }, [plan.blueShieldBadge]);

  const walkFrozen =
    state.running.walkTargetFrozenThisWeek ||
    isWalkTargetFrozenForDate(state.running, logicalDate);

  function updateKnee(painVal: number, nextFlags = redFlags) {
    setKneePain(painVal);
    setRedFlags(nextFlags);
    onLogKnee({
      logicalDate,
      pain: painVal,
      redFlags: nextFlags,
    });
  }

  function handleCompleteSet() {
    if (completedReps.length >= activeItem.sets) return;
    const next = [...completedReps, currentSetReps];
    setCompletedReps(next);
    setCurrentSetReps(activeItem.repMax);
    setRestRemaining(activeItem.restSeconds);
    if (navigator.vibrate) navigator.vibrate(40);
  }

  function handleFinalJudge(feeling: SetFeeling) {
    // If user hasn't tapped every set yet, fill remaining sets with currentSetReps for ultra-fast 1-tap finish
    const repsToUse =
      completedReps.length >= activeItem.sets
        ? completedReps.slice(0, activeItem.sets)
        : [
            ...completedReps,
            ...Array.from(
              { length: activeItem.sets - completedReps.length },
              () => currentSetReps,
            ),
          ];

    const res = onCompleteExercise({
      exerciseId: activeItem.exerciseId,
      substitutedFrom: activeItem.substitutedFrom,
      reps: repsToUse,
      plannedSets: activeItem.sets,
      feeling,
      formConsistent: feeling === 'room_2plus',
      kneePain,
      routine,
    });
    setCompletedReps(repsToUse);
    setFeedback(res);
    if (res.firstPinUnlock && navigator.vibrate) {
      navigator.vibrate([80, 60, 80, 60, 140]);
    }
  }

  const allSetsFinished = completedReps.length >= activeItem.sets;

  // Preview whether current reps even qualify for top-set progression
  const previewCheck = evaluateExerciseProgression({
    exercise: activeExerciseState,
    reps:
      completedReps.length >= activeItem.sets
        ? completedReps.slice(0, activeItem.sets)
        : [
            ...completedReps,
            ...Array.from(
              { length: activeItem.sets - completedReps.length },
              () => currentSetReps,
            ),
          ],
    plannedSets: activeItem.sets,
    feeling: 'room_2plus',
    formConsistent: true,
    kneePain,
  });

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <div className="space-y-4">
      {/* 1. 상단 모드 전환 + 화면 유지 배지 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-2 flex-1">
          <button
            type="button"
            onClick={() => setMode('weights')}
            className={`tap-target flex-1 rounded-2xl text-[15px] font-extrabold ${
              mode === 'weights'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'card-surf txt-muted'
            }`}
          >
            🏋️ 웨이트 (월·수·금)
          </button>
          <button
            type="button"
            onClick={() => setMode('running')}
            className={`tap-target flex-1 rounded-2xl text-[15px] font-extrabold ${
              mode === 'running'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'card-surf txt-muted'
            }`}
          >
            🏃 러닝 (화·토)
          </button>
        </div>
      </div>

      {/* 2. 우측 무릎 아래 신호등 (1탭 안전 스위치) */}
      <section className="card-surf rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-[15px] font-extrabold txt-strong">
            오늘 우측 무릎 아래 상태
          </span>
          <span className="inline-flex items-center gap-1 text-[12px] font-bold txt-muted">
            <Sun className="w-3.5 h-3.5 text-sky-500" />
            {wakeLockActive ? '화면 켜짐 유지 ON' : '운동 중 화면 유지'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            data-testid="knee-ok-btn"
            onClick={() => updateKnee(0)}
            className={`tap-target rounded-2xl text-[15px] font-extrabold ${
              kneePain < 3 && !plan.blueShieldBadge
                ? 'border-2 border-emerald-500 bg-emerald-500/10 txt-strong'
                : 'sub-surf txt-muted'
            }`}
          >
            😊 편함 (0~2)
          </button>
          <button
            type="button"
            data-testid="knee-pain-btn"
            onClick={() => updateKnee(3)}
            className={`tap-target rounded-2xl text-[15px] font-extrabold ${
              kneePain >= 3 || plan.blueShieldBadge
                ? 'border-2 border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                : 'sub-surf txt-muted'
            }`}
          >
            ⚠️ 뻐근·아픔 (3+)
          </button>
        </div>

        {/* 파란 방어 배지 우선 노출 (클로드 3R 매력 구출 4번) */}
        {plan.blueShieldBadge && (
          <div
            data-testid="blue-shield-badge"
            className="pop-in rounded-2xl bg-sky-600 text-white p-4 space-y-1.5"
          >
            <div className="flex items-center gap-2 text-[16px] font-black">
              <Shield className="w-5 h-5 shrink-0" />
              <span>하체 절반 = 연속성 방어 성공</span>
            </div>
            <p className="text-[13.5px] text-sky-100 leading-snug">
              무릎 부담 하체는 <strong>{routine === 'A' ? '맨몸 힙브리지' : '레그컬 / 등척성 월싯'}</strong>로 자동 전환됐고, 러닝은 <strong>{plan.runningFallbackText}</strong>로 안전하게 바꿨습니다.
            </p>
          </div>
        )}

        {/* 진료 경고는 7일 지속 또는 레드플래그 시에만 노출 */}
        {plan.medicalAlert && (
          <div
            data-testid="medical-alert"
            className="rounded-2xl bg-rose-600/15 border border-rose-500/50 p-3.5 flex items-start gap-2.5 text-[13.5px] text-rose-800 dark:text-rose-200 font-bold"
          >
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
            <span>
              통증이 7일 이상 지속되거나 위험 신호가 체크됐습니다. 해당 하체·러닝을 멈추고 정형외과·재활의학과 진료를 권장합니다.
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowRedFlags((v) => !v)}
          className="text-[12.5px] font-bold txt-muted underline underline-offset-2"
        >
          {showRedFlags ? '위험 신호 체크 닫기 ▴' : '심한 붓기·잠김·힘 빠짐·체중 지지 곤란이 있나요? ▾'}
        </button>

        {showRedFlags && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            {(
              [
                ['severeSwelling', '심한 붓기'],
                ['locking', '무릎 잠김'],
                ['givingWay', '힘 빠짐'],
                ['cannotBearWeight', '체중 지지 곤란'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => updateKnee(kneePain, { ...redFlags, [key]: !redFlags[key] })}
                className={`py-2.5 px-3 rounded-xl text-[13px] font-bold text-left border ${
                  redFlags[key]
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'sub-surf txt-muted'
                }`}
              >
                {redFlags[key] ? '✓ ' : ''}
                {label}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* ==================== 웨이트 모드 ==================== */}
      {mode === 'weights' && (
        <div className="space-y-4">
          {/* A/B 선택 & 주차 볼륨 표시 */}
          <div className="card-surf rounded-2xl p-3.5 flex items-center justify-between">
            <div className="flex gap-2">
              {(['A', 'B'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setRoutine(r);
                    setSelectedIdx(0);
                  }}
                  className={`px-4 py-2 rounded-xl text-[14px] font-extrabold ${
                    routine === r ? 'bg-sky-600 text-white' : 'sub-surf txt-muted'
                  }`}
                >
                  전신 {r}일
                </button>
              ))}
            </div>
            <div className="text-right">
              <div className="text-[14px] font-black txt-strong num">
                {state.currentWeekNumber}주차 · 총 {plan.totalSets}세트
              </div>
              <div className="text-[12px] font-semibold txt-muted">{plan.rirGuide}</div>
            </div>
          </div>

          {/* 5종목 가로/그리드 칩 */}
          <div className="grid grid-cols-2 gap-2">
            {plan.items.map((item, idx) => {
              const ex = state.exercises[item.exerciseId];
              const isSelected = idx === selectedIdx;
              const weightLabel =
                ex.machinePin !== undefined && ex.ruleType === 'upper_compound_machine'
                  ? `핀 ${ex.machinePin}칸 (${item.targetWeightKg}kg)`
                  : item.targetWeightKg === 0
                    ? '맨몸'
                    : `${item.targetWeightKg}kg`;

              return (
                <button
                  key={`${item.exerciseId}_${idx}`}
                  type="button"
                  onClick={() => setSelectedIdx(idx)}
                  className={`tap-target rounded-2xl p-3 text-left ${
                    idx === 4 ? 'col-span-2' : ''
                  } ${
                    isSelected
                      ? 'border-2 border-sky-500 bg-sky-500/10'
                      : 'card-surf'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[14.5px] font-extrabold txt-strong truncate">
                      {idx + 1}. {item.displayName}
                    </span>
                    {ex.pendingSecondConfirm && (
                      <span className="text-[11px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 shrink-0">
                        1/2회
                      </span>
                    )}
                  </div>
                  <div className="text-[13px] font-bold txt-muted num mt-0.5">
                    {weightLabel} · {item.sets}×{item.repMin}~{item.repMax}회
                  </div>
                </button>
              );
            })}
          </div>

          {/* 현재 선택 종목 대형 실행 카드 */}
          <section className="card-surf rounded-3xl p-5 space-y-4 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[13px] font-extrabold text-sky-600 dark:text-sky-400">
                  {activeExerciseState.ruleType === 'lower_compound'
                    ? activeExerciseState.id === 'leg_press'
                      ? '하체 복합 · 연속 2회 무통 시 +5kg'
                      : '하체 복합 · 연속 2회 무통 시 +2.5kg'
                    : activeExerciseState.ruleType === 'upper_compound_machine'
                      ? '상체 머신 · 상한+여유 시 핀 +1칸'
                      : activeExerciseState.ruleType === 'upper_compound_barbell'
                        ? '상체 복합 · 상한+여유 시 +2.5kg'
                        : `고립·덤벨 · 상한+여유 시 최소 단위 (+${activeExerciseState.minIncrementKg}kg)`}
                </div>
                <h2 className="text-[22px] font-black txt-strong mt-0.5">
                  {activeItem.displayName}
                </h2>
                {activeItem.altNote && (
                  <p className="text-[12.5px] font-bold text-sky-600 dark:text-sky-400 mt-0.5">
                    {activeItem.altNote}
                  </p>
                )}
              </div>
              <div className="text-right shrink-0">
                <div
                  data-testid="active-weight"
                  className="text-[26px] leading-none font-black num text-sky-600 dark:text-sky-400"
                >
                  {activeItem.targetWeightKg === 0 ? '맨몸' : `${activeItem.targetWeightKg}kg`}
                </div>
                {activeExerciseState.machinePin !== undefined && (
                  <div className="text-[13px] font-extrabold txt-muted mt-0.5 num">
                    머신 핀 {activeExerciseState.machinePin}칸
                  </div>
                )}
              </div>
            </div>

            {/* 세트 진행 도트 & 타이머 */}
            <div className="flex items-center justify-between sub-surf rounded-2xl px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-[14px] font-extrabold txt-strong num">
                  세트 {Math.min(completedReps.length + 1, activeItem.sets)} / {activeItem.sets}
                </span>
                <div className="flex gap-1">
                  {Array.from({ length: activeItem.sets }, (_, i) => (
                    <span
                      key={i}
                      className={`px-2 py-0.5 rounded-lg text-[12px] font-black num ${
                        completedReps[i] !== undefined
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-300/60 dark:bg-slate-700 txt-muted'
                      }`}
                    >
                      {completedReps[i] !== undefined ? `${completedReps[i]}회` : `${i + 1}`}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setRestRemaining(restRemaining > 0 ? 0 : activeItem.restSeconds)
                }
                className="inline-flex items-center gap-1 text-[14px] font-black num text-sky-600 dark:text-sky-400"
              >
                <Timer className="w-4 h-4" />
                {restRemaining > 0 ? formatTimer(restRemaining) : `${activeItem.restSeconds}초`}
              </button>
            </div>

            {/* 목표 반복 기본 채움 + -1/-2 1탭 완료 (모든 세트 완료 시 깔끔히 접고 판정 3버튼 전면 배치!) */}
            {!allSetsFinished ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[13.5px] font-bold txt-muted">
                  <span>
                    이번 세트 실제 횟수 (목표 {activeItem.repMin}~{activeItem.repMax}회)
                  </span>
                  {completedReps.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCompletedReps([])}
                      className="underline"
                    >
                      세트 초기화
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentSetReps((r) => Math.max(1, r - 2))}
                    className="tap-target px-4 rounded-2xl sub-surf text-[16px] font-black txt-strong num"
                  >
                    −2
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentSetReps((r) => Math.max(1, r - 1))}
                    className="tap-target px-4 rounded-2xl sub-surf text-[16px] font-black txt-strong num"
                  >
                    −1
                  </button>
                  <button
                    type="button"
                    data-testid="complete-set-btn"
                    onClick={handleCompleteSet}
                    className="tap-target flex-1 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white text-[16px] font-extrabold num shadow-sm"
                  >
                    {currentSetReps}회 완료 ✔
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between rounded-2xl bg-emerald-600/15 border border-emerald-500/40 px-4 py-2.5 text-[14px]">
                <span className="font-extrabold text-emerald-700 dark:text-emerald-300">
                  ✔ 모든 세트 완료! 아래에서 느낌을 눌러 주세요
                </span>
                <button
                  type="button"
                  onClick={() => setCompletedReps([])}
                  className="text-xs font-bold txt-muted underline shrink-0 ml-2"
                >
                  다시 입력
                </button>
              </div>
            )}

            {/* 마지막 세트 3버튼 일상 한국어 판정 (체크박스 중복 제거, 문구 단일화) */}
            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
              <div className="text-[14px] font-extrabold txt-strong">
                마지막 세트 느낌 (다음 무게 자동 판정)
              </div>

              <button
                type="button"
                data-testid="judge-up-btn"
                onClick={() => handleFinalJudge('room_2plus')}
                className={`tap-target w-full rounded-2xl px-4 py-3.5 flex items-center justify-between text-left ${
                  allSetsFinished
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md'
                    : 'border-2 border-emerald-500/70 bg-emerald-500/10 txt-strong'
                }`}
              >
                <span className="text-[16px] font-extrabold">
                  여유 2회+ 남음 · 자세 일정
                </span>
                <span
                  className={`text-[13px] font-extrabold ${
                    allSetsFinished ? 'text-emerald-100' : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {previewCheck.reason === 'NOT_ALL_SETS_AT_TOP' ? '상한 미달' : '증량 조건 ✔'}
                </span>
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleFinalJudge('just_right')}
                  className="tap-target rounded-2xl sub-surf text-[15px] font-extrabold txt-strong"
                >
                  딱 맞음 (유지)
                </button>
                <button
                  type="button"
                  onClick={() => handleFinalJudge('too_hard')}
                  className="tap-target rounded-2xl sub-surf text-[15px] font-bold txt-muted"
                >
                  힘듦 (미달·복귀)
                </button>
              </div>
            </div>

            {/* 2년 만의 새 핀 / 판정 결과 피드백 */}
            {feedback && (
              <div
                data-testid="progression-feedback"
                className={`pop-in rounded-2xl p-4 text-[15px] font-extrabold leading-snug ${
                  feedback.tone === 'unlock'
                    ? 'bg-emerald-600 text-white'
                    : feedback.tone === 'pending'
                      ? 'bg-amber-500/20 border border-amber-500/50 txt-strong'
                      : feedback.tone === 'revert'
                        ? 'bg-sky-500/15 border border-sky-500/40 txt-strong'
                        : 'sub-surf txt-strong'
                }`}
              >
                {feedback.firstPinUnlock && (
                  <div className="inline-flex items-center gap-1 text-xs uppercase tracking-wider bg-white/20 px-2.5 py-0.5 rounded-full mb-1.5">
                    <Flame className="w-3.5 h-3.5" />
                    2년 만의 새 핀 해금!
                  </div>
                )}
                <div>{feedback.headline}</div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== 러닝 모드 ==================== */}
      {mode === 'running' && (
        <section className="card-surf rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[13px] font-extrabold text-sky-600 dark:text-sky-400">
                화·토 Zone 2 유산소 (20→25→30분)
              </div>
              <h2 className="text-[24px] font-black txt-strong mt-0.5 num">
                현재 단계: {state.running.currentMinutes}분
              </h2>
            </div>
            <span className="px-3 py-1 rounded-xl sub-surf text-[13px] font-extrabold txt-strong num">
              무통 연속 {state.running.consecutiveCleanSessions}회
            </span>
          </div>

          {walkFrozen && (
            <div className="rounded-2xl bg-sky-500/15 border border-sky-500/40 p-3.5 text-[14px] font-extrabold text-sky-800 dark:text-sky-200">
              🛡️ 이번 주는 러닝 시간 증량 주간입니다 — <strong>일상 산책 목표를 동결</strong>해 무릎 과부하를 막습니다!
            </div>
          )}

          <div className="space-y-2">
            <div className="text-[14px] font-bold txt-muted">오늘 수행 방식 선택</div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['zone2_run', '7km/h 조깅'],
                  ['flat_walk', '평지 걷기'],
                  ['indoor_cycle', '실내 사이클'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setRunMode(m)}
                  className={`tap-target rounded-2xl text-[14px] font-extrabold ${
                    runMode === m
                      ? 'border-2 border-sky-500 bg-sky-500/10 txt-strong'
                      : 'sub-surf txt-muted'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-[13px] txt-muted">
              ※ 문장으로 대화 가능하고 무릎이 편할 때만 7km/h 조깅! 가파른 경사 걷기(8~10%)는 피하세요.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setRunPainDuring((v) => !v)}
              className={`tap-target rounded-2xl px-3 text-[14px] font-extrabold border ${
                !runPainDuring
                  ? 'border-emerald-500 bg-emerald-500/10 txt-strong'
                  : 'border-amber-500 bg-amber-500/15 txt-strong'
              }`}
            >
              {!runPainDuring ? '✓ 운동 중 무통' : '⚠️ 운동 중 뻐근'}
            </button>
            <button
              type="button"
              onClick={() => setRunNextDayWorse((v) => !v)}
              className={`tap-target rounded-2xl px-3 text-[14px] font-extrabold border ${
                !runNextDayWorse
                  ? 'border-emerald-500 bg-emerald-500/10 txt-strong'
                  : 'border-amber-500 bg-amber-500/15 txt-strong'
              }`}
            >
              {!runNextDayWorse ? '✓ 익일 악화 없음' : '⚠️ 다음 날 악화'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              const msg = onCompleteRunning({
                minutes: state.running.currentMinutes,
                mode: runMode,
                painDuring: runPainDuring,
                nextDayWorse: runNextDayWorse,
              });
              setRunFeedback(msg);
            }}
            className="tap-target w-full rounded-2xl bg-sky-600 hover:bg-sky-700 text-white text-[16px] font-extrabold inline-flex items-center justify-center gap-2 shadow-sm"
          >
            <CheckCircle2 className="w-5 h-5" />
            오늘 유산소 {state.running.currentMinutes}분 완료 기록
          </button>

          {runFeedback && (
            <div className="pop-in rounded-2xl bg-emerald-600 text-white p-3.5 text-[14px] font-extrabold">
              {runFeedback}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
