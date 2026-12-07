import React, { useState } from 'react';
import { AlertTriangle, CalendarPlus, Check, CheckCircle2, Clock, History, XCircle } from 'lucide-react';
import { formatDateTimeKST, formatDuration } from '@jeongcheol/core';
import { SiegeTargetForm } from './SiegeTargetForm.jsx';
import { DateTimePicker } from './DateTimePicker.jsx';

export function QuickCalculator({
  baseTimeMs,
  cap,
  rules,
  target,
  onTargetChange,
  targetTimeMs,
  onTargetTimeChange,
  result,
  onAddToTimeline,
  onRecordConsumption,
}) {
  const [recordedHint, setRecordedHint] = useState(false);
  const safeTargetTimeMs = Math.max(baseTimeMs, targetTimeMs);
  const hasSelectedTarget = Boolean(
    target?.presetId || (target?.customBaseCost !== '' && target?.customBaseCost != null)
  );

  const isExceedCap = hasSelectedTarget && result.earliest.status === 'exceeds_cap';
  const isBlocked = hasSelectedTarget && (result.cost.blockedByNoCityRule || isExceedCap);
  const bannerClass = !hasSelectedTarget
    ? 'warn'
    : isBlocked
    ? 'danger'
    : result.canAffordAtTarget
    ? 'ok'
    : 'warn';

  return (
    <div className="stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">단건 정철 소모 계산기</h2>
            <p className="card-subtitle">
              동맹 주둔지 건설, 성지 보강(난공), 선교 설치 및 성지·관문 공성 주둔지의 필요 정철과 가능 시각을 바로 계산합니다.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {onRecordConsumption && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={!hasSelectedTarget || result.cost.blockedByNoCityRule || result.cost.totalCost <= 0}
                onClick={() => {
                  onRecordConsumption({
                    targetLabel: result.cost.presetLabel,
                    totalCost: result.cost.totalCost,
                    note: result.cost.isAllianceAction
                      ? result.cost.durationHours
                        ? `준비 ${result.cost.prepareHours ?? 0}h · ${result.cost.durationHours}h 지속 · 쿨 ${result.cost.cooldownHours ?? 0}h`
                        : '동맹 시설 · 비책'
                      : result.cost.isConnected
                      ? result.cost.isEnemyZone
                        ? '관로 연결 · 타 진영 +50%'
                        : '관로 연결'
                      : `관로 미연결 ${result.cost.distanceCount}칸${
                          result.cost.isEnemyZone ? ' · 타 진영 +50%' : ''
                        }`,
                    deductFromStock: true,
                    source: '단건 계산',
                  });
                  setRecordedHint(true);
                  setTimeout(() => setRecordedHint(false), 1800);
                }}
              >
                {recordedHint ? <Check size={14} /> : <History size={14} />}
                {recordedHint ? '이력 기록됨!' : '집행 · 이력 남기기'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-gold btn-sm"
              disabled={!hasSelectedTarget}
              onClick={() => onAddToTimeline({ ...target, scheduledAt: safeTargetTimeMs })}
            >
              <CalendarPlus size={15} />
              타임라인 일정에 추가
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <SiegeTargetForm value={target} onChange={onTargetChange} rules={rules} />

          <div className="field">
            <label htmlFor="single-target-time">
              <span>집행 예정 시각 (건설 · 발동)</span>
              <Clock size={13} />
            </label>
            <DateTimePicker
              id="single-target-time"
              variant="inline"
              minTimeMs={baseTimeMs}
              valueMs={safeTargetTimeMs}
              onChange={onTargetTimeChange}
            />
          </div>

          {!hasSelectedTarget ? (
            <div className="result-banner">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '15px', color: 'var(--text-secondary)' }}>
                <Clock size={18} color="var(--icon-gold)" />
                <span>소모 항목(동둔지·성지 보강(난공)·선교 또는 성지·관문)을 선택하면 필요 정철과 가능 시각이 계산됩니다.</span>
              </div>
            </div>
          ) : (
            <div className={`result-banner ${bannerClass}`}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '16px' }}>
                {result.cost.blockedByNoCityRule ? (
                  <>
                    <XCircle size={20} color="var(--accent-crimson)" />
                    <span>동맹 보유 성지 0개일 때는 9레벨 이하만 점령 가능합니다</span>
                  </>
                ) : isExceedCap ? (
                  <>
                    <XCircle size={20} color="var(--accent-crimson)" />
                    <span>필요 정철이 보유 상한({cap.toLocaleString()})을 초과했습니다</span>
                  </>
                ) : result.canAffordAtTarget ? (
                  <>
                    <CheckCircle2 size={20} color="var(--accent-emerald)" />
                    <span>목표 시각에 정철 집행(건설 · 발동) 가능합니다</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle size={20} color="var(--accent-amber)" />
                    <span className="num">
                      목표 시각 기준 {result.deficit.toLocaleString()} 정철이 부족합니다
                    </span>
                  </>
                )}
              </div>

              {result.earliest.timeMs && !result.canAffordAtTarget && !result.cost.blockedByNoCityRule && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onTargetTimeChange(result.earliest.timeMs)}
                >
                  가능 시각({formatDateTimeKST(result.earliest.timeMs)})으로 맞추기
                </button>
              )}
            </div>

            <div className="kpi-grid num">
              <div className="kpi-box">
                <div className="kpi-label">목표 시각 예상 정철</div>
                <div className="kpi-value">
                  {result.projectedStock.toLocaleString()}
                  <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                    {' '}
                    / {cap.toLocaleString()}
                  </span>
                </div>
              </div>

              <div className="kpi-box">
                <div className="kpi-label">소모 후 잔여 / 부족</div>
                <div
                  className="kpi-value"
                  style={{
                    color: result.canAffordAtTarget ? 'var(--accent-emerald)' : 'var(--accent-amber)',
                  }}
                >
                  {result.canAffordAtTarget
                    ? `+${result.remainingAfterSiege.toLocaleString()} 여유`
                    : `-${result.deficit.toLocaleString()} 부족`}
                </div>
              </div>

              <div className="kpi-box">
                <div className="kpi-label">가장 빠른 가능 시각</div>
                <div className="kpi-value" style={{ fontSize: '15px' }}>
                  {result.earliest.status === 'ready'
                    ? '지금 바로 가능'
                    : result.earliest.status === 'exceeds_cap'
                    ? '보유 상한 초과'
                    : result.earliest.status === 'no_production'
                    ? '생산량 0 (도달 불가)'
                    : `${formatDateTimeKST(result.earliest.timeMs)} (${formatDuration(
                        result.earliest.waitMs
                      )})`}
                </div>
              </div>
            </div>

            {result.cost.isAllianceAction && result.cost.durationHours && (
              <div className="alert-line info num">
                <span>
                  🛡️ <strong>{result.cost.presetLabel}</strong> 운용 일정: 발동 준비{' '}
                  {result.cost.prepareHours ?? 0}시간(
                  <strong>
                    {formatDateTimeKST(
                      result.targetTimeMs + (result.cost.prepareHours ?? 0) * 3600000
                    )}
                  </strong>
                  {' '}보호 시작) → {result.cost.durationHours}시간 지속(
                  <strong>
                    {formatDateTimeKST(
                      result.targetTimeMs +
                        ((result.cost.prepareHours ?? 0) + result.cost.durationHours) * 3600000
                    )}
                  </strong>
                  {' '}종료)
                  {result.cost.cooldownHours ? ` · 쿨타임 ${result.cost.cooldownHours}시간` : ''}
                </span>
              </div>
            )}

            {result.overflowLoss > 0 && (
              <div className="alert-line warn num">
                <span>
                  ⚠️ 목표 시각 전에 보유 상한({cap.toLocaleString()})에 도달해{' '}
                  <strong>{result.overflowLoss.toLocaleString()} 정철</strong>이 증발합니다. 중간 공성이나 동맹 주둔지 건설을 배치해 보세요.
                </span>
              </div>
            )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
