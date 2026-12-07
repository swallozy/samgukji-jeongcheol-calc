import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  Gauge,
  Pause,
  Play,
  ShieldAlert,
  Target,
} from 'lucide-react';
import { formatDateTimeKST, formatDuration, SEASON_META } from '@jeongcheol/core';
import { DateTimePicker } from './DateTimePicker.jsx';
import { ConsumptionHistorySection } from './ConsumptionHistorySection.jsx';
import { getNextClockHourMs } from '../utils/time.js';

function formatCountdownMmSs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0분 00초';
  const totalSec = Math.ceil(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}분 ${String(secs).padStart(2, '0')}초`;
}

export function StatusPanel({
  allianceName,
  baseTimeMs,
  anchorTimeMs,
  anchorStock,
  autoSyncEnabled,
  onToggleAutoSync,
  liveAnchor,
  accumulatedGain,
  onBaseTimeChange,
  currentStock,
  onCurrentStockChange,
  baseHourlyRate,
  onBaseHourlyRateChange,
  effectiveStartRate,
  rawStartRate = effectiveStartRate,
  maxHourlyRate = 160,
  cap,
  onCapChange,
  timeToCap,
  targetGoalAmount,
  onTargetGoalAmountChange,
  targetReach,
  targetCheckTimeMs,
  onTargetCheckTimeChange,
  stockAtTime,
  history = [],
  onAddManualHistory,
  onRemoveHistoryItem,
  onClearHistory,
}) {
  const [forecastMode, setForecastMode] = useState('amount-to-time');
  const [copiedForecast, setCopiedForecast] = useState(false);
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [compactView, setCompactView] = useState(false);

  // 보유 정철 입력 중 10초/5초 타이머나 빈 문자열 보정과 충돌하지 않도록 로컬 초안 문자열 관리
  const [isEditingStock, setIsEditingStock] = useState(false);
  const [stockDraft, setStockDraft] = useState(currentStock === 0 ? '' : String(currentStock));

  useEffect(() => {
    if (!isEditingStock) {
      setStockDraft(currentStock === 0 ? '' : String(currentStock));
    }
  }, [currentStock, isEditingStock]);

  const fillPercent = Math.min(100, Math.max(0, (currentStock / Math.max(1, cap)) * 100));
  const boostDiff = effectiveStartRate - baseHourlyRate;
  const isImmediateRateCapped = rawStartRate > maxHourlyRate;
  const isAtMaxRate = effectiveStartRate >= maxHourlyRate;

  const quickGoalAmounts = Array.from(new Set([1500, 3000, 4500, 6000, 8000, cap])).sort(
    (a, b) => a - b
  );

  const quickCheckTimes = [
    { label: '+6시간', ms: baseTimeMs + 6 * 3600000 },
    { label: '+12시간', ms: baseTimeMs + 12 * 3600000 },
    { label: '+24시간', ms: baseTimeMs + 24 * 3600000 },
    { label: '오늘/다음 21:00', ms: getNextClockHourMs(baseTimeMs, 21, false) },
    { label: '내일 21:00', ms: getNextClockHourMs(baseTimeMs, 21, true) },
  ];

  const reachSummaryText = (() => {
    const prefix = `[${SEASON_META.name}] ${allianceName || '동맹'} 정철 도달 예상 (${currentStock.toLocaleString()} → ${targetReach.targetAmount.toLocaleString()})`;
    if (targetReach.status === 'ready') {
      return `${prefix}: ✅ 이미 목표 수량을 보유 중입니다.`;
    }
    if (targetReach.status === 'exceeds_cap') {
      return `${prefix}: ❌ 목표 수량이 보유 상한(${cap.toLocaleString()})을 초과했습니다.`;
    }
    if (targetReach.status === 'no_production') {
      return `${prefix}: ⚠️ 시간당 생산량이 0이어서 도달할 수 없습니다.`;
    }
    return `${prefix}\n• 필요량: +${targetReach.neededAmount.toLocaleString()} (생산 +${effectiveStartRate}/시간)\n• 남은 시간: ${formatDuration(
      targetReach.waitMs
    )} (${formatDateTimeKST(targetReach.timeMs)} 도달 예상)`;
  })();

  const timeSummaryText = [
    `[${SEASON_META.name}] ${allianceName || '동맹'} 특정 시각 예상 정철`,
    `• 기준(${formatDateTimeKST(baseTimeMs)}): 현재 ${currentStock.toLocaleString()} / 상한 ${cap.toLocaleString()} · 생산 +${effectiveStartRate}/시간`,
    `• 조회 시각: ${formatDateTimeKST(stockAtTime.targetTimeMs)} (${
      stockAtTime.elapsedMs > 0 ? `${formatDuration(stockAtTime.elapsedMs)} 후` : '기준 시각'
    })`,
    `• 예상 보유 정철: ${stockAtTime.projectedStock.toLocaleString()} / ${cap.toLocaleString()} (+${stockAtTime.netGain.toLocaleString()} 증가)` +
      (stockAtTime.overflowLoss > 0
        ? ` ⚠️ 상한 초과 손실 -${stockAtTime.overflowLoss.toLocaleString()}`
        : ''),
  ].join('\n');

  const handleCopyForecast = async () => {
    const text = forecastMode === 'amount-to-time' ? reachSummaryText : timeSummaryText;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedForecast(true);
    setTimeout(() => setCopiedForecast(false), 1800);
  };

  return (
    <section className="card">
      <div className={`card-header ${compactView ? 'compact' : ''}`}>
        <div>
          <h2 className="card-title">
            <Database size={18} color="var(--icon-gold)" />
            동맹 정철 현재 상태
            {autoSyncEnabled ? (
              <span className="badge badge-emerald">
                <span className="live-dot" /> 실시간 자동 동기화 중
              </span>
            ) : (
              <span className="badge badge-muted">수동 시각 고정됨</span>
            )}
          </h2>
          <p className="card-subtitle">
            {autoSyncEnabled
              ? `인게임 주기(매 5분 · :04/:09/:14...분 20초경)에 맞춰 자동 정산됩니다. (기준: ${formatDateTimeKST(
                  liveAnchor?.anchorSlotMs ?? anchorTimeMs
                )} · ${Math.floor(anchorStock).toLocaleString()})`
              : '수동 고정 모드입니다. 실시간 동기화를 켜면 5분 주기마다 보유 정철이 자동 갱신됩니다.'}
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onToggleAutoSync(!autoSyncEnabled)}
          >
            {autoSyncEnabled ? <Pause size={14} /> : <Play size={14} color="var(--accent-emerald)" />}
            {autoSyncEnabled ? '일시정지 (수동 고정)' : '실시간 5분 동기화 켜기'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setCompactView((prev) => !prev)}
          >
            {compactView ? '상세 펼치기' : '간단히 접기'}
            {compactView ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        </div>
      </div>

      {compactView ? (
        <div
          className="stock-meter"
          style={{ marginTop: '12px', paddingTop: '12px' }}
        >
          <span className="num" style={{ fontSize: '13.5px' }}>
            현재 보유 <strong style={{ color: 'var(--accent-gold-text)' }}>{currentStock.toLocaleString()}</strong> /{' '}
            {cap.toLocaleString()} · 실효 생산{' '}
            <strong style={{ color: 'var(--accent-emerald)' }}>+{effectiveStartRate}/시간</strong>
            {autoSyncEnabled && liveAnchor?.msUntilNextTick !== null && !liveAnchor?.reachedCap && (
              <span className="muted-note" style={{ marginLeft: '10px' }}>
                다음 +{liveAnchor.nextTickGain} 정산까지 {formatCountdownMmSs(liveAnchor.msUntilNextTick)}
              </span>
            )}
          </span>
          <div className="progress-track" style={{ maxWidth: '280px' }} title={`보유율 ${fillPercent.toFixed(1)}%`}>
            <div className="progress-fill" style={{ width: `${fillPercent}%` }} />
          </div>
        </div>
      ) : (
        <>

      <div className="status-grid">
        <div className="field">
          <label htmlFor="base-time-input">
            <span>기준 시각</span>
            {autoSyncEnabled ? (
              <span className="muted-note">자동 (일시정지 시 편집)</span>
            ) : (
              <Clock size={13} />
            )}
          </label>
          {autoSyncEnabled ? (
            <div
              className="dtp-trigger dtp-locked num"
              title="실시간 자동 동기화 중에는 현재 시각으로 자동 갱신됩니다. 기준 시각을 직접 설정하려면 우측 [일시정지 (수동 고정)]을 눌러 주세요."
            >
              <Clock size={13} color="var(--accent-emerald)" />
              <span>{formatDateTimeKST(baseTimeMs)}</span>
              <span className="dtp-lock-tag">실시간</span>
            </div>
          ) : (
            <DateTimePicker
              id="base-time-input"
              variant="popover"
              allowPast
              showNudge={false}
              valueMs={baseTimeMs}
              onChange={onBaseTimeChange}
              showQuickPresets={false}
            />
          )}
        </div>

        <div className="field">
          <label htmlFor="current-stock-input">
            <span>현재 보유 정철</span>
            <span className="muted-note num">/ {cap.toLocaleString()}</span>
          </label>
          <input
            id="current-stock-input"
            type="number"
            min="0"
            max={cap}
            className="input num"
            placeholder="0"
            value={stockDraft}
            onFocus={() => setIsEditingStock(true)}
            onBlur={() => {
              setIsEditingStock(false);
              const parsed = Math.max(0, Math.min(cap, Number(stockDraft) || 0));
              setStockDraft(parsed === 0 ? '' : String(parsed));
              onCurrentStockChange(parsed);
            }}
            onChange={(e) => {
              const raw = e.target.value;
              setStockDraft(raw);
              if (raw !== '') {
                const parsed = Math.max(0, Math.min(cap, Number(raw) || 0));
                onCurrentStockChange(parsed);
              } else {
                onCurrentStockChange(0);
              }
            }}
          />
          {autoSyncEnabled && accumulatedGain > 0 && (
            <span className="muted-note num" style={{ color: 'var(--accent-emerald)' }}>
              +{accumulatedGain.toLocaleString()} 자동 반영됨 ({liveAnchor?.completedTicks ?? 0}회 정산)
            </span>
          )}
          {autoSyncEnabled &&
            effectiveStartRate > 0 &&
            !liveAnchor?.reachedCap &&
            liveAnchor?.msUntilNextTick !== null && (
              <span className="muted-note num" style={{ color: 'var(--accent-gold-text)' }}>
                다음 +{liveAnchor.nextTickGain.toLocaleString()} 정산까지{' '}
                {formatCountdownMmSs(liveAnchor.msUntilNextTick)}
              </span>
            )}
        </div>

        <div className="field">
          <label htmlFor="hourly-rate-input" style={{ flexWrap: 'nowrap', gap: '8px' }}>
            <span style={{ whiteSpace: 'nowrap' }}>기본 시간당 생산량</span>
            {isImmediateRateCapped ? (
              <span className="badge badge-amber num" style={{ whiteSpace: 'nowrap' }}>
                상한 {maxHourlyRate}/h 적용
              </span>
            ) : boostDiff !== 0 ? (
              <span className="badge badge-emerald num" style={{ whiteSpace: 'nowrap' }}>
                제철소 반영 {effectiveStartRate}/h
              </span>
            ) : (
              isAtMaxRate && (
                <span className="badge badge-amber num" style={{ whiteSpace: 'nowrap' }}>
                  최대 {maxHourlyRate}/h
                </span>
              )
            )}
          </label>
          <input
            id="hourly-rate-input"
            type="number"
            min="0"
            max={maxHourlyRate}
            className="input num"
            placeholder="0"
            value={baseHourlyRate === 0 ? '' : baseHourlyRate}
            onChange={(e) => {
              const raw = e.target.value;
              const parsed = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
              const clamped = Math.min(maxHourlyRate, parsed);
              if (parsed > maxHourlyRate) {
                e.target.value = String(clamped);
              }
              onBaseHourlyRateChange(clamped);
            }}
          />
          {isImmediateRateCapped && (
            <span className="muted-note num" style={{ color: 'var(--accent-amber)' }}>
              {boostDiff !== 0 ? `제철소 반영 합산 ${rawStartRate}/h` : `합산 ${rawStartRate}/h`} →
              최대 {maxHourlyRate}/h 제한
            </span>
          )}
        </div>

        <div className="field">
          <label htmlFor="cap-input">
            <span>보유 상한</span>
            <span className="muted-note">W2 기본 10,000</span>
          </label>
          <input
            id="cap-input"
            type="number"
            min="1"
            className="input num"
            value={cap}
            onChange={(e) => onCapChange(Math.max(1, Number(e.target.value) || 1))}
          />
          <div className="chip-row">
            <button
              type="button"
              className={`chip ${cap === 10000 ? 'active' : ''}`}
              onClick={() => onCapChange(10000)}
            >
              10,000 (W2 기본)
            </button>
            <button
              type="button"
              className={`chip ${cap === 3000 ? 'active' : ''}`}
              onClick={() => onCapChange(3000)}
            >
              3,000 (초기 상한)
            </button>
          </div>
        </div>
      </div>

      {/* 접이식 성지 연결 규칙 안내 바 (설명 전용) */}
      <div className="collapsible-bar">
        <button
          type="button"
          className="collapsible-trigger"
          aria-expanded={rulesExpanded}
          onClick={() => setRulesExpanded((prev) => !prev)}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            <ShieldAlert size={15} color="var(--icon-gold)" />
            <strong style={{ fontSize: '13.5px' }}>성지 연결 규칙</strong>
            <span className="badge badge-gold">상시 적용</span>
            <span className="muted-note" style={{ margin: 0 }}>
              관로 미연결 시 레벨별 거리 페널티 누적 · 타 진영 +50%
            </span>
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12.5px', color: 'var(--text-secondary)', flexShrink: 0 }}>
            {rulesExpanded ? '접기' : '규칙 보기'}
            {rulesExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </span>
        </button>

        {rulesExpanded && (
          <div className="collapsible-body">
            <div
              style={{
                marginTop: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                fontSize: '12.5px',
                lineHeight: 1.6,
                color: 'var(--text-secondary)',
              }}
            >
              <div>
                • <strong style={{ color: 'var(--text-primary)' }}>관로 연결 여부</strong>: 아군 성지·관문과 인접 시 기본 정철만 소모하며, 미연결 시 목표 레벨 구간 단가(4~8렙 500 · 9~12렙 1,500 · 13~20렙 3,000) × 가로지른 성지 수가 누적됩니다.
              </div>
              <div>
                • <strong style={{ color: 'var(--text-primary)' }}>동맹 성지 미보유</strong>: 동맹에 성지가 없을 때는 9레벨 이하 성지만 기본 수량으로 점령할 수 있습니다.
              </div>
              <div>
                • <strong style={{ color: 'var(--text-primary)' }}>타 진영 시작 지역</strong>: 타 진영 시작 지역 성지 공격 시 공성 주둔지 정철 총량의 50%가 추가 소모됩니다. (각 공성 목표에서 개별 설정)
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="stock-meter">
        <div className="progress-track" title={`보유율 ${fillPercent.toFixed(1)}%`}>
          <div className="progress-fill" style={{ width: `${fillPercent}%` }} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '13px' }}>
          <span className="num">
            <Gauge size={14} style={{ verticalAlign: '-2px', marginRight: 5, color: 'var(--icon-gold)' }} />
            실효 생산: <strong>+{effectiveStartRate.toLocaleString()}/시간</strong>
            {isImmediateRateCapped
              ? ` (상한 ${maxHourlyRate}/시간 적용 · 합산 ${rawStartRate}/시간)`
              : isAtMaxRate
                ? ` (최대 ${maxHourlyRate}/시간)`
                : ''}
          </span>
          <span className="num" style={{ color: 'var(--text-secondary)' }}>
            상한 100% 도달:{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {timeToCap?.status === 'ready'
                ? '이미 상한 도달'
                : timeToCap?.timeMs
                ? `${formatDateTimeKST(timeToCap.timeMs)} (${formatDuration(timeToCap.waitMs)} 후)`
                : '도달 불가 (생산량 0)'}
            </strong>
          </span>
        </div>
      </div>

      <div className="target-reach-box">
        <div className="target-reach-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div className="tabs">
              <button
                type="button"
                className={`tab-btn ${forecastMode === 'amount-to-time' ? 'active' : ''}`}
                style={{ padding: '6px 11px', fontSize: '12.5px' }}
                onClick={() => setForecastMode('amount-to-time')}
              >
                <Target size={14} /> 목표 수량 → 시간
              </button>
              <button
                type="button"
                className={`tab-btn ${forecastMode === 'time-to-amount' ? 'active' : ''}`}
                style={{ padding: '6px 11px', fontSize: '12.5px' }}
                onClick={() => setForecastMode('time-to-amount')}
              >
                <CalendarClock size={14} /> 특정 시각 → 예상 정철
              </button>
            </div>
            <span className="muted-note">제철소 추가 계획 · 상한 자동 반영</span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleCopyForecast}>
            {copiedForecast ? <Check size={13} /> : <Copy size={13} />}
            {copiedForecast ? '복사됨!' : '결과 복사'}
          </button>
        </div>

        {forecastMode === 'amount-to-time' ? (
          <div className="target-reach-grid">
            <div className="field">
              <label htmlFor="target-goal-amount-input">목표 정철 수량</label>
              <input
                id="target-goal-amount-input"
                type="number"
                min="0"
                className="input num"
                placeholder="목표 수량 입력"
                value={targetGoalAmount === 0 || targetGoalAmount === '' ? '' : targetGoalAmount}
                onChange={(e) =>
                  onTargetGoalAmountChange(
                    e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0)
                  )
                }
              />
              <div className="chip-row">
                {quickGoalAmounts.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    className={`chip ${targetGoalAmount === amt ? 'active' : ''}`}
                    onClick={() => onTargetGoalAmountChange(amt)}
                  >
                    {amt === cap ? `상한(${amt.toLocaleString()})` : amt.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>

            <div className="kpi-grid num">
              <div className="kpi-box">
                <div className="kpi-label">추가 필요 정철</div>
                <div className="kpi-value" style={{ color: 'var(--accent-gold-text)' }}>
                  {!targetGoalAmount || targetGoalAmount <= 0
                    ? '-'
                    : targetReach.neededAmount > 0
                    ? `+${targetReach.neededAmount.toLocaleString()}`
                    : '0 (달성)'}
                </div>
              </div>

              <div className="kpi-box">
                <div className="kpi-label">남은 시간</div>
                <div
                  className="kpi-value"
                  style={{
                    fontSize: '17px',
                    color:
                      !targetGoalAmount || targetGoalAmount <= 0
                        ? 'var(--text-muted)'
                        : targetReach.status === 'ready'
                        ? 'var(--accent-emerald)'
                        : targetReach.status === 'exceeds_cap'
                        ? 'var(--accent-crimson)'
                        : 'var(--text-primary)',
                  }}
                >
                  {!targetGoalAmount || targetGoalAmount <= 0
                    ? '목표 입력 필요'
                    : targetReach.status === 'ready'
                    ? '이미 달성됨'
                    : targetReach.status === 'exceeds_cap'
                    ? '보유 상한 초과'
                    : targetReach.status === 'no_production'
                    ? '도달 불가 (생산 0)'
                    : formatDuration(targetReach.waitMs)}
                </div>
              </div>

              <div className="kpi-box">
                <div className="kpi-label">도달 예상 시각</div>
                <div className="kpi-value" style={{ fontSize: '15.5px' }}>
                  {!targetGoalAmount || targetGoalAmount <= 0
                    ? '-'
                    : targetReach.status === 'ready'
                    ? '지금 바로 가능'
                    : targetReach.timeMs
                    ? formatDateTimeKST(targetReach.timeMs)
                    : '-'}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div className="target-reach-grid">
              <div className="field">
                <label htmlFor="target-check-time-input">확인할 날짜 · 시각 (현재 이후)</label>
                <DateTimePicker
                  id="target-check-time-input"
                  variant="popover"
                  minTimeMs={baseTimeMs}
                  valueMs={targetCheckTimeMs}
                  onChange={onTargetCheckTimeChange}
                  showQuickPresets={false}
                />
                <div className="chip-row">
                  {quickCheckTimes.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className={`chip ${Math.abs(targetCheckTimeMs - preset.ms) < 60000 ? 'active' : ''}`}
                      onClick={() => onTargetCheckTimeChange(preset.ms)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="kpi-grid num">
                <div className="kpi-box">
                  <div className="kpi-label">예상 보유 정철</div>
                  <div className="kpi-value" style={{ color: 'var(--accent-gold-text)' }}>
                    {stockAtTime.projectedStock.toLocaleString()}
                    <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                      {' '}
                      / {cap.toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="kpi-box">
                  <div className="kpi-label">순수 증가량</div>
                  <div className="kpi-value" style={{ color: 'var(--accent-emerald)' }}>
                    +{stockAtTime.netGain.toLocaleString()}
                  </div>
                </div>

                <div className="kpi-box">
                  <div className="kpi-label">경과 시간 / 최종 속도</div>
                  <div className="kpi-value" style={{ fontSize: '14.5px' }}>
                    {stockAtTime.elapsedMs > 0 ? formatDuration(stockAtTime.elapsedMs) : '기준 시각'}
                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                      +{stockAtTime.finalRate.toLocaleString()}/시간
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {stockAtTime.overflowLoss > 0 && (
              <div className="alert-line warn num">
                <span>
                  ⚠️ 이 시각 전에 보유 상한({cap.toLocaleString()})에 도달해{' '}
                  <strong>{stockAtTime.overflowLoss.toLocaleString()} 정철</strong>이 초과 손실됩니다.
                </span>
              </div>
            )}

            {stockAtTime.isInvalidTargetTime && (
              <div className="alert-line danger">
                <span>선택한 시각이 기준 시각보다 이전이어서 기준 시각 보유량으로 표시되었습니다.</span>
              </div>
            )}
          </div>
        )}
      </div>

      <ConsumptionHistorySection
        allianceName={allianceName}
        history={history}
        onAddManualHistory={onAddManualHistory}
        onRemoveHistoryItem={onRemoveHistoryItem}
        onClearHistory={onClearHistory}
      />
        </>
      )}
    </section>
  );
}
