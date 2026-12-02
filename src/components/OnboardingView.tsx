import { useState } from 'react';
import { ShieldCheck, Sparkles } from 'lucide-react';
import { getLogicalDate } from '../domain/date';
import { computeWeek1RampWeight } from '../domain/workout';
import type { UserProfile } from '../domain/types';

interface Props {
  initialProfile?: UserProfile;
  onComplete: (profile: UserProfile) => void;
}

export function OnboardingView({ initialProfile, onComplete }: Props) {
  const [heightCm, setHeightCm] = useState(
    initialProfile?.heightCm ? String(initialProfile.heightCm) : '',
  );
  const [weightKg, setWeightKg] = useState(
    initialProfile?.startWeightKg ? String(initialProfile.startWeightKg) : '',
  );
  const [bodyFatPct, setBodyFatPct] = useState(
    initialProfile?.startBodyFatPct ? String(initialProfile.startBodyFatPct) : '',
  );
  const [method, setMethod] = useState(initialProfile?.measurementMethod ?? '인바디');
  const [walkSteps, setWalkSteps] = useState(
    initialProfile?.baselineWalkSteps ? String(initialProfile.baselineWalkSteps) : '',
  );
  const [bench, setBench] = useState(
    initialProfile?.initialWeights.bench ? String(initialProfile.initialWeights.bench) : '',
  );
  const [lat, setLat] = useState(
    initialProfile?.initialWeights.lat_pulldown
      ? String(initialProfile.initialWeights.lat_pulldown)
      : '',
  );
  const [leg, setLeg] = useState(
    initialProfile?.initialWeights.leg_press
      ? String(initialProfile.initialWeights.leg_press)
      : '',
  );
  const [error, setError] = useState<string | null>(null);

  const parsedBench = Number(bench);
  const parsedLat = Number(lat);
  const parsedLeg = Number(leg);
  const rampBench = parsedBench > 0 ? computeWeek1RampWeight(parsedBench, 2.5) : null;
  const rampLat = parsedLat > 0 ? computeWeek1RampWeight(parsedLat, 1) : null;
  const rampLeg = parsedLeg > 0 ? computeWeek1RampWeight(parsedLeg, 5) : null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const h = Number(heightCm);
    const w = Number(weightKg);
    const bf = Number(bodyFatPct);
    const steps = Number(walkSteps) || 4000;

    if (!Number.isFinite(h) || h < 120 || h > 230) {
      setError('키(cm)를 올바르게 입력해 주세요.');
      return;
    }
    if (!Number.isFinite(w) || w < 35 || w > 200) {
      setError('현재 체중(kg)을 올바르게 입력해 주세요.');
      return;
    }
    if (!Number.isFinite(bf) || bf < 5 || bf > 60) {
      setError('체지방률(%)을 올바르게 입력해 주세요.');
      return;
    }

    onComplete({
      heightCm: h,
      startWeightKg: w,
      startBodyFatPct: bf,
      startLeanBodyMassKg: Math.round(w * (1 - bf / 100) * 10) / 10,
      measurementMethod: method.trim() || '인바디',
      baselineWalkSteps: Math.max(0, Math.round(steps)),
      initialWeights: {
        bench: parsedBench > 0 ? parsedBench : null,
        lat_pulldown: parsedLat > 0 ? parsedLat : null,
        leg_press: parsedLeg > 0 ? parsedLeg : null,
      },
      startDate: initialProfile?.startDate ?? getLogicalDate(new Date()),
    });
  }

  return (
    <div className="min-h-screen max-w-[430px] mx-auto px-5 py-7 space-y-5">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold">
          <Sparkles className="w-3.5 h-3.5" />
          <span>MY 1850 포켓 코치 · 첫 시작 설정</span>
        </div>
        <h1 className="text-[24px] font-black txt-strong leading-tight">
          10초만 입력하면
          <br />내 맞춤 루틴이 바로 켜집니다
        </h1>
        <p className="text-[14px] txt-muted leading-relaxed">
          아침·점심·저녁을 원탭으로 체크하며 1,850 kcal에서 줄여 나가고, 운동 중량과 무릎 보호까지 자동으로 계산합니다.
        </p>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl p-3.5 bg-emerald-600/10 border border-emerald-600/25 text-[13px] text-emerald-800 dark:text-emerald-200">
        <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" />
        <span>
          입력한 신체 수치는 외부 서버로 전송되지 않고 <strong>내 휴대폰 안에만</strong> 안전하게 저장됩니다.
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <section className="card-surf rounded-2xl p-4 space-y-3.5">
          <h2 className="text-[16px] font-extrabold txt-strong">1. 현재 신체 기준</h2>
          <div className="grid grid-cols-3 gap-2.5">
            <label className="space-y-1">
              <span className="text-[13px] font-bold txt-muted">키 (cm)</span>
              <input
                type="number"
                inputMode="decimal"
                placeholder="cm"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                className="w-full h-12 px-3 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
                required
              />
            </label>
            <label className="space-y-1">
              <span className="text-[13px] font-bold txt-muted">체중 (kg)</span>
              <input
                type="number"
                step="0.1"
                inputMode="decimal"
                placeholder="kg"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className="w-full h-12 px-3 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
                required
              />
            </label>
            <label className="space-y-1">
              <span className="text-[13px] font-bold txt-muted">체지방 (%)</span>
              <input
                type="number"
                step="0.1"
                inputMode="decimal"
                placeholder="%"
                value={bodyFatPct}
                onChange={(e) => setBodyFatPct(e.target.value)}
                className="w-full h-12 px-3 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
                required
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[13px] font-bold txt-muted">측정 기기</span>
              <input
                type="text"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                placeholder="인바디"
                className="w-full h-12 px-3 rounded-xl sub-surf text-[15px] font-bold txt-strong"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[13px] font-bold txt-muted">최근 하루 평균 걸음</span>
              <input
                type="number"
                inputMode="numeric"
                placeholder="4000"
                value={walkSteps}
                onChange={(e) => setWalkSteps(e.target.value)}
                className="w-full h-12 px-3 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
              />
            </label>
          </div>
        </section>

        <section className="card-surf rounded-2xl p-4 space-y-3.5">
          <div>
            <h2 className="text-[16px] font-extrabold txt-strong">2. 예전 10회 한계 중량 (kg)</h2>
            <p className="text-[13px] txt-muted mt-0.5">
              1주차 복귀 중량(80~85%)을 안전하게 자동 계산해 드립니다.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <label className="space-y-1">
              <span className="text-[13px] font-bold txt-muted">벤치프레스</span>
              <input
                type="number"
                step="0.5"
                inputMode="decimal"
                placeholder="40"
                value={bench}
                onChange={(e) => setBench(e.target.value)}
                className="w-full h-12 px-3 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
              />
              {rampBench !== null && (
                <div className="text-[12px] font-bold text-emerald-600 num">1주 → {rampBench}kg</div>
              )}
            </label>
            <label className="space-y-1">
              <span className="text-[13px] font-bold txt-muted">랫풀다운</span>
              <input
                type="number"
                step="1"
                inputMode="decimal"
                placeholder="32"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="w-full h-12 px-3 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
              />
              {rampLat !== null && (
                <div className="text-[12px] font-bold text-emerald-600 num">1주 → {rampLat}kg</div>
              )}
            </label>
            <label className="space-y-1">
              <span className="text-[13px] font-bold txt-muted">레그프레스</span>
              <input
                type="number"
                step="5"
                inputMode="decimal"
                placeholder="80"
                value={leg}
                onChange={(e) => setLeg(e.target.value)}
                className="w-full h-12 px-3 rounded-xl sub-surf text-[16px] font-extrabold num txt-strong"
              />
              {rampLeg !== null && (
                <div className="text-[12px] font-bold text-emerald-600 num">1주 → {rampLeg}kg</div>
              )}
            </label>
          </div>
        </section>

        {error && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-4 py-3 text-[14px] font-bold text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}

        <button
          type="submit"
          className="tap-target w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-[17px] font-extrabold py-4 shadow-md"
        >
          내 1850 포켓 코치 시작하기
        </button>
      </form>
    </div>
  );
}
