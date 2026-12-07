import {
  ALLIANCE_ACTION_COSTS,
  ENEMY_ZONE_MULTIPLIER,
  IRONWORKS_LEVELS,
  LEVEL_BRACKET_PENALTIES,
  SEASON_META,
  SIEGE_TARGET_PRESETS,
} from './w2Data.js';

const HOUR_MS = 3600000;
const MINUTE_MS = 60000;
const STOCK_EPS = 1e-9;

function resolveTickTiming(tickIntervalMinutes = 0, gridOffsetMs = 0) {
  const safeMinutes = Math.max(0, Number(tickIntervalMinutes) || 0);
  const tickMs = safeMinutes * MINUTE_MS;
  const normalizedOffset = tickMs > 0 ? ((gridOffsetMs % tickMs) + tickMs) % tickMs : 0;
  return { tickMinutes: safeMinutes, tickMs, normalizedOffset };
}

function slotIndexAtOrBefore(ms, tickMs, normalizedOffset) {
  return Math.floor((ms - normalizedOffset) / tickMs);
}

/**
 * 시각 값을 안전하게 epoch ms로 변환합니다.
 * @param {number|string|Date} value
 * @returns {number}
 */
export function toEpochMs(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Date.parse(value);
  return NaN;
}

/**
 * 음수/NaN 방지용 유한 숫자 정규화 헬퍼
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
export function clampNonNegative(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num;
}

function clampHourlyRate(rate, maxHourlyRate = SEASON_META.maxHourlyRate) {
  const safe = Math.max(0, Number(rate) || 0);
  const max = Number(maxHourlyRate);
  if (Number.isFinite(max) && max > 0) {
    return Math.min(max, safe);
  }
  return safe;
}

/**
 * 목표 성지·관문 레벨에 해당하는 거리 간격당 정철 증가 수치를 찾습니다.
 * (4~8레벨: 500, 9~12레벨: 1,500, 13~20레벨: 3,000)
 * @param {number|null|undefined} level
 * @param {Array<{ minLevel: number, maxLevel: number, penalty: number }>} brackets
 * @returns {{ unitCost: number, bracketLabel: string | null }}
 */
export function findBracketPenalty(level, brackets = LEVEL_BRACKET_PENALTIES) {
  const lvl = Number(level);
  if (!Number.isFinite(lvl) || lvl <= 0) {
    return { unitCost: 0, bracketLabel: null };
  }
  const matched = brackets.find((b) => lvl >= Number(b.minLevel) && lvl <= Number(b.maxLevel));
  if (!matched) return { unitCost: 0, bracketLabel: null };
  return {
    unitCost: clampNonNegative(matched.penalty, 0),
    bracketLabel: matched.label || `${matched.minLevel}~${matched.maxLevel}레벨`,
  };
}

/**
 * 목표(공성지/관문)의 총 정철 소모량을 계산합니다.
 *
 * 인게임 [성지 연결 규칙]:
 * 1. 성지 연결 규칙 적용 시 관로 연결 상태에 따라 추가 소모량 반영
 * 2. 관로 경로 기준 인접하지 않을 경우: 목표 레벨 구간 단가 × 거리 간격(칸 수) 추가 소모
 * 3. 동맹 보유 성지 0개 시: 9레벨 이하만 점령 가능하며 기본 수량만 소모
 *
 * @param {object} target
 * @param {object} [rules] 사용자 편집 기준표 및 동맹 상태 옵션
 */
export function calculateSiegeCost(target = {}, rules = {}) {
  const presets = rules.presets ?? SIEGE_TARGET_PRESETS;
  const brackets = rules.brackets ?? LEVEL_BRACKET_PENALTIES;

  const fallbackPreset =
    presets[0] ?? SIEGE_TARGET_PRESETS[0] ?? { id: 'city-4', label: '4렙 공성지', level: 4, baseCost: 500 };

  const allianceAction = ALLIANCE_ACTION_COSTS.find((item) => item.id === target.presetId) ?? null;
  const isAllianceAction = Boolean(allianceAction);

  const preset =
    target.presetId === 'custom'
      ? { id: 'custom', label: '직접 입력', level: null, baseCost: 0 }
      : target.presetId === ''
      ? { id: '', label: '목표 미선택', level: null, baseCost: 0 }
      : allianceAction
      ? {
          id: allianceAction.id,
          label: allianceAction.label,
          level: null,
          baseCost: allianceAction.cost,
          prepareHours: allianceAction.prepareHours ?? null,
          durationHours: allianceAction.durationHours ?? null,
          cooldownHours: allianceAction.cooldownHours ?? null,
        }
      : presets.find((item) => item.id === target.presetId) ?? fallbackPreset;

  const useCustomBase =
    target.presetId === 'custom' ||
    (target.customBaseCost !== undefined &&
      target.customBaseCost !== null &&
      target.customBaseCost !== '');

  const baseCost = useCustomBase
    ? clampNonNegative(target.customBaseCost, preset.baseCost)
    : preset.baseCost;

  const effectiveLevel =
    target.customLevel !== undefined && target.customLevel !== null && target.customLevel !== ''
      ? Number(target.customLevel)
      : preset.level;

  // 전역 상태(rules) 또는 개별 target의 성지 연결 규칙 활성화/보유 성지 유무 반영
  const connectionRuleActive =
    target.connectionRuleActive ?? rules.connectionRuleActive ?? true;
  const allianceHasNoCities =
    target.allianceHasNoCities ?? rules.allianceHasNoCities ?? false;

  const blockedByNoCityRule =
    allianceHasNoCities &&
    Number.isFinite(Number(effectiveLevel)) &&
    Number(effectiveLevel) > SEASON_META.noCityMaxLevel;

  const isConnected = isAllianceAction ? true : target.isConnected !== false;
  const bracketInfo = isAllianceAction
    ? { unitCost: 0, bracketLabel: null }
    : findBracketPenalty(effectiveLevel, brackets);

  const hasCustomUnitOverride =
    target.customUnitPenalty !== undefined &&
    target.customUnitPenalty !== null &&
    target.customUnitPenalty !== '';

  const unitPenalty = hasCustomUnitOverride
    ? clampNonNegative(target.customUnitPenalty, bracketInfo.unitCost)
    : bracketInfo.unitCost;

  const distanceCount = isConnected
    ? 0
    : Math.max(1, Math.floor(clampNonNegative(target.distanceCount, 1)));

  // 규칙 1(연결 규칙 미적용) 또는 규칙 3(동맹 성지 없음)이면 추가 거리 페널티 미적용
  const penaltyExemptReason = allianceHasNoCities
    ? 'no_city'
    : !connectionRuleActive
    ? 'pre_phase'
    : null;

  const penaltyCost =
    isConnected || penaltyExemptReason !== null ? 0 : distanceCount * unitPenalty;

  const isEnemyZone = isAllianceAction ? false : target.isEnemyZone === true;
  const subtotalBeforeEnemy = baseCost + penaltyCost;
  const enemySurcharge = isEnemyZone
    ? Math.round(subtotalBeforeEnemy * (ENEMY_ZONE_MULTIPLIER - 1))
    : 0;
  const extraCost = clampNonNegative(target.extraCost, 0);

  return {
    presetLabel: target.name?.trim() || preset.label,
    isAllianceAction,
    prepareHours: allianceAction?.prepareHours ?? null,
    durationHours: allianceAction?.durationHours ?? null,
    cooldownHours: allianceAction?.cooldownHours ?? null,
    level: isAllianceAction ? null : (effectiveLevel ?? null),
    bracketLabel: bracketInfo.bracketLabel,
    baseCost,
    penaltyCost,
    unitPenalty,
    distanceCount,
    isConnected,
    connectionRuleActive,
    allianceHasNoCities,
    penaltyExemptReason,
    blockedByNoCityRule,
    isEnemyZone,
    enemySurcharge,
    extraCost,
    totalCost: subtotalBeforeEnemy + enemySurcharge + extraCost,
  };
}

/**
 * 제철소/추가 생산 계획 목록을 정규화된 시간별 변동 이벤트 배열로 정리합니다.
 */
export function buildRateSchedule(boosts = [], baseTimeMs) {
  let immediateBoost = 0;
  const scheduledChanges = [];

  for (const boost of boosts) {
    if (boost?.enabled === false) continue;

    let hourlyDelta = 0;
    if (boost.hourlyDelta !== undefined && boost.hourlyDelta !== null && boost.hourlyDelta !== '') {
      hourlyDelta = Number(boost.hourlyDelta);
    } else if (boost.level) {
      const found = IRONWORKS_LEVELS.find((lvl) => lvl.level === Number(boost.level));
      hourlyDelta = found ? found.hourlyGain : 0;
    }

    if (!Number.isFinite(hourlyDelta) || hourlyDelta === 0) continue;

    const count = Math.max(1, Math.floor(clampNonNegative(boost.count, 1)));
    const totalDelta = hourlyDelta * count;
    const effectiveMs = boost.effectiveAt ? toEpochMs(boost.effectiveAt) : NaN;

    if (!Number.isFinite(effectiveMs) || effectiveMs <= baseTimeMs) {
      immediateBoost += totalDelta;
    } else {
      scheduledChanges.push({
        timeMs: effectiveMs,
        delta: totalDelta,
        label: boost.label || `제철소 ${boost.level || ''}렙 ×${count}`.trim(),
      });
    }
  }

  scheduledChanges.sort((a, b) => a.timeMs - b.timeMs);
  return { immediateBoost, scheduledChanges };
}

/**
 * [startMs, endMs] 구간 동안 보유 상한과 구간별 생산량 변화를 반영해
 * 최종 보유량과 상한 초과로 증발한 손실량을 계산합니다.
 * tickIntervalMinutes > 0이면 고정 정산 격자(+gridOffsetMs)에 맞춰 계단 정산합니다.
 */
function advanceStock({
  startMs,
  endMs,
  initialStock,
  initialRate,
  initialRawRate,
  cap,
  scheduledChanges,
  tickIntervalMinutes = 0,
  gridOffsetMs = 0,
  maxHourlyRate = SEASON_META.maxHourlyRate,
}) {
  const startRawRate = Number.isFinite(Number(initialRawRate)) ? Number(initialRawRate) : initialRate;
  if (endMs <= startMs) {
    const clamped = Math.min(cap, initialStock);
    return {
      stock: clamped,
      overflow: Math.max(0, initialStock - clamped),
      finalRate: clampHourlyRate(startRawRate, maxHourlyRate),
      finalRawRate: startRawRate,
    };
  }

  const { tickMinutes, tickMs, normalizedOffset } = resolveTickTiming(
    tickIntervalMinutes,
    gridOffsetMs
  );

  if (tickMs > 0) {
    const startK = slotIndexAtOrBefore(startMs, tickMs, normalizedOffset);
    const endK = slotIndexAtOrBefore(endMs, tickMs, normalizedOffset);
    let cursorK = startK;
    let stock = Math.min(cap, initialStock);
    let overflow = Math.max(0, initialStock - stock);
    let rawRate = startRawRate;
    let currentRate = clampHourlyRate(rawRate, maxHourlyRate);
    const postTickRateChanges = [];

    const applyTickGain = (tickCount) => {
      if (tickCount <= 0 || currentRate <= 0) return;
      const gained = (currentRate * tickCount * tickMinutes) / 60;
      const nextRaw = stock + gained;
      if (nextRaw > cap) {
        overflow += nextRaw - cap;
        stock = cap;
      } else {
        stock = nextRaw;
      }
    };

    for (const change of scheduledChanges) {
      if (change.timeMs <= startMs) continue;
      const changeK = Math.ceil((change.timeMs - normalizedOffset) / tickMs);
      if (changeK > endK) {
        if (change.timeMs <= endMs) {
          postTickRateChanges.push(change);
        }
        continue;
      }
      if (changeK - 1 > cursorK) {
        applyTickGain(changeK - 1 - cursorK);
        cursorK = changeK - 1;
      }
      rawRate = Math.max(0, rawRate + change.delta);
      currentRate = clampHourlyRate(rawRate, maxHourlyRate);
    }

    if (endK > cursorK) {
      applyTickGain(endK - cursorK);
    }

    for (const change of postTickRateChanges) {
      rawRate = Math.max(0, rawRate + change.delta);
      currentRate = clampHourlyRate(rawRate, maxHourlyRate);
    }

    return { stock, overflow, finalRate: currentRate, finalRawRate: rawRate };
  }

  let cursorMs = startMs;
  let stock = Math.min(cap, initialStock);
  let overflow = Math.max(0, initialStock - stock);
  let rawRate = startRawRate;
  let currentRate = clampHourlyRate(rawRate, maxHourlyRate);

  for (const change of scheduledChanges) {
    if (change.timeMs <= startMs) continue;
    if (change.timeMs >= endMs) break;

    if (change.timeMs > cursorMs) {
      const elapsedHours = (change.timeMs - cursorMs) / HOUR_MS;
      const gained = currentRate * elapsedHours;
      const nextRaw = stock + gained;
      if (nextRaw > cap) {
        overflow += nextRaw - cap;
        stock = cap;
      } else {
        stock = nextRaw;
      }
      cursorMs = change.timeMs;
    }
    rawRate = Math.max(0, rawRate + change.delta);
    currentRate = clampHourlyRate(rawRate, maxHourlyRate);
  }

  if (endMs > cursorMs) {
    const elapsedHours = (endMs - cursorMs) / HOUR_MS;
    const gained = currentRate * elapsedHours;
    const nextRaw = stock + gained;
    if (nextRaw > cap) {
      overflow += nextRaw - cap;
      stock = cap;
    } else {
      stock = nextRaw;
    }
  }

  return { stock, overflow, finalRate: currentRate, finalRawRate: rawRate };
}

/**
 * 현재 시점 startMs, 보유량 initialStock에서 목표 비용 requiredCost에
 * 가장 먼저 도달하는 시각(epoch ms)을 반환합니다.
 */
export function findEarliestAffordableTime({
  startMs,
  initialStock,
  initialRate,
  initialRawRate,
  cap,
  requiredCost,
  scheduledChanges = [],
  tickIntervalMinutes = 0,
  gridOffsetMs = 0,
  waitBaseMs,
  maxHourlyRate = SEASON_META.maxHourlyRate,
}) {
  const safeWaitBase = Number.isFinite(waitBaseMs) ? waitBaseMs : startMs;
  const startRawRate = Number.isFinite(Number(initialRawRate)) ? Number(initialRawRate) : initialRate;
  const displayInitialStock = Math.floor(Math.min(cap, initialStock) + STOCK_EPS);
  if (requiredCost <= displayInitialStock) {
    return { status: 'ready', timeMs: safeWaitBase, waitMs: 0 };
  }
  if (requiredCost > cap) {
    return { status: 'exceeds_cap', timeMs: null, waitMs: null };
  }

  const { tickMinutes, tickMs, normalizedOffset } = resolveTickTiming(
    tickIntervalMinutes,
    gridOffsetMs
  );

  if (tickMs > 0) {
    const startK = slotIndexAtOrBefore(startMs, tickMs, normalizedOffset);
    let cursorK = startK;
    let stock = Math.min(cap, initialStock);
    let rawRate = startRawRate;
    let currentRate = clampHourlyRate(rawRate, maxHourlyRate);

    const resolveTicksInSegment = (rate, maxTicks) => {
      if (rate <= 0) return null;
      let neededTicks = Math.max(
        1,
        Math.ceil(((requiredCost - stock - STOCK_EPS) * 60) / (rate * tickMinutes))
      );
      while (stock + (rate * neededTicks * tickMinutes) / 60 + STOCK_EPS < requiredCost) {
        neededTicks += 1;
      }
      if (neededTicks > maxTicks) return null;
      const exactTickMs = (cursorK + neededTicks) * tickMs + normalizedOffset;
      const minuteAlignedMs = Math.max(
        safeWaitBase,
        Math.ceil(exactTickMs / MINUTE_MS) * MINUTE_MS
      );
      return {
        status: 'wait',
        timeMs: minuteAlignedMs,
        exactTickMs,
        waitMs: Math.max(0, minuteAlignedMs - safeWaitBase),
      };
    };

    for (const change of scheduledChanges) {
      if (change.timeMs <= startMs) continue;
      const changeK = Math.ceil((change.timeMs - normalizedOffset) / tickMs);
      const preTicks = changeK - 1 - cursorK;
      if (preTicks > 0) {
        const hit = resolveTicksInSegment(currentRate, preTicks);
        if (hit) return hit;
        stock = Math.min(cap, stock + (currentRate * preTicks * tickMinutes) / 60);
        cursorK = changeK - 1;
      }
      rawRate = Math.max(0, rawRate + change.delta);
      currentRate = clampHourlyRate(rawRate, maxHourlyRate);
    }

    const hit = resolveTicksInSegment(currentRate, Infinity);
    if (hit) return hit;
    return { status: 'no_production', timeMs: null, waitMs: null };
  }

  let cursorMs = startMs;
  let stock = Math.min(cap, initialStock);
  let rawRate = startRawRate;
  let currentRate = clampHourlyRate(rawRate, maxHourlyRate);

  for (const change of scheduledChanges) {
    if (change.timeMs <= startMs) continue;
    const segHours = (change.timeMs - cursorMs) / HOUR_MS;
    const segGain = currentRate * segHours;

    if (currentRate > 0 && stock + segGain >= requiredCost) {
      const neededHours = (requiredCost - stock) / currentRate;
      const reachMs = Math.ceil(cursorMs + neededHours * HOUR_MS);
      return { status: 'wait', timeMs: reachMs, waitMs: Math.max(0, reachMs - safeWaitBase) };
    }

    stock = Math.min(cap, stock + segGain);
    cursorMs = change.timeMs;
    rawRate = Math.max(0, rawRate + change.delta);
    currentRate = clampHourlyRate(rawRate, maxHourlyRate);
  }

  if (currentRate <= 0) {
    return { status: 'no_production', timeMs: null, waitMs: null };
  }

  const neededHours = (requiredCost - stock) / currentRate;
  const reachMs = Math.ceil(cursorMs + neededHours * HOUR_MS);
  return { status: 'wait', timeMs: reachMs, waitMs: Math.max(0, reachMs - safeWaitBase) };
}

/**
 * 특정 시각(targetTime)에 보유하게 될 예상 정철 수량, 순증가량, 상한 손실량을 계산합니다.
 */
export function calculateStockAtTime({
  currentStock = 0,
  baseHourlyRate = SEASON_META.defaultHourlyRate,
  cap = SEASON_META.defaultCap,
  baseTime = Date.now(),
  targetTime,
  boosts = [],
  tickIntervalMinutes = 0,
  gridOffsetMs = 0,
  tickBaseTime,
  maxHourlyRate = SEASON_META.maxHourlyRate,
} = {}) {
  const baseMs = toEpochMs(baseTime);
  const parsedTickBase = tickBaseTime ? toEpochMs(tickBaseTime) : NaN;
  const tickBaseMs = Number.isFinite(parsedTickBase) ? parsedTickBase : baseMs;
  const targetMs = targetTime ? toEpochMs(targetTime) : baseMs;
  const safeCap = Math.max(1, clampNonNegative(cap, SEASON_META.defaultCap));
  const safeExactStock = Math.min(safeCap, clampNonNegative(currentStock, 0));
  const displayStock = Math.floor(safeExactStock + STOCK_EPS);
  const safeBaseRate = clampHourlyRate(clampNonNegative(baseHourlyRate, 0), maxHourlyRate);

  const { immediateBoost, scheduledChanges } = buildRateSchedule(boosts, tickBaseMs);
  const rawStartRate = Math.max(0, safeBaseRate + immediateBoost);
  const effectiveStartRate = clampHourlyRate(rawStartRate, maxHourlyRate);

  const isInvalidTargetTime = !Number.isFinite(targetMs) || targetMs < baseMs;
  const evalEndMs = isInvalidTargetTime ? baseMs : targetMs;

  const { stock: exactProjected, overflow, finalRate } = advanceStock({
    startMs: tickBaseMs,
    endMs: evalEndMs,
    initialStock: safeExactStock,
    initialRate: effectiveStartRate,
    initialRawRate: rawStartRate,
    cap: safeCap,
    scheduledChanges,
    tickIntervalMinutes,
    gridOffsetMs,
    maxHourlyRate,
  });

  const projectedStock = Math.floor(exactProjected + STOCK_EPS);
  const overflowLoss = Math.floor(overflow + STOCK_EPS);

  return {
    baseTimeMs: baseMs,
    tickBaseTimeMs: tickBaseMs,
    targetTimeMs: evalEndMs,
    elapsedMs: Math.max(0, evalEndMs - baseMs),
    isInvalidTargetTime,
    currentStock: displayStock,
    exactStock: safeExactStock,
    cap: safeCap,
    maxHourlyRate,
    rawStartRate,
    effectiveStartRate,
    finalRate,
    projectedStock,
    exactProjected,
    netGain: projectedStock - displayStock,
    overflowLoss,
    reachedCap: projectedStock >= safeCap,
    scheduledChanges,
  };
}

/**
 * 단건 공성 계산기
 */
export function calculateSingleSiege({
  currentStock = 0,
  baseHourlyRate = SEASON_META.defaultHourlyRate,
  cap = SEASON_META.defaultCap,
  baseTime = Date.now(),
  targetTime,
  target = {},
  boosts = [],
  rules = {},
  tickIntervalMinutes = 0,
  gridOffsetMs = 0,
  tickBaseTime,
  maxHourlyRate = SEASON_META.maxHourlyRate,
} = {}) {
  const projection = calculateStockAtTime({
    currentStock,
    baseHourlyRate,
    cap,
    baseTime,
    targetTime,
    boosts,
    tickIntervalMinutes,
    gridOffsetMs,
    tickBaseTime,
    maxHourlyRate,
  });

  const cost = calculateSiegeCost(target, rules);
  const remainingAfterSiege = projection.projectedStock - cost.totalCost;
  const deficit = Math.max(0, cost.totalCost - projection.projectedStock);

  const earliest = findEarliestAffordableTime({
    startMs: projection.tickBaseTimeMs,
    waitBaseMs: projection.baseTimeMs,
    initialStock: projection.exactStock,
    initialRate: projection.effectiveStartRate,
    initialRawRate: projection.rawStartRate,
    cap: projection.cap,
    requiredCost: cost.totalCost,
    scheduledChanges: projection.scheduledChanges,
    tickIntervalMinutes,
    gridOffsetMs,
    maxHourlyRate,
  });

  return {
    baseTimeMs: projection.baseTimeMs,
    targetTimeMs: projection.targetTimeMs,
    isInvalidTargetTime: projection.isInvalidTargetTime,
    currentStock: projection.currentStock,
    cap: projection.cap,
    maxHourlyRate: projection.maxHourlyRate,
    rawStartRate: projection.rawStartRate,
    effectiveStartRate: projection.effectiveStartRate,
    finalRate: projection.finalRate,
    cost,
    projectedStock: projection.projectedStock,
    exactProjected: projection.exactProjected,
    overflowLoss: projection.overflowLoss,
    canAffordAtTarget: remainingAfterSiege >= 0,
    remainingAfterSiege,
    deficit,
    earliest,
  };
}

/**
 * 목표 정철 수량(targetAmount)까지 모으는 데 걸리는 시간과 달성 예상 시각을 계산합니다.
 */
export function calculateTargetReach({
  currentStock = 0,
  baseHourlyRate = SEASON_META.defaultHourlyRate,
  cap = SEASON_META.defaultCap,
  baseTime = Date.now(),
  targetAmount = 6000,
  boosts = [],
  tickIntervalMinutes = 0,
  gridOffsetMs = 0,
  tickBaseTime,
  maxHourlyRate = SEASON_META.maxHourlyRate,
} = {}) {
  const baseMs = toEpochMs(baseTime);
  const parsedTickBase = tickBaseTime ? toEpochMs(tickBaseTime) : NaN;
  const tickBaseMs = Number.isFinite(parsedTickBase) ? parsedTickBase : baseMs;
  const safeCap = Math.max(1, clampNonNegative(cap, SEASON_META.defaultCap));
  const safeExactStock = Math.min(safeCap, clampNonNegative(currentStock, 0));
  const displayStock = Math.floor(safeExactStock + STOCK_EPS);
  const safeBaseRate = clampHourlyRate(clampNonNegative(baseHourlyRate, 0), maxHourlyRate);
  const safeTarget = clampNonNegative(targetAmount, 0);

  const { immediateBoost, scheduledChanges } = buildRateSchedule(boosts, tickBaseMs);
  const rawStartRate = Math.max(0, safeBaseRate + immediateBoost);
  const effectiveStartRate = clampHourlyRate(rawStartRate, maxHourlyRate);
  const neededAmount = Math.max(0, safeTarget - displayStock);

  const reach = findEarliestAffordableTime({
    startMs: tickBaseMs,
    waitBaseMs: baseMs,
    initialStock: safeExactStock,
    initialRate: effectiveStartRate,
    initialRawRate: rawStartRate,
    cap: safeCap,
    requiredCost: safeTarget,
    scheduledChanges,
    tickIntervalMinutes,
    gridOffsetMs,
    maxHourlyRate,
  });

  return {
    baseTimeMs: baseMs,
    currentStock: displayStock,
    cap: safeCap,
    maxHourlyRate,
    targetAmount: safeTarget,
    neededAmount,
    rawStartRate,
    effectiveStartRate,
    ...reach,
  };
}

export function alignToTickGrid(epochMs, tickMs, gridOffsetMs = 0) {
  if (!Number.isFinite(tickMs) || tickMs <= 0) return epochMs;
  const normalizedOffset = ((gridOffsetMs % tickMs) + tickMs) % tickMs;
  return Math.floor((epochMs - normalizedOffset) / tickMs) * tickMs + normalizedOffset;
}

/**
 * 기준 시점(anchorTimeMs)과 기준 보유량(anchorStock)을 바탕으로
 * 현재 시각(nowMs) 기준의 누적 보유 정철을 계산합니다.
 * - tickIntervalMinutes > 0 (기본 5분): 고정 시계 주기(+gridOffsetMs)에 맞춰 일괄 정산
 * - tickIntervalMinutes === 0: 연속/실시간 정산
 */
export function resolveLiveAnchorStock({
  anchorStock = 0,
  anchorTimeMs = Date.now(),
  nowMs = Date.now(),
  baseHourlyRate = SEASON_META.defaultHourlyRate,
  cap = SEASON_META.defaultCap,
  boosts = [],
  tickIntervalMinutes = SEASON_META.tickIntervalMinutes ?? 5,
  alignToClockGrid = true,
  gridOffsetMs = 0,
  maxHourlyRate = SEASON_META.maxHourlyRate,
} = {}) {
  const safeAnchorMs = toEpochMs(anchorTimeMs);
  const safeNowMs = toEpochMs(nowMs);
  const effectiveNowMs = Number.isFinite(safeNowMs) ? safeNowMs : Date.now();
  const effectiveAnchorMs = Number.isFinite(safeAnchorMs) ? safeAnchorMs : effectiveNowMs;
  const safeTickMinutes = Math.max(0, Number(tickIntervalMinutes) || 0);
  const tickMs = safeTickMinutes * MINUTE_MS;

  const anchorSlotMs =
    tickMs > 0 && alignToClockGrid
      ? alignToTickGrid(effectiveAnchorMs, tickMs, gridOffsetMs)
      : effectiveAnchorMs;
  const nowSlotMs =
    tickMs > 0 && alignToClockGrid
      ? alignToTickGrid(effectiveNowMs, tickMs, gridOffsetMs)
      : effectiveNowMs;

  if (effectiveNowMs <= effectiveAnchorMs || (tickMs > 0 && nowSlotMs <= anchorSlotMs)) {
    const safeCap = Math.max(1, clampNonNegative(cap, SEASON_META.defaultCap));
    const safeStock = Math.min(safeCap, clampNonNegative(anchorStock, 0));
    const nextTick =
      tickMs > 0
        ? alignToClockGrid
          ? nowSlotMs + tickMs
          : effectiveAnchorMs + tickMs
        : null;
    const nextProjection =
      nextTick !== null
        ? calculateStockAtTime({
            currentStock: safeStock,
            baseHourlyRate,
            cap: safeCap,
            baseTime: anchorSlotMs,
            targetTime: nextTick,
            boosts,
            tickIntervalMinutes: safeTickMinutes,
            gridOffsetMs: alignToClockGrid ? gridOffsetMs : anchorSlotMs,
            maxHourlyRate,
          })
        : null;

    return {
      anchorTimeMs: effectiveAnchorMs,
      anchorSlotMs,
      nowMs: effectiveNowMs,
      evalTimeMs: anchorSlotMs,
      elapsedMs: 0,
      tickIntervalMinutes: safeTickMinutes,
      completedTicks: 0,
      nextTickTimeMs: nextTick,
      msUntilNextTick: nextTick !== null ? Math.max(0, nextTick - effectiveNowMs) : null,
      nextTickGain: nextProjection ? Math.max(0, nextProjection.projectedStock - Math.floor(safeStock)) : 0,
      currentStock: Math.floor(safeStock),
      exactStock: safeStock,
      accumulatedGain: 0,
      overflowLoss: 0,
      reachedCap: safeStock >= safeCap,
    };
  }

  const completedTicks =
    tickMs > 0
      ? Math.max(0, Math.floor((nowSlotMs - anchorSlotMs) / tickMs))
      : 0;
  const evalTimeMs =
    tickMs > 0 ? anchorSlotMs + completedTicks * tickMs : effectiveNowMs;

  const projection = calculateStockAtTime({
    currentStock: anchorStock,
    baseHourlyRate,
    cap,
    baseTime: anchorSlotMs,
    targetTime: evalTimeMs,
    boosts,
    tickIntervalMinutes: safeTickMinutes,
    gridOffsetMs: alignToClockGrid ? gridOffsetMs : anchorSlotMs,
    maxHourlyRate,
  });

  let nextTickTimeMs = null;
  let msUntilNextTick = null;
  let nextTickGain = 0;

  if (tickMs > 0) {
    nextTickTimeMs = anchorSlotMs + (completedTicks + 1) * tickMs;
    msUntilNextTick = Math.max(0, nextTickTimeMs - effectiveNowMs);
    const nextProjection = calculateStockAtTime({
      currentStock: anchorStock,
      baseHourlyRate,
      cap,
      baseTime: anchorSlotMs,
      targetTime: nextTickTimeMs,
      boosts,
      tickIntervalMinutes: safeTickMinutes,
      gridOffsetMs: alignToClockGrid ? gridOffsetMs : anchorSlotMs,
      maxHourlyRate,
    });
    nextTickGain = Math.max(0, nextProjection.projectedStock - projection.projectedStock);
  }

  return {
    anchorTimeMs: effectiveAnchorMs,
    anchorSlotMs,
    nowMs: effectiveNowMs,
    evalTimeMs,
    elapsedMs: projection.elapsedMs,
    tickIntervalMinutes: safeTickMinutes,
    completedTicks,
    nextTickTimeMs,
    msUntilNextTick,
    nextTickGain,
    currentStock: projection.projectedStock,
    exactStock: projection.exactProjected,
    accumulatedGain: projection.netGain,
    overflowLoss: projection.overflowLoss,
    reachedCap: projection.reachedCap,
  };
}

/**
 * 연쇄 공성 타임라인 시뮬레이터
 * 첫 번째 성지를 점령하고 나면(step 0 이후) 동맹에 성지가 1개 이상 생기므로
 * allianceHasNoCities는 첫 유효 단계에만 적용되고 이후 단계부터는 성지 연결 규칙이 적용됩니다.
 */
export function simulateTimeline({
  currentStock = 0,
  baseHourlyRate = SEASON_META.defaultHourlyRate,
  cap = SEASON_META.defaultCap,
  baseTime = Date.now(),
  events = [],
  boosts = [],
  rules = {},
  preserveOrder = false,
  tickIntervalMinutes = 0,
  gridOffsetMs = 0,
  tickBaseTime,
  maxHourlyRate = SEASON_META.maxHourlyRate,
} = {}) {
  const baseMs = toEpochMs(baseTime);
  const parsedTickBase = tickBaseTime ? toEpochMs(tickBaseTime) : NaN;
  const tickBaseMs = Number.isFinite(parsedTickBase) ? parsedTickBase : baseMs;
  const safeCap = Math.max(1, clampNonNegative(cap, SEASON_META.defaultCap));
  const safeExactStock = Math.min(safeCap, clampNonNegative(currentStock, 0));
  const displayStock = Math.floor(safeExactStock + STOCK_EPS);
  const safeBaseRate = clampHourlyRate(clampNonNegative(baseHourlyRate, 0), maxHourlyRate);

  const { immediateBoost, scheduledChanges } = buildRateSchedule(boosts, tickBaseMs);
  let rawRate = Math.max(0, safeBaseRate + immediateBoost);
  const effectiveStartRate = clampHourlyRate(rawRate, maxHourlyRate);

  const mappedEvents = events
    .filter((ev) => ev && ev.enabled !== false)
    .map((ev, index) => {
      const scheduledMs = toEpochMs(ev.scheduledAt);
      return {
        ...ev,
        originalIndex: index,
        scheduledMs: Number.isFinite(scheduledMs) ? scheduledMs : baseMs,
      };
    });

  const normalizedEvents = preserveOrder
    ? mappedEvents
    : [...mappedEvents].sort((a, b) => a.scheduledMs - b.scheduledMs || a.originalIndex - b.originalIndex);

  let cursorMs = baseMs;
  let cursorTickMs = tickBaseMs;
  let stock = safeExactStock;
  let currentRate = effectiveStartRate;
  let totalCost = 0;
  let totalOverflow = 0;
  let hasShortage = false;
  let hasCapExceed = false;
  let hasNoCityRuleBlock = false;
  let hasAllianceCityYet = !(rules.allianceHasNoCities ?? false);

  const steps = normalizedEvents.map((ev) => {
    const isBeforeBase = ev.scheduledMs < baseMs;
    const stepEndMs = Math.max(cursorMs, ev.scheduledMs);
    const stepRules = {
      ...rules,
      allianceHasNoCities: !hasAllianceCityYet,
    };
    const cost = calculateSiegeCost(ev, stepRules);

    const earliest = findEarliestAffordableTime({
      startMs: cursorTickMs,
      waitBaseMs: cursorMs,
      initialStock: stock,
      initialRate: currentRate,
      initialRawRate: rawRate,
      cap: safeCap,
      requiredCost: cost.totalCost,
      scheduledChanges,
      tickIntervalMinutes,
      gridOffsetMs,
      maxHourlyRate,
    });

    const advanced = advanceStock({
      startMs: cursorTickMs,
      endMs: stepEndMs,
      initialStock: stock,
      initialRate: currentRate,
      initialRawRate: rawRate,
      cap: safeCap,
      scheduledChanges,
      tickIntervalMinutes,
      gridOffsetMs,
      maxHourlyRate,
    });

    const exactBeforeSpend = advanced.stock;
    const availableBeforeSpend = Math.floor(exactBeforeSpend + STOCK_EPS);
    const overflowOnLeg = Math.floor(advanced.overflow + STOCK_EPS);
    const deficit = Math.max(0, cost.totalCost - availableBeforeSpend);
    const affordable = deficit === 0;
    const exceedsCap = cost.totalCost > safeCap;

    const exactAfterSpend = affordable
      ? Math.max(0, exactBeforeSpend - cost.totalCost)
      : 0;
    const afterSpend = affordable ? availableBeforeSpend - cost.totalCost : 0;

    if (!affordable) hasShortage = true;
    if (exceedsCap) hasCapExceed = true;
    if (cost.blockedByNoCityRule) hasNoCityRuleBlock = true;

    // 첫 성지 점령 성공(규칙 위반 아님) 이후에는 동맹이 성지를 보유한 것으로 간주
    if (!cost.blockedByNoCityRule) {
      hasAllianceCityYet = true;
    }

    totalCost += cost.totalCost;
    totalOverflow += overflowOnLeg;

    cursorMs = stepEndMs;
    cursorTickMs = Math.max(cursorTickMs, stepEndMs);
    stock = exactAfterSpend;
    rawRate = advanced.finalRawRate;
    currentRate = advanced.finalRate;

    return {
      id: ev.id ?? `step-${ev.originalIndex}`,
      scheduledMs: ev.scheduledMs,
      waitFromBaseMs: Math.max(0, stepEndMs - baseMs),
      isBeforeBase,
      cost,
      rateAtStep: currentRate,
      availableBeforeSpend,
      overflowOnLeg,
      affordable,
      exceedsCap,
      deficit,
      afterSpend,
      earliest,
    };
  });

  const timeToFull = findEarliestAffordableTime({
    startMs: cursorTickMs,
    waitBaseMs: cursorMs,
    initialStock: stock,
    initialRate: currentRate,
    initialRawRate: rawRate,
    cap: safeCap,
    requiredCost: safeCap,
    scheduledChanges,
    tickIntervalMinutes,
    gridOffsetMs,
    maxHourlyRate,
  });

  return {
    baseTimeMs: baseMs,
    currentStock: displayStock,
    cap: safeCap,
    maxHourlyRate,
    effectiveStartRate,
    finalRate: currentRate,
    scheduledChanges,
    steps,
    summary: {
      stepCount: steps.length,
      totalCost,
      totalOverflow,
      hasShortage,
      hasCapExceed,
      hasNoCityRuleBlock,
      hasAnyOverflow: totalOverflow > 0,
      finalStock: Math.floor(stock + STOCK_EPS),
      totalWaitMs: steps.length > 0 ? steps[steps.length - 1].waitFromBaseMs : 0,
      timeToFull,
    },
  };
}

/**
 * 입력된 공성 루트 순서대로 "정철이 모이는 즉시" 진행할 때의
 * 최적(최단) 시작 시각(scheduledAt)을 자동 계산해 반환합니다.
 */
export function computeAutoEtaSchedule({
  currentStock = 0,
  baseHourlyRate = SEASON_META.defaultHourlyRate,
  cap = SEASON_META.defaultCap,
  baseTime = Date.now(),
  events = [],
  boosts = [],
  rules = {},
  tickIntervalMinutes = 0,
  gridOffsetMs = 0,
  tickBaseTime,
  maxHourlyRate = SEASON_META.maxHourlyRate,
} = {}) {
  const baseMs = toEpochMs(baseTime);
  const parsedTickBase = tickBaseTime ? toEpochMs(tickBaseTime) : NaN;
  const tickBaseMs = Number.isFinite(parsedTickBase) ? parsedTickBase : baseMs;
  const safeCap = Math.max(1, clampNonNegative(cap, SEASON_META.defaultCap));
  const safeExactStock = Math.min(safeCap, clampNonNegative(currentStock, 0));
  const safeBaseRate = clampHourlyRate(clampNonNegative(baseHourlyRate, 0), maxHourlyRate);

  const { immediateBoost, scheduledChanges } = buildRateSchedule(boosts, tickBaseMs);
  let cursorMs = baseMs;
  let cursorTickMs = tickBaseMs;
  let stock = safeExactStock;
  let rawRate = Math.max(0, safeBaseRate + immediateBoost);
  let currentRate = clampHourlyRate(rawRate, maxHourlyRate);
  let hasAllianceCityYet = !(rules.allianceHasNoCities ?? false);

  const scheduledEvents = events.map((ev) => {
    if (!ev || ev.enabled === false) return ev;
    const cost = calculateSiegeCost(ev, {
      ...rules,
      allianceHasNoCities: !hasAllianceCityYet,
    });
    if (!cost.blockedByNoCityRule) hasAllianceCityYet = true;

    const earliest = findEarliestAffordableTime({
      startMs: cursorTickMs,
      waitBaseMs: cursorMs,
      initialStock: stock,
      initialRate: currentRate,
      initialRawRate: rawRate,
      cap: safeCap,
      requiredCost: cost.totalCost,
      scheduledChanges,
      tickIntervalMinutes,
      gridOffsetMs,
      maxHourlyRate,
    });

    if (earliest.timeMs !== null) {
      const advanced = advanceStock({
        startMs: cursorTickMs,
        endMs: earliest.timeMs,
        initialStock: stock,
        initialRate: currentRate,
        initialRawRate: rawRate,
        cap: safeCap,
        scheduledChanges,
        tickIntervalMinutes,
        gridOffsetMs,
        maxHourlyRate,
      });
      cursorMs = earliest.timeMs;
      cursorTickMs = Math.max(cursorTickMs, earliest.timeMs);
      stock = Math.max(0, advanced.stock - cost.totalCost);
      rawRate = advanced.finalRawRate;
      currentRate = advanced.finalRate;
      return { ...ev, scheduledAt: earliest.timeMs };
    }

    return { ...ev, scheduledAt: cursorMs };
  });

  return {
    events: scheduledEvents,
    simulation: simulateTimeline({
      currentStock: safeExactStock,
      baseHourlyRate: safeBaseRate,
      cap: safeCap,
      baseTime: baseMs,
      tickBaseTime: tickBaseMs,
      events: scheduledEvents,
      boosts,
      rules,
      preserveOrder: true,
      tickIntervalMinutes,
      gridOffsetMs,
      maxHourlyRate,
    }),
  };
}

/**
 * 한국 시간(KST) 기준 읽기 편한 날짜/시각 문자열 포맷터
 */
export function formatDateTimeKST(epochMs) {
  if (!Number.isFinite(epochMs)) return '-';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(epochMs));
}

/**
 * 한국 시간(KST) 기준 연도 포함 전체 날짜/시각 문자열 포맷터 (이력·로그용)
 */
export function formatFullDateTimeKST(epochMs) {
  if (!Number.isFinite(epochMs)) return '-';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(epochMs));
}

/**
 * 대기 시간을 'N일 M시간 K분' 형식으로 변환
 */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '지금 바로 가능';
  const totalMinutes = Math.ceil(ms / MINUTE_MS);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  const parts = [];
  if (days > 0) parts.push(`${days}일`);
  if (hours > 0) parts.push(`${hours}시간`);
  if (minutes > 0 || parts.length === 0) parts.push(`${minutes}분`);
  return parts.join(' ');
}

/**
 * 디스코드/카카오톡 공지 복붙용 텍스트 요약 생성 (웹 + 디스코드 봇 공용)
 */
export function formatTimelineSummary(sim, { allianceName = '동맹', seasonName = SEASON_META.name } = {}) {
  const lines = [];
  lines.push(`📌 [${seasonName}] ${allianceName} 정철 운용 계획`);
  lines.push('');
  lines.push(`⏱️ 기준 시각: ${formatDateTimeKST(sim.baseTimeMs)}`);
  lines.push(
    `📦 현재 보유: ${sim.currentStock.toLocaleString()} / ${sim.cap.toLocaleString()} (+${sim.effectiveStartRate}/시간)`
  );

  if (sim.steps.length === 0) {
    lines.push('');
    lines.push('• 등록된 정철 소모 일정이 없습니다.');
    return lines.join('\n');
  }

  lines.push('');
  sim.steps.forEach((step, idx) => {
    const tags = [];
    if (step.cost.isAllianceAction) {
      tags.push('동맹 시설 · 비책');
      if (step.cost.prepareHours) tags.push(`준비 ${step.cost.prepareHours}시간`);
      if (step.cost.durationHours) tags.push(`${step.cost.durationHours}시간 지속`);
      if (step.cost.cooldownHours) tags.push(`쿨타임 ${step.cost.cooldownHours}시간`);
    } else if (step.cost.penaltyExemptReason === 'no_city') {
      tags.push('성지 미보유 기본 소모');
    } else if (step.cost.penaltyExemptReason === 'pre_phase') {
      tags.push('성지 연결 규칙 미적용');
    } else if (step.cost.isConnected) {
      tags.push('관로 연결');
    } else {
      tags.push(`관로 미연결 ${step.cost.distanceCount}칸 +${step.cost.penaltyCost.toLocaleString()}`);
    }
    if (!step.cost.isAllianceAction && step.cost.isEnemyZone) {
      tags.push(`타 진영 +50% (+${step.cost.enemySurcharge.toLocaleString()})`);
    }

    const statusDetail = step.cost.blockedByNoCityRule
      ? '🚫 무성지 9렙 이하만 가능'
      : step.exceedsCap
      ? '❌ 보유 상한 초과'
      : step.affordable
      ? `✅ 가능 (보유 ${step.availableBeforeSpend.toLocaleString()} → 잔여 ${step.afterSpend.toLocaleString()}${
          step.overflowOnLeg > 0 ? ` · 상한 손실 -${step.overflowOnLeg.toLocaleString()}` : ''
        })`
      : `⚠️ ${step.deficit.toLocaleString()} 부족 (예상 ${step.availableBeforeSpend.toLocaleString()}${
          step.earliest?.timeMs ? ` · 최소 ${formatDateTimeKST(step.earliest.timeMs)} 가능` : ''
        })`;

    lines.push(`[${idx + 1}] ${formatDateTimeKST(step.scheduledMs)} · ${step.cost.presetLabel}`);
    lines.push(`    • 필요: ${step.cost.totalCost.toLocaleString()} (${tags.join(' · ')})`);
    lines.push(`    • 상태: ${statusDetail}`);
    if (idx < sim.steps.length - 1) {
      lines.push('');
    }
  });

  lines.push('');
  lines.push('──────────────');
  lines.push(
    `📊 총 소모 ${sim.summary.totalCost.toLocaleString()} · 최종 잔여 ${sim.summary.finalStock.toLocaleString()}` +
      (sim.summary.totalOverflow > 0
        ? ` · 상한 손실 ${sim.summary.totalOverflow.toLocaleString()}`
        : '')
  );

  return lines.join('\n');
}
