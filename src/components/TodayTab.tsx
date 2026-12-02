import { useState } from 'react';
import { ChevronDown, ChevronUp, Plus, RotateCcw, X } from 'lucide-react';
import {
  FOOD_CATALOG,
  getTotalChickenStock,
  getTotalFriedRiceStock,
  getWheyScoops,
} from '../domain/catalog';
import { getKoreanWeekdayLabel } from '../domain/date';
import {
  compareFriedRiceSwap,
  getDailyNutritionSummary,
  getWeeklyNutritionSummary,
} from '../domain/nutrition';
import type { AppState, FoodCatalogItem, MealSlot } from '../domain/types';

interface Props {
  state: AppState;
  logicalDate: string;
  lastBanner: { text: string; tone: 'success' | 'warn' | 'info' } | null;
  onLogItem: (itemOrId: string | FoodCatalogItem, slot?: MealSlot) => void;
  onUndoLast: () => void;
  onRemoveLog: (logId: string) => void;
  onRecordRelapse: () => void;
}

const SLOT_META: Array<{ id: MealSlot; title: string; icon: string; subtitle: string }> = [
  { id: 'breakfast', title: '아침', icon: '🌅', subtitle: '단백질·건강한 지방 시동' },
  { id: 'lunch', title: '점심', icon: '☀️', subtitle: '볶음밥 하루 1팩 또는 일반식' },
  { id: 'workout_snack', title: '운동 전·후', icon: '🍫', subtitle: '리치초코 웨이 · 바나나' },
  { id: 'dinner', title: '저녁', icon: '🌙', subtitle: '통가슴살 1팩 + 밥·두부·채소' },
];

export function TodayTab({
  state,
  logicalDate,
  lastBanner,
  onLogItem,
  onUndoLast,
  onRemoveLog,
  onRecordRelapse,
}: Props) {
  const [showReason, setShowReason] = useState(false);
  const [customOpen, setCustomOpen] = useState<MealSlot | null>(null);
  const [customName, setCustomName] = useState('');
  const [customKcal, setCustomKcal] = useState('');
  const [customPro, setCustomPro] = useState('');

  const daily = getDailyNutritionSummary(state.mealLogs, logicalDate, state.targets);
  const weekly = getWeeklyNutritionSummary(state.mealLogs, logicalDate, state.targets);
  const swapKkak = compareFriedRiceSwap('fried_veg', 'fried_kkak');

  const todayLogs = state.mealLogs.filter((m) => m.logicalDate === logicalDate);
  const todayItemIds = new Set(todayLogs.map((m) => m.itemId));
  const weekdayLabel = getKoreanWeekdayLabel(logicalDate);
  // Countdown bar: starts at 100% remaining and shrinks toward 0% as meals are checked
  const remainingPct = Math.min(
    100,
    Math.max(0, (daily.remainingKcal / daily.kcalTarget) * 100),
  );
  const landed = Math.abs(daily.remainingKcal) <= 50 && daily.consumedKcal > 0;
  const overBudget = daily.remainingKcal < 0;

  const currentCheckin = state.weeklyCheckins.find((c) => c.weekNumber === state.currentWeekNumber);
  const relapseCount = currentCheckin?.relapseCount ?? 0;

  // Dynamic One-Sentence Coach
  const coachSentence = (() => {
    if (landed) {
      return '오늘 1,850 착륙 성공! 더 먹지 않고 편하게 쉬셔도 돼요.';
    }
    if (daily.isWeekend) {
      return `주말은 일반식 1끼 여유 있게, 대신 리치초코 +1스쿱으로 단백질 ${state.targets.proteinG}g만 채우세요.`;
    }
    if (daily.todayFriedRiceCount === 0 && daily.consumedKcal < 900) {
      return `점심에 깍두기 볶음밥 꺼내면 저녁 밥 +${swapKkak.extraRiceG}g 여유가 생겨요.`;
    }
    if (daily.proteinG < state.targets.proteinG - 20) {
      const needP = Math.round(state.targets.proteinG - daily.proteinG);
      return `단백질 ${needP}g 남았어요. 저녁 통가슴살·리치초코로 깔끔히 채워 볼까요?`;
    }
    return `오늘 남은 열량 ${Math.max(0, Math.round(daily.remainingKcal)).toLocaleString()} kcal 안에서 가볍게 마무리하세요.`;
  })();

  function handleCustomSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!customOpen) return;
    const kcal = Number(customKcal);
    const pro = Number(customPro) || 0;
    if (!Number.isFinite(kcal) || kcal <= 0) return;

    onLogItem(
      {
        id: `custom_${Date.now()}`,
        name: customName.trim() || '직접 입력 식사',
        shortName: customName.trim() || '직접 입력',
        category: 'custom',
        defaultSlot: customOpen,
        kcal: Math.round(kcal),
        carbsG: 0,
        proteinG: Math.round(pro * 10) / 10,
        fatG: 0,
        sodiumMg: null,
        isSaltyTrigger: false,
      },
      customOpen,
    );
    setCustomName('');
    setCustomKcal('');
    setCustomPro('');
    setCustomOpen(null);
  }

  return (
    <div className="space-y-4">
      {/* 1. 최상단 핵심: 오늘 남은 열량 카운트다운 */}
      <section className="card-surf rounded-3xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between text-[13px] font-bold">
          <span className="txt-muted">
            {logicalDate.slice(5)} ({weekdayLabel}) · {state.currentWeekNumber}주차
          </span>
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
              weekly.weeklySafe
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            {weekly.weeklySafe
              ? `주간 예산 ${weekly.weeklyKcalBudget.toLocaleString()} 안전`
              : `주간 예산 ${Math.abs(weekly.weeklyRemaining)} 초과`}
          </span>
        </div>

        {/* 대형 카운트다운 숫자 */}
        <div className="flex items-end justify-between gap-2">
          <div>
            <div className="text-[14px] font-bold txt-muted">
              {overBudget ? '오늘 목표 초과 열량' : '오늘 남은 열량 (줄여 나가기)'}
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span
                data-testid="remaining-kcal"
                className={`text-[36px] leading-none font-black num ${
                  overBudget
                    ? 'text-rose-600 dark:text-rose-400'
                    : landed
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'txt-strong'
                }`}
              >
                {overBudget
                  ? `+${Math.abs(Math.round(daily.remainingKcal)).toLocaleString()}`
                  : Math.round(daily.remainingKcal).toLocaleString()}
              </span>
              <span className="text-[16px] font-extrabold txt-muted">
                {overBudget ? 'kcal 초과' : 'kcal 남음'}
              </span>
            </div>
          </div>
          <div className="text-right">
            {landed ? (
              <span className="inline-block px-3 py-1 rounded-xl bg-emerald-600 text-white text-[13px] font-extrabold">
                착륙 성공 ✈
              </span>
            ) : (
              <div className="text-[13px] font-bold txt-muted num">
                섭취 {Math.round(daily.consumedKcal).toLocaleString()} /{' '}
                {daily.kcalTarget.toLocaleString()}
              </div>
            )}
          </div>
        </div>

        {/* 남은 열량 카운트다운 막대 (100% → 0%로 줄어듦) */}
        <div className="w-full h-3.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              overBudget ? 'bg-rose-500 w-full' : 'bg-emerald-500'
            }`}
            style={{ width: overBudget ? '100%' : `${remainingPct}%` }}
          />
        </div>

        {/* 단백질 & 나트륨 2대 보조 지표 */}
        <div className="grid grid-cols-2 gap-3">
          <div className="sub-surf rounded-2xl p-3.5 space-y-1">
            <div className="flex items-center justify-between text-[13px] font-bold txt-muted">
              <span>단백질</span>
              <span className="text-sky-600 dark:text-sky-400 num">
                {Math.round((daily.proteinG / state.targets.proteinG) * 100)}%
              </span>
            </div>
            <div className="text-[22px] font-black num txt-strong">
              {daily.proteinG}
              <span className="text-[14px] font-bold txt-muted"> / {state.targets.proteinG}g</span>
            </div>
          </div>

          <div className="sub-surf rounded-2xl p-3.5 space-y-1">
            <div className="flex items-center justify-between text-[13px] font-bold txt-muted">
              <span>나트륨 (≤2,000)</span>
            </div>
            <div
              className={`text-[22px] font-black num ${
                daily.knownSodiumMg > state.targets.sodiumGoalMg
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'txt-strong'
              }`}
            >
              {daily.knownSodiumMg.toLocaleString()}
              <span className="text-[14px] font-bold txt-muted"> mg</span>
            </div>
            {daily.unknownSodiumPacks > 0 && (
              <div className="text-[12px] font-semibold txt-muted">
                Na 미표기 {daily.unknownSodiumPacks}팩 (합산 제외)
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. 오늘의 한 문장 코치 */}
      <section className="card-surf rounded-2xl p-4 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-extrabold text-emerald-600 dark:text-emerald-400">
            오늘의 한 문장 코치
          </span>
          <button
            type="button"
            onClick={() => setShowReason((v) => !v)}
            className="inline-flex items-center gap-1 text-[13px] font-bold txt-muted"
          >
            이유 보기
            {showReason ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
        <p className="text-[17px] leading-[1.45] font-extrabold txt-strong">{coachSentence}</p>
        {showReason && (
          <div className="sub-surf rounded-xl p-3 text-[13.5px] leading-relaxed txt-muted">
            일 목표 {state.targets.dailyKcal.toLocaleString()} kcal · 볶음밥 하루 1팩 한도 · 남은 재고(볶음밥{' '}
            {getTotalFriedRiceStock(state.inventory)}팩 / 통가슴살{' '}
            {getTotalChickenStock(state.inventory)}팩 / 리치초코{' '}
            {getWheyScoops(state.inventory).toFixed(1)}스쿱). 하루 날짜 경계는 새벽 4시입니다.
          </div>
        )}
      </section>

      {/* 3. 화면 하단 고정 플로팅 도장 토스트 (스크롤 내려도 항상 보임!) */}
      {lastBanner && (
        <div className="fixed bottom-[76px] left-1/2 -translate-x-1/2 w-full max-w-[430px] px-4 z-40 pointer-events-none">
          <div
            data-testid="stamp-banner"
            className={`pointer-events-auto pop-in rounded-2xl px-4 py-3 text-white font-bold text-[13.5px] flex items-center justify-between gap-2 shadow-lg ${
              lastBanner.tone === 'warn'
                ? 'bg-amber-600'
                : lastBanner.tone === 'info'
                  ? 'bg-slate-700'
                  : 'bg-emerald-600'
            }`}
          >
            <span className="leading-snug">{lastBanner.text}</span>
            {state.mealLogs.length > 0 && (
              <button
                type="button"
                onClick={onUndoLast}
                className="inline-flex items-center gap-1 shrink-0 px-2.5 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-xs font-extrabold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                되돌리기
              </button>
            )}
          </div>
        </div>
      )}

      {/* 주말 단백질 +1스쿱 포스트잇 배지 */}
      {daily.weekendExtraScoopBadge && (
        <div className="rounded-2xl bg-amber-400/20 border border-amber-500/40 px-4 py-3 text-[14px] font-extrabold text-amber-900 dark:text-amber-200">
          📌 주말 안내: 일반식 1끼를 즐기되, 프로틴 +1스쿱 보강으로 단백질 135~140g을 지켜 주세요!
        </div>
      )}

      {/* 4. 아침 → 점심 → 운동 전·후 → 저녁 4끼니 원탭 체크 */}
      {SLOT_META.map((slot) => {
        const slotLogs = todayLogs.filter((m) => m.slot === slot.id);
        const slotKcal = Math.round(slotLogs.reduce((acc, m) => acc + m.kcal, 0));

        return (
          <section key={slot.id} className="card-surf rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-[17px] font-black txt-strong">
                  {slot.icon} {slot.title}
                </h3>
                <p className="text-[13px] txt-muted">{slot.subtitle}</p>
              </div>
              <div className="flex items-center gap-2">
                {slotKcal > 0 && (
                  <span className="text-[14px] font-extrabold text-emerald-600 dark:text-emerald-400 num">
                    −{slotKcal} kcal
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setCustomOpen(slot.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl sub-surf text-[13px] font-bold txt-muted"
                >
                  <Plus className="w-3.5 h-3.5" />
                  직접
                </button>
              </div>
            </div>

            {/* 이미 체크한 항목 칩 (1탭 삭제) */}
            {slotLogs.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {slotLogs.map((log) => (
                  <button
                    key={log.id}
                    type="button"
                    onClick={() => onRemoveLog(log.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-[13px] font-bold text-emerald-800 dark:text-emerald-200"
                    title="눌러서 취소"
                  >
                    <span>
                      ✓ {log.name} ({log.kcal})
                    </span>
                    <X className="w-3.5 h-3.5 opacity-70" />
                  </button>
                ))}
              </div>
            )}

            {/* 끼니별 원탭 버튼들 */}
            {slot.id === 'breakfast' && (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onLogItem('preset_breakfast', 'breakfast')}
                  className={`tap-target col-span-2 rounded-2xl px-4 py-3 text-left flex items-center justify-between ${
                    todayItemIds.has('preset_breakfast')
                      ? 'border-2 border-emerald-500 bg-emerald-500/10'
                      : 'sub-surf hover:border-emerald-500'
                  }`}
                >
                  <div>
                    <div className="text-[15px] font-extrabold txt-strong">
                      {todayItemIds.has('preset_breakfast') ? '✓ ' : ''}아침 기본 세트
                    </div>
                    <div className="text-[13px] txt-muted">계란 3개 · 무염 견과 25g · 방울토마토</div>
                  </div>
                  <span className="text-[15px] font-black text-emerald-600 num">407 kcal</span>
                </button>
                <button
                  type="button"
                  onClick={() => onLogItem('preset_egg_1', 'breakfast')}
                  className="tap-target sub-surf rounded-2xl px-3.5 py-2.5 text-left"
                >
                  <div className="text-[15px] font-extrabold txt-strong">계란 1개</div>
                  <div className="text-[13px] txt-muted num">72 kcal · 단 6.3g</div>
                </button>
                <button
                  type="button"
                  onClick={() => onLogItem('preset_banana', 'breakfast')}
                  className="tap-target sub-surf rounded-2xl px-3.5 py-2.5 text-left"
                >
                  <div className="text-[15px] font-extrabold txt-strong">바나나 1개</div>
                  <div className="text-[13px] txt-muted num">99 kcal · 탄 23g</div>
                </button>
              </div>
            )}

            {slot.id === 'lunch' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[13px] font-bold px-0.5">
                  <span className="txt-muted">건담닭 볶음밥 (하루 최대 1팩)</span>
                  <span
                    className={
                      daily.todayFriedRiceCount >= 1
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }
                  >
                    오늘 {daily.todayFriedRiceCount} / 1팩
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onLogItem('fried_veg', 'lunch')}
                    className="tap-target sub-surf rounded-2xl px-3.5 py-3 text-left"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[15px] font-extrabold txt-strong">야채 볶음밥</span>
                      <span className="text-[13px] font-extrabold text-emerald-600 num">
                        {state.inventory.fried_veg}팩
                      </span>
                    </div>
                    <div className="text-[13px] txt-muted num mt-0.5">460 kcal · 단 28g</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onLogItem('fried_tuna', 'lunch')}
                    className="tap-target sub-surf rounded-2xl px-3.5 py-3 text-left"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[15px] font-extrabold txt-strong">참치 볶음밥</span>
                      <span className="text-[13px] font-extrabold text-emerald-600 num">
                        {state.inventory.fried_tuna}팩
                      </span>
                    </div>
                    <div className="text-[13px] txt-muted num mt-0.5">425 kcal · Na 1,070</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onLogItem('fried_kkak', 'lunch')}
                    className="tap-target col-span-2 rounded-2xl bg-emerald-500/10 border-2 border-emerald-500/50 px-4 py-3 text-left flex items-center justify-between"
                  >
                    <div>
                      <div className="text-[16px] font-extrabold txt-strong">
                        깍두기 볶음밥{' '}
                        <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 ml-1">
                          밥 +{swapKkak.extraRiceG}g 여유
                        </span>
                      </div>
                      <div className="text-[13px] txt-muted num mt-0.5">
                        395 kcal · 단 29g · Na 900mg
                      </div>
                    </div>
                    <span className="text-[15px] font-black text-emerald-600 num">
                      {state.inventory.fried_kkak}팩
                    </span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onLogItem('eating_out_light', 'lunch')}
                    className="tap-target sub-surf rounded-xl px-2 py-2 text-center"
                  >
                    <div className="text-[13.5px] font-extrabold txt-strong">일반식 가볍게</div>
                    <div className="text-[12px] txt-muted num">500 kcal</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLogItem('eating_out_normal', 'lunch')}
                    className="tap-target sub-surf rounded-xl px-2 py-2 text-center"
                  >
                    <div className="text-[13.5px] font-extrabold txt-strong">일반식 보통</div>
                    <div className="text-[12px] txt-muted num">600 kcal</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLogItem('preset_salad_plain', 'lunch')}
                    className="tap-target sub-surf rounded-xl px-2 py-2 text-center"
                  >
                    <div className="text-[13.5px] font-extrabold txt-strong">무염 채소</div>
                    <div className="text-[12px] txt-muted num">38 kcal</div>
                  </button>
                </div>
              </div>
            )}

            {slot.id === 'workout_snack' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[13px] font-bold px-0.5">
                  <span className="txt-muted">다이마타이즈 리치 초콜릿</span>
                  <span
                    className={`num ${
                      getWheyScoops(state.inventory) <= 10
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'txt-muted'
                    }`}
                  >
                    남은 통 {getWheyScoops(state.inventory).toFixed(1)} 스쿱
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onLogItem('whey_1_5', 'workout_snack')}
                    className="tap-target sub-surf rounded-2xl px-3.5 py-3 text-left"
                  >
                    <div className="text-[15px] font-extrabold txt-strong">리치초코 1.5스쿱</div>
                    <div className="text-[13px] txt-muted num mt-0.5">210 kcal · 단 37.5g</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLogItem('whey_1_0', 'workout_snack')}
                    className="tap-target sub-surf rounded-2xl px-3.5 py-3 text-left"
                  >
                    <div className="text-[15px] font-extrabold txt-strong">리치초코 1스쿱</div>
                    <div className="text-[13px] txt-muted num mt-0.5">140 kcal · 단 25g</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLogItem('preset_banana', 'workout_snack')}
                    className="tap-target col-span-2 sub-surf rounded-2xl px-4 py-2.5 flex items-center justify-between"
                  >
                    <span className="text-[15px] font-extrabold txt-strong">바나나 1개 (운동 전 에너지)</span>
                    <span className="text-[14px] font-bold txt-muted num">99 kcal</span>
                  </button>
                </div>
              </div>
            )}

            {slot.id === 'dinner' && (
              <div className="space-y-2.5">
                <div className="text-[13px] font-bold txt-muted px-0.5">
                  건담닭 통가슴살 5종 (남은 총 {getTotalChickenStock(state.inventory)}팩)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      'chk_salt',
                      'chk_paprika',
                      'chk_pepper',
                      'chk_tandoori',
                      'chk_lamb',
                    ] as const
                  ).map((id) => {
                    const item = FOOD_CATALOG[id];
                    const qty = state.inventory[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onLogItem(id, 'dinner')}
                        className="tap-target sub-surf rounded-2xl px-3 py-2.5 text-left"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[15px] font-extrabold txt-strong">
                            {item.shortName}
                          </span>
                          <span className="text-[13px] font-extrabold text-emerald-600 num">
                            {qty}팩
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[12.5px] txt-muted num flex-wrap">
                          <span>
                            {item.kcal} kcal · 단 {item.proteinG}g
                          </span>
                          {item.sodiumMg === null && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold">
                              Na 미표기
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => onLogItem('preset_dinner_base', 'dinner')}
                    className={`tap-target rounded-2xl px-3 py-2.5 text-left ${
                      todayItemIds.has('preset_dinner_base')
                        ? 'border-2 border-emerald-500 bg-emerald-500/10'
                        : 'sub-surf border-emerald-500/40'
                    }`}
                  >
                    <div className="text-[14.5px] font-extrabold txt-strong">
                      {todayItemIds.has('preset_dinner_base') ? '✓ ' : ''}저녁 기본 세트
                    </div>
                    <div className="text-[12.5px] txt-muted num mt-0.5">밥·두부·채소 · 563 kcal</div>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onLogItem('preset_weekend_dinner', 'dinner')}
                    className="tap-target sub-surf rounded-xl px-3 py-2.5 text-left"
                  >
                    <div className="text-[14px] font-extrabold txt-strong">주말 집밥 저녁</div>
                    <div className="text-[12.5px] txt-muted num">470 kcal · 단 26g</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLogItem('eating_out_heavy', 'dinner')}
                    className="tap-target sub-surf rounded-xl px-3 py-2.5 text-left"
                  >
                    <div className="text-[14px] font-extrabold txt-strong">외식 든든 1끼</div>
                    <div className="text-[12.5px] txt-muted num">750 kcal · Na 1,500</div>
                  </button>
                </div>
              </div>
            )}
          </section>
        );
      })}

      {/* 5. 식단 이탈 기록 (굶기 금지 규칙 내장) */}
      <section className="card-surf rounded-2xl p-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-[15px] font-extrabold txt-strong">
            식단 이탈 기록 (이번 주 {relapseCount}회)
          </div>
          <div className="text-[13px] txt-muted mt-0.5">
            {relapseCount >= 2
              ? '이탈 2회+ 반복! 굶지 말고 일반식 1~2끼를 계획에 미리 넣어요.'
              : '이탈해도 다음 끼니부터 정상 복귀 (굶기·러닝 상쇄 금지)'}
          </div>
        </div>
        <button
          type="button"
          onClick={onRecordRelapse}
          className="tap-target shrink-0 px-3.5 rounded-xl sub-surf text-[13.5px] font-extrabold txt-strong"
        >
          +1 기록
        </button>
      </section>

      {/* 직접 입력 간단 모달 */}
      {customOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <form
            onSubmit={handleCustomSubmit}
            className="card-surf w-full max-w-[390px] rounded-3xl p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-black txt-strong">직접 식사 입력</h3>
              <button type="button" onClick={() => setCustomOpen(null)} className="p-1 txt-muted">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-[13px] font-bold txt-muted">음식 이름</span>
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="예: 연어 포케 / 닭갈비"
                className="w-full h-12 px-3.5 rounded-xl sub-surf text-[15px] font-bold txt-strong"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[13px] font-bold txt-muted">칼로리 (kcal)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  value={customKcal}
                  onChange={(e) => setCustomKcal(e.target.value)}
                  placeholder="550"
                  required
                  className="w-full h-12 px-3.5 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[13px] font-bold txt-muted">단백질 (g, 선택)</span>
                <input
                  type="number"
                  step="0.5"
                  inputMode="decimal"
                  value={customPro}
                  onChange={(e) => setCustomPro(e.target.value)}
                  placeholder="30"
                  className="w-full h-12 px-3.5 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
                />
              </label>
            </div>
            <button
              type="submit"
              className="tap-target w-full rounded-2xl bg-emerald-600 text-white text-[16px] font-extrabold"
            >
              추가하고 남은 열량 차감
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
