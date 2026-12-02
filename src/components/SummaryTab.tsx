import { useRef, useState } from 'react';
import { Download, Lock, Moon, PackagePlus, Settings, Sun, Unlock, Upload } from 'lucide-react';
import {
  computeSevenDayAverage,
  evaluateWeeklyCoaching,
  getVaultDisplay,
} from '../domain/coaching';
import { getWeekStartMonday } from '../domain/date';
import { getWeeklyNutritionSummary } from '../domain/nutrition';
import { exportBackupJson } from '../domain/storage';
import type { AppState } from '../domain/types';

interface Props {
  state: AppState;
  logicalDate: string;
  nowIso: string;
  onLogWeight: (weightKg: number) => { waterFlag: boolean };
  onSaveWeeklyCheckin: (params: {
    waistCm: number | null;
    avgWalkSteps: number | null;
    leanBodyMassKg: number | null;
    bodyFatPct: number | null;
  }) => void;
  onOpenSundayVault: () => void;
  onApplyCoachTarget: (nextKcal: number, nextCarbsG: number) => void;
  onRefill27: () => void;
  onRefillWhey: () => void;
  onImportBackup: (jsonText: string) => { ok: boolean; message: string };
  onBackupDownloaded: () => void;
  onToggleTheme: () => void;
  onChangeWeek: (week: number) => void;
  onReopenOnboarding: () => void;
}

export function SummaryTab({
  state,
  logicalDate,
  nowIso,
  onLogWeight,
  onSaveWeeklyCheckin,
  onOpenSundayVault,
  onApplyCoachTarget,
  onRefill27,
  onRefillWhey,
  onImportBackup,
  onBackupDownloaded,
  onToggleTheme,
  onChangeWeek,
  onReopenOnboarding,
}: Props) {
  const [wtInput, setWtInput] = useState('');
  const [sealMsg, setSealMsg] = useState<string | null>(null);
  const [showTrendArrow, setShowTrendArrow] = useState(false);

  const weekStart = getWeekStartMonday(logicalDate);
  const curCheckin = state.weeklyCheckins.find((c) => c.weekNumber === state.currentWeekNumber);
  const [waistInput, setWaistInput] = useState(
    curCheckin?.waistCm ? String(curCheckin.waistCm) : '',
  );
  const [walkInput, setWalkInput] = useState(
    curCheckin?.avgWalkSteps ? String(curCheckin.avgWalkSteps) : '',
  );
  const [lbmInput, setLbmInput] = useState(
    curCheckin?.leanBodyMassKg ? String(curCheckin.leanBodyMassKg) : '',
  );
  const [bfInput, setBfInput] = useState(
    curCheckin?.bodyFatPct ? String(curCheckin.bodyFatPct) : '',
  );
  const [checkinSavedMsg, setCheckinSavedMsg] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Previous opened average (fallback to startWeightKg)
  const prevAvg = state.profile.startWeightKg;
  const vault = getVaultDisplay({
    nowIsoOrDate: nowIso,
    weightLogs: state.weightLogs,
    lastOpenedAverage: prevAvg,
  });

  const weeklyNut = getWeeklyNutritionSummary(state.mealLogs, logicalDate, state.targets);
  const currentAvg = computeSevenDayAverage(state.weightLogs, logicalDate);

  // Compute 4-week waist delta if available
  const firstWaist = state.weeklyCheckins.find((c) => c.waistCm !== null)?.waistCm ?? null;
  const latestWaist = curCheckin?.waistCm ?? null;
  const waistChange4wCm =
    firstWaist !== null && latestWaist !== null && state.weeklyCheckins.length >= 2
      ? Math.round((latestWaist - firstWaist) * 10) / 10
      : null;

  const twoWeekAvgLoss =
    currentAvg.average !== null && state.profile.startWeightKg !== null
      ? Math.round(
          ((state.profile.startWeightKg - currentAvg.average) /
            Math.max(1, state.currentWeekNumber)) *
            100,
        ) / 100
      : null;

  const lbmChangeKg =
    curCheckin?.leanBodyMassKg !== null &&
    curCheckin?.leanBodyMassKg !== undefined &&
    state.profile.startLeanBodyMassKg !== null
      ? Math.round((curCheckin.leanBodyMassKg - state.profile.startLeanBodyMassKg) * 10) / 10
      : null;

  const verdict = evaluateWeeklyCoaching({
    weekNumber: state.currentWeekNumber,
    currentTargets: state.targets,
    walkGoalReachedWeek: state.walkGoalReachedWeek,
    twoWeekAvgLossPerWeek: twoWeekAvgLoss,
    lastTwoWeeklyLosses: null,
    waistChange4wCm,
    repsImprovedAtSameWeight: state.workoutLogs.length >= 3,
    consecutiveLiftDropWeeks: 0,
    weeklyRelapseCount: curCheckin?.relapseCount ?? 0,
    lbmChangeKg,
  });

  const isOpened = Boolean(curCheckin?.openedSundayVault);

  function handleWeightSubmit(e: React.FormEvent) {
    e.preventDefault();
    const val = Number(wtInput);
    if (!Number.isFinite(val) || val < 30 || val > 200) return;
    const { waterFlag } = onLogWeight(val);
    setWtInput('');
    setSealMsg(
      waterFlag
        ? '🔒 수분 보정 도장을 찍고 금고에 보관했어요 (짠 식사 72시간 내 급등 자동 제외).'
        : '🔒 금고에 안전하게 보관했어요. 진짜 7일 평균은 일요일 밤에 개봉됩니다!',
    );
  }

  function handleCheckinSave(e: React.FormEvent) {
    e.preventDefault();
    onSaveWeeklyCheckin({
      waistCm: waistInput ? Number(waistInput) : null,
      avgWalkSteps: walkInput ? Math.round(Number(walkInput)) : null,
      leanBodyMassKg: lbmInput ? Number(lbmInput) : null,
      bodyFatPct: bfInput ? Number(bfInput) : null,
    });
    setCheckinSavedMsg('✓ 이번 주 기록이 저장됐습니다.');
  }

  function handleDownloadBackup() {
    const json = exportBackupJson(state);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my1850-backup-${logicalDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onBackupDownloaded();
    setBackupMsg(`✓ my1850-backup-${logicalDate}.json 백업 파일이 저장됐습니다.`);
  }

  function handleFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = onImportBackup(text);
      setBackupMsg(res.message);
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  const arrowText =
    vault.arrow === 'down'
      ? '↘ 안정 감량 흐름'
      : vault.arrow === 'up'
        ? '↗ 상승·수분 흐름'
        : vault.arrow === 'flat'
          ? '→ 유지 흐름 (±0.1kg)'
          : '기록 4일 이상 모이면 표시';

  return (
    <div className="space-y-4">
      {/* 1. 아침 공복 체중 금고 */}
      <section className="card-surf rounded-3xl p-5 space-y-3.5 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-5 h-5 text-purple-600" />
            <h2 className="text-[17px] font-black txt-strong">아침 공복 체중 금고</h2>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-purple-500/15 text-purple-700 dark:text-purple-300 text-xs font-extrabold num">
            봉인 {vault.sealedCount} / 7일
          </span>
        </div>

        <form onSubmit={handleWeightSubmit} className="flex gap-2.5">
          <input
            type="number"
            step="0.1"
            inputMode="decimal"
            placeholder="오늘 kg"
            value={wtInput}
            onChange={(e) => setWtInput(e.target.value)}
            className="w-28 h-13 px-3 rounded-2xl sub-surf text-[17px] font-black num text-center txt-strong"
            required
          />
          <button
            type="submit"
            data-testid="seal-weight-btn"
            className="tap-target flex-1 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white text-[15.5px] font-extrabold shadow-sm"
          >
            숫자 숨기고 보관
          </button>
        </form>

        {sealMsg && (
          <div className="pop-in rounded-xl bg-purple-500/10 border border-purple-500/30 px-3.5 py-2.5 text-[13.5px] font-bold text-purple-800 dark:text-purple-200">
            {sealMsg}
          </div>
        )}

        {/* 평일 즉시 보기 = 추세 화살표만! (클로드 3R 매력 구출 1번) */}
        <div className="flex items-center justify-between text-[13px]">
          <span className="txt-muted">짠 식사 뒤 72시간 내 급등은 자동 보정</span>
          <button
            type="button"
            data-testid="trend-only-btn"
            onClick={() => setShowTrendArrow((v) => !v)}
            className="font-extrabold text-purple-600 dark:text-purple-400 underline underline-offset-2 shrink-0 ml-2"
          >
            {showTrendArrow ? '추세 숨기기' : '추세만 보기'}
          </button>
        </div>

        {showTrendArrow && (
          <div
            data-testid="trend-arrow-box"
            className="sub-surf rounded-2xl px-4 py-3 flex items-center justify-between"
          >
            <span className="text-[13.5px] font-bold txt-muted">최근 흐름 (숫자 비공개)</span>
            <span className="text-[15.5px] font-black text-emerald-600 dark:text-emerald-400">
              {arrowText}
            </span>
          </div>
        )}
      </section>

      {/* 2. 주 1회 10초 기록 (허리둘레 + 주간 산책 평균 1칸 + 4/8/12주 체성분) */}
      <section className="card-surf rounded-3xl p-5 space-y-3.5 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[17px] font-black txt-strong">주 1회 기록 (일요일 10초)</h2>
            <p className="text-[13px] txt-muted">매일 걸음을 빼지 말고 일요일 평균 1칸만 적어요</p>
          </div>
          <span className="text-xs font-extrabold txt-muted">{weekStart.slice(5)}~</span>
        </div>

        <form onSubmit={handleCheckinSave} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[13px] font-bold txt-muted">배꼽 허리둘레 (cm)</span>
              <input
                type="number"
                step="0.1"
                inputMode="decimal"
                placeholder="82.5"
                value={waistInput}
                onChange={(e) => setWaistInput(e.target.value)}
                className="w-full h-12 px-3 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[13px] font-bold txt-muted">주간 산책 평균 (보)</span>
              <input
                type="number"
                inputMode="numeric"
                placeholder={String(state.currentWalkTargetSteps)}
                value={walkInput}
                onChange={(e) => setWalkInput(e.target.value)}
                className="w-full h-12 px-3 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[12.5px] font-bold txt-muted">제지방량 kg (4·8·12주)</span>
              <input
                type="number"
                step="0.1"
                inputMode="decimal"
                placeholder="선택 입력"
                value={lbmInput}
                onChange={(e) => setLbmInput(e.target.value)}
                className="w-full h-11 px-3 rounded-xl sub-surf text-[15px] font-bold num txt-strong"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12.5px] font-bold txt-muted">체지방률 % (4·8·12주)</span>
              <input
                type="number"
                step="0.1"
                inputMode="decimal"
                placeholder="선택 입력"
                value={bfInput}
                onChange={(e) => setBfInput(e.target.value)}
                className="w-full h-11 px-3 rounded-xl sub-surf text-[15px] font-bold num txt-strong"
              />
            </label>
          </div>

          <button
            type="submit"
            className="tap-target w-full rounded-2xl sub-surf text-[15px] font-extrabold txt-strong hover:border-purple-500"
          >
            이번 주 기록 저장
          </button>
          {checkinSavedMsg && (
            <div className="text-[13px] font-bold text-emerald-600">{checkinSavedMsg}</div>
          )}
        </form>
      </section>

      {/* 3. 일요일 밤 주간 결산 & 결론 1줄 + 근거 2줄 */}
      <section className="card-surf rounded-3xl p-5 space-y-4 shadow-sm border-2 border-purple-500/40">
        <div className="flex items-center justify-between">
          <span className="text-[14px] font-black text-purple-600 dark:text-purple-400">
            {state.currentWeekNumber}주차 주간 결산
          </span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold">
            {state.steadyWeeksCount > 0
              ? `흔들림 기각 ${state.steadyWeeksCount}주`
              : '첫 주 버티는 중'}
          </span>
        </div>

        {vault.mode === 'sealed' && !isOpened ? (
          <div className="sub-surf rounded-2xl p-5 text-center space-y-2">
            <Lock className="w-7 h-7 mx-auto text-purple-500" />
            <div className="text-[16px] font-black txt-strong">
              일요일 밤에 진짜 7일 평균이 열립니다
            </div>
            <p className="text-[13.5px] txt-muted">
              평일엔 하루 출렁임에 흔들리지 않도록 숫자를 봉인해 둡니다. (현재 {vault.sealedCount}일 보관 중)
            </p>
          </div>
        ) : !isOpened ? (
          <button
            type="button"
            data-testid="open-vault-btn"
            onClick={onOpenSundayVault}
            className="tap-target w-full rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white p-6 text-center space-y-1.5 shadow-md"
          >
            <Unlock className="w-7 h-7 mx-auto" />
            <div className="text-[18px] font-black">클릭해서 일요일 금고 개봉</div>
            <div className="text-[13.5px] text-purple-100">
              7일 평균 체중과 이번 주 코치 판정을 확인하세요
            </div>
          </button>
        ) : (
          <div className="space-y-3.5 pop-in">
            <div className="flex items-baseline justify-between">
              <div>
                <div className="text-[13px] font-bold txt-muted">7일 이동평균 체중</div>
                <div className="text-[30px] leading-tight font-black num txt-strong">
                  {currentAvg.average !== null ? `${currentAvg.average} kg` : '4일 이상 기록 필요'}
                </div>
              </div>
              <div className="text-right text-[13px] font-bold txt-muted num">
                <div>주간 섭취 {weeklyNut.weeklyConsumedKcal.toLocaleString()} kcal</div>
                <div>
                  확인 나트륨 평균 {weeklyNut.knownSodiumDailyAvg} mg/일
                  {weeklyNut.unknownSodiumPacks > 0 && ` (+미표기 ${weeklyNut.unknownSodiumPacks}팩)`}
                </div>
              </div>
            </div>

            {/* 결론 1줄 + 근거 2줄 */}
            <div className="rounded-2xl bg-emerald-600 text-white p-4 space-y-1.5">
              <div className="text-[16px] font-black">판정: {verdict.headline}</div>
              <div className="text-[13.5px] text-emerald-100 leading-relaxed">
                • {verdict.reasons[0]}
                <br />• {verdict.reasons[1]}
              </div>
              {(verdict.action === 'decrease_150' || verdict.action === 'increase_150') && (
                <button
                  type="button"
                  onClick={() => onApplyCoachTarget(verdict.nextKcalTarget, verdict.nextCarbsG)}
                  className="mt-2 px-4 py-2 rounded-xl bg-white text-emerald-700 text-[13.5px] font-extrabold"
                >
                  목표 열량 {verdict.nextKcalTarget.toLocaleString()} kcal 바로 적용
                </button>
              )}
            </div>
          </div>
        )}

        {/* 개봉 직후 / 상시 원터치 JSON 백업 */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="tap-target rounded-2xl sub-surf px-3 flex items-center justify-center gap-1.5 text-[14px] font-extrabold txt-strong"
          >
            <Download className="w-4 h-4 text-emerald-600" />
            JSON 백업 저장
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="tap-target rounded-2xl sub-surf px-3 flex items-center justify-center gap-1.5 text-[14px] font-extrabold txt-strong"
          >
            <Upload className="w-4 h-4 text-sky-600" />
            백업 불러오기
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            onChange={handleFileImport}
            className="hidden"
          />
        </div>
        {backupMsg && (
          <div className="text-[13px] font-bold text-emerald-600 dark:text-emerald-400">
            {backupMsg}
          </div>
        )}
      </section>

      {/* 4. 냉동실 1탭 리필 & 앱 설정 */}
      <section className="card-surf rounded-3xl p-5 space-y-3.5 shadow-sm">
        <div className="flex items-center gap-2 text-[16px] font-black txt-strong">
          <Settings className="w-5 h-5 txt-muted" />
          <span>재고 리필 · 화면 설정</span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onRefill27}
            className="tap-target rounded-2xl sub-surf px-3 flex items-center justify-center gap-1.5 text-[14px] font-extrabold txt-strong"
          >
            <PackagePlus className="w-4 h-4 text-emerald-600" />
            건담닭 27팩 리필
          </button>
          <button
            type="button"
            onClick={onRefillWhey}
            className="tap-target rounded-2xl sub-surf px-3 flex items-center justify-center gap-1.5 text-[14px] font-extrabold txt-strong"
          >
            <PackagePlus className="w-4 h-4 text-amber-600" />
            리치초코 64스쿱
          </button>
        </div>

        <div className="flex items-center justify-between sub-surf rounded-2xl px-4 py-3">
          <span className="text-[14px] font-bold txt-strong">현재 주차 조정</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeWeek(Math.max(1, state.currentWeekNumber - 1))}
              className="w-9 h-9 rounded-xl card-surf font-black txt-strong"
            >
              −
            </button>
            <span className="w-12 text-center font-black num txt-strong">
              {state.currentWeekNumber}주차
            </span>
            <button
              type="button"
              onClick={() => onChangeWeek(Math.min(24, state.currentWeekNumber + 1))}
              className="w-9 h-9 rounded-xl card-surf font-black txt-strong"
            >
              +
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="tap-target rounded-2xl sub-surf px-3 flex items-center justify-center gap-1.5 text-[14px] font-extrabold txt-strong"
          >
            {state.theme === 'light' ? (
              <>
                <Moon className="w-4 h-4" /> 다크 모드 켜기
              </>
            ) : (
              <>
                <Sun className="w-4 h-4" /> 라이트 모드 켜기
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onReopenOnboarding}
            className="tap-target rounded-2xl sub-surf px-3 text-[14px] font-bold txt-muted"
          >
            내 기준 수치 수정
          </button>
        </div>
      </section>
    </div>
  );
}
