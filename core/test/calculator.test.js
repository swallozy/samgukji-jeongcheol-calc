import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLIANCE_ACTION_COSTS,
  IRONWORKS_LEVELS,
  SEASON_META,
  SIEGE_TARGET_PRESETS,
  W2_MAP_META,
  W2_TERRAIN_ZONES,
  W2_VERIFIED_MARKERS,
  alignToTickGrid,
  applyHomography,
  buildRouteTileTicks,
  calculateRoadRoute,
  calculateSiegeCost,
  calculateSingleSiege,
  calculateStockAtTime,
  calculateTargetReach,
  computeAutoEtaSchedule,
  computeCleanHudWeight,
  computeWarpedUVBounds,
  describeW2TerrainAt,
  findNearestW2Region,
  formatFullDateTimeKST,
  formatRoadDuration,
  getCameraShotUVFootprint,
  getWulingFineTerrainAt,
  imagePixelToWorld,
  parseCaptureFilenameCoords,
  parseMapMarkersText,
  planRegionCaptureGrid,
  resolveLiveAnchorStock,
  simulateTimeline,
  solveAffineTransform,
  solveHomography,
  uvToWorld,
  formatTimelineSummary,
  formatDuration,
  worldToImagePixel,
  worldToUV,
} from '../src/index.js';

const BASE_TIME = Date.parse('2026-11-24T12:00:00+09:00');

test('W2 preset costs and ironworks levels match confirmed Korean server values', () => {
  const expected = {
    'city-4': 500,
    'city-6': 750,
    'city-8': 1000,
    'city-9': 1000,
    'city-10': 1500,
    'city-11': 1500,
    'gate-11': 1500,
    'city-13': 2000,
    'city-14': 2500,
    'city-15': 2500,
    'city-16': 3000,
    'city-18': 4500,
    'city-20': 6000,
  };

  for (const [id, cost] of Object.entries(expected)) {
    const preset = SIEGE_TARGET_PRESETS.find((p) => p.id === id);
    assert.ok(preset, `Preset ${id} should exist`);
    assert.equal(preset.baseCost, cost);
  }

  const lv2 = IRONWORKS_LEVELS.find((l) => l.level === 2);
  assert.ok(lv2);
  assert.equal(lv2.hourlyGain, 7);
  assert.equal(lv2.verified, true);
  assert.equal(SEASON_META.defaultCap, 10000);
  assert.equal(SEASON_META.defaultHourlyRate, 112);
  assert.equal(SEASON_META.maxHourlyRate, 160);
  assert.equal(
    SIEGE_TARGET_PRESETS.some((p) => p.id === 'custom'),
    false,
    'Siege target presets should only include city/gate tiers without custom entry'
  );
});

test('calculateSiegeCost applies official level-bracket × distance rules, pre-phase, no-city rule, and enemy +50%', () => {
  // 4~8레벨: 500 per gap => 8레벨(1000) + 2칸 × 500 = 2000
  const lv8TwoHops = calculateSiegeCost({
    presetId: 'city-8',
    isConnected: false,
    distanceCount: 2,
  });
  assert.equal(lv8TwoHops.unitPenalty, 500);
  assert.equal(lv8TwoHops.penaltyCost, 1000);
  assert.equal(lv8TwoHops.totalCost, 2000);

  // 9~12레벨: 1500 per gap + 타 진영 시작지역(+50%) => (1500 + 1500) * 1.5 = 4500
  const lv10Enemy = calculateSiegeCost({
    presetId: 'city-10',
    isConnected: false,
    distanceCount: 1,
    isEnemyZone: true,
  });
  assert.equal(lv10Enemy.unitPenalty, 1500);
  assert.equal(lv10Enemy.penaltyCost, 1500);
  assert.equal(lv10Enemy.enemySurcharge, 1500);
  assert.equal(lv10Enemy.totalCost, 4500);

  // 13~20레벨: 3000 per gap => 16레벨(3000) + 2칸 × 3000 = 9000
  const lv16TwoHops = calculateSiegeCost({
    presetId: 'city-16',
    isConnected: false,
    distanceCount: 2,
  });
  assert.equal(lv16TwoHops.unitPenalty, 3000);
  assert.equal(lv16TwoHops.penaltyCost, 6000);
  assert.equal(lv16TwoHops.totalCost, 9000);

  // 규칙 1: 성지 연결 규칙 미적용 상태 => 연결 페널티 0
  const prePhase = calculateSiegeCost(
    { presetId: 'city-16', isConnected: false, distanceCount: 2 },
    { connectionRuleActive: false }
  );
  assert.equal(prePhase.penaltyCost, 0);
  assert.equal(prePhase.penaltyExemptReason, 'pre_phase');
  assert.equal(prePhase.totalCost, 3000);

  // 규칙 3: 동맹에 성지가 없을 경우 => 9레벨 이하만 점령 가능, 기본 수량만 소모
  const noCityLv9 = calculateSiegeCost(
    { presetId: 'city-9', isConnected: false, distanceCount: 3 },
    { allianceHasNoCities: true }
  );
  assert.equal(noCityLv9.penaltyCost, 0);
  assert.equal(noCityLv9.blockedByNoCityRule, false);
  assert.equal(noCityLv9.totalCost, 1000);

  const noCityLv11Blocked = calculateSiegeCost(
    { presetId: 'city-11', isConnected: false, distanceCount: 1 },
    { allianceHasNoCities: true }
  );
  assert.equal(noCityLv11Blocked.blockedByNoCityRule, true);
});

test('calculateSingleSiege computes exact wait time and storage cap overflow', () => {
  const result = calculateSingleSiege({
    currentStock: 800,
    baseHourlyRate: 112,
    cap: 10000,
    baseTime: BASE_TIME,
    targetTime: BASE_TIME + 7 * 3600000,
    target: { presetId: 'city-11', isConnected: true },
  });

  assert.equal(result.projectedStock, 1584);
  assert.equal(result.canAffordAtTarget, true);
  assert.equal(result.remainingAfterSiege, 84);
  assert.equal(result.earliest.status, 'wait');
  assert.equal(result.earliest.waitMs, 6.25 * 3600000);
  assert.equal(formatDuration(result.earliest.waitMs), '6시간 15분');

  const capped = calculateSingleSiege({
    currentStock: 9800,
    baseHourlyRate: 112,
    cap: 10000,
    baseTime: BASE_TIME,
    targetTime: BASE_TIME + 5 * 3600000,
    target: { presetId: 'city-4', isConnected: true },
  });
  assert.equal(capped.projectedStock, 10000);
  assert.equal(capped.overflowLoss, 360);
});

test('calculateSingleSiege accounts for scheduled Lv.2 ironworks rate increase (+7/h)', () => {
  const result = calculateSingleSiege({
    currentStock: 100,
    baseHourlyRate: 100,
    cap: 10000,
    baseTime: BASE_TIME,
    targetTime: BASE_TIME + 4 * 3600000,
    target: { presetId: 'city-4', isConnected: true },
    boosts: [
      {
        id: 'iw-2',
        level: 2,
        count: 1,
        effectiveAt: BASE_TIME + 2 * 3600000,
      },
    ],
  });

  assert.equal(result.projectedStock, 514);
  assert.equal(result.effectiveStartRate, 100);
  assert.equal(result.finalRate, 107);
});

test('computeAutoEtaSchedule calculates sequential shortest ETAs accurately', () => {
  const { simulation } = computeAutoEtaSchedule({
    currentStock: 3748,
    baseHourlyRate: 160,
    cap: 10000,
    baseTime: BASE_TIME,
    events: [
      { id: 'r1', name: '장안', presetId: 'city-8', isConnected: true },
      {
        id: 'r2',
        name: '업성',
        presetId: 'city-10',
        isConnected: false,
        distanceCount: 1,
        isEnemyZone: true,
      },
      {
        id: 'r3',
        name: '낙양',
        presetId: 'city-13',
        isConnected: true,
        isEnemyZone: true,
      },
    ],
  });

  assert.equal(simulation.steps.length, 3);
  assert.equal(simulation.summary.totalCost, 8500);
  assert.equal(formatDuration(simulation.steps[0].waitFromBaseMs), '지금 바로 가능');
  assert.equal(formatDuration(simulation.steps[1].waitFromBaseMs), '10시간 57분');
  assert.equal(formatDuration(simulation.steps[2].waitFromBaseMs), '1일 5시간 42분');
  assert.equal(simulation.summary.hasShortage, false);
});

test('simulateTimeline handles no-city transition from step 1 to step 2 and cap limits', () => {
  const sim = simulateTimeline({
    currentStock: 1200,
    baseHourlyRate: 112,
    cap: 10000,
    baseTime: BASE_TIME,
    rules: { connectionRuleActive: true, allianceHasNoCities: true },
    events: [
      {
        id: 'e1',
        name: '첫 6렙 성지 (무성지 면제)',
        presetId: 'city-6',
        isConnected: false,
        distanceCount: 2, // 무성지 상태라 0 추가, 기본 750만 소모
        scheduledAt: BASE_TIME + 2 * 3600000, // 1424 - 750 = 674
      },
      {
        id: 'e2',
        name: '2차 16렙 무연결 (성지 보유 후)',
        presetId: 'city-16',
        isConnected: false,
        distanceCount: 1, // 성지 1개 생긴 후라 3000 + 3000 = 6000
        scheduledAt: BASE_TIME + 5 * 3600000, // 674 + 336 = 1010 < 6000
      },
      {
        id: 'e3',
        name: '단일 상한 초과 테스트',
        presetId: 'city-20',
        isConnected: false,
        distanceCount: 2, // 6000 + 6000 = 12000 > 10000
        scheduledAt: BASE_TIME + 40 * 3600000,
      },
    ],
  });

  assert.equal(sim.steps[0].cost.totalCost, 750);
  assert.equal(sim.steps[0].cost.penaltyExemptReason, 'no_city');
  assert.equal(sim.steps[0].afterSpend, 674);

  assert.equal(sim.steps[1].cost.totalCost, 6000);
  assert.equal(sim.steps[1].affordable, false);
  assert.equal(sim.steps[1].deficit, 4990);

  assert.equal(sim.steps[2].exceedsCap, true);

  const summary = formatTimelineSummary(sim, { allianceName: '테스트맹' });
  assert.match(summary, /테스트맹 정철 운용 계획/);
  assert.match(summary, /성지 미보유 기본 소모/);
});

test('calculateTargetReach computes exact days/hours/minutes for target amount', () => {
  // 1500 -> 6000 at 112/h = 4500 / 112 = 40.17857h -> 1일 16시간 11분
  const reach = calculateTargetReach({
    currentStock: 1500,
    baseHourlyRate: 112,
    cap: 10000,
    baseTime: BASE_TIME,
    targetAmount: 6000,
  });

  assert.equal(reach.status, 'wait');
  assert.equal(reach.neededAmount, 4500);
  assert.equal(formatDuration(reach.waitMs), '1일 16시간 11분');

  // Already reached
  const ready = calculateTargetReach({
    currentStock: 6500,
    baseHourlyRate: 112,
    cap: 10000,
    baseTime: BASE_TIME,
    targetAmount: 6000,
  });
  assert.equal(ready.status, 'ready');
  assert.equal(ready.neededAmount, 0);

  // Exceeds cap
  const overCap = calculateTargetReach({
    currentStock: 1500,
    baseHourlyRate: 112,
    cap: 10000,
    baseTime: BASE_TIME,
    targetAmount: 12000,
  });
  assert.equal(overCap.status, 'exceeds_cap');
});

test('calculateStockAtTime projects accumulated stock and overflow at a target timestamp', () => {
  // 1500 + 24h * 112 = 1500 + 2688 = 4188
  const stock24h = calculateStockAtTime({
    currentStock: 1500,
    baseHourlyRate: 112,
    cap: 10000,
    baseTime: BASE_TIME,
    targetTime: BASE_TIME + 24 * 3600000,
  });
  assert.equal(stock24h.projectedStock, 4188);
  assert.equal(stock24h.netGain, 2688);
  assert.equal(stock24h.overflowLoss, 0);
  assert.equal(stock24h.reachedCap, false);

  // Near cap: 9000 + 12h * 112 = 10344 -> capped 10000, overflow 344
  const stockCap = calculateStockAtTime({
    currentStock: 9000,
    baseHourlyRate: 112,
    cap: 10000,
    baseTime: BASE_TIME,
    targetTime: BASE_TIME + 12 * 3600000,
  });
  assert.equal(stockCap.projectedStock, 10000);
  assert.equal(stockCap.netGain, 1000);
  assert.equal(stockCap.overflowLoss, 344);
  assert.equal(stockCap.reachedCap, true);
});

test('resolveLiveAnchorStock accumulates elapsed hourly production automatically (100 -> 400 after 2h at 150/h)', () => {
  const live = resolveLiveAnchorStock({
    anchorStock: 100,
    anchorTimeMs: BASE_TIME,
    nowMs: BASE_TIME + 2 * 3600000,
    baseHourlyRate: 150,
    cap: 10000,
  });

  assert.equal(live.currentStock, 400);
  assert.equal(live.accumulatedGain, 300);
  assert.equal(live.overflowLoss, 0);
  assert.equal(live.elapsedMs, 2 * 3600000);
});

test('resolveLiveAnchorStock mirrors 5-minute in-game ticks (820 -> 860 over 15m at 160/h)', () => {
  // 4m 59s -> still 0 ticks (820), next tick gain +13
  const beforeFirst = resolveLiveAnchorStock({
    anchorStock: 820,
    anchorTimeMs: BASE_TIME,
    nowMs: BASE_TIME + (4 * 60 + 59) * 1000,
    baseHourlyRate: 160,
    cap: 10000,
    tickIntervalMinutes: 5,
  });
  assert.equal(beforeFirst.completedTicks, 0);
  assert.equal(beforeFirst.currentStock, 820);
  assert.equal(beforeFirst.nextTickGain, 13);

  // 5m 00s -> tick 1 (+13 -> 833)
  const tick1 = resolveLiveAnchorStock({
    anchorStock: 820,
    anchorTimeMs: BASE_TIME,
    nowMs: BASE_TIME + 5 * 60000,
    baseHourlyRate: 160,
    cap: 10000,
    tickIntervalMinutes: 5,
  });
  assert.equal(tick1.completedTicks, 1);
  assert.equal(tick1.currentStock, 833);

  // 15m 00s -> tick 3 (+40 -> 860)
  const tick3 = resolveLiveAnchorStock({
    anchorStock: 820,
    anchorTimeMs: BASE_TIME,
    nowMs: BASE_TIME + 15 * 60000,
    baseHourlyRate: 160,
    cap: 10000,
    tickIntervalMinutes: 5,
  });
  assert.equal(tick3.completedTicks, 3);
  assert.equal(tick3.currentStock, 860);

  // Mid-cycle entry (12:04:18) snaps to 12:00:00 clock grid -> ticks right at 12:05:00
  const midEntry = resolveLiveAnchorStock({
    anchorStock: 873,
    anchorTimeMs: BASE_TIME + (4 * 60 + 18) * 1000,
    nowMs: BASE_TIME + 5 * 60000,
    baseHourlyRate: 160,
    cap: 10000,
    tickIntervalMinutes: 5,
  });
  assert.equal(midEntry.completedTicks, 1);
  assert.equal(midEntry.currentStock, 886);

  // Server tick offset (:04:20, :09:20, :49:20, :54:20) prevents double tick at :50:00
  // Enter 900 at 12:49:51 (after 12:49:32 tick); at 12:50:00 it stays 900, and ticks at 12:54:20
  const offsetMs = SEASON_META.tickGridOffsetMs; // 4m 20s
  const anchorAt4951 = BASE_TIME + (49 * 60 + 51) * 1000;
  assert.equal(
    alignToTickGrid(anchorAt4951, 5 * 60000, offsetMs),
    BASE_TIME + (49 * 60 + 20) * 1000
  );

  const at5000 = resolveLiveAnchorStock({
    anchorStock: 900,
    anchorTimeMs: anchorAt4951,
    nowMs: BASE_TIME + 50 * 60000,
    baseHourlyRate: 160,
    cap: 10000,
    tickIntervalMinutes: 5,
    gridOffsetMs: offsetMs,
  });
  assert.equal(at5000.completedTicks, 0);
  assert.equal(at5000.currentStock, 900);

  const at5420 = resolveLiveAnchorStock({
    anchorStock: 900,
    anchorTimeMs: anchorAt4951,
    nowMs: BASE_TIME + (54 * 60 + 20) * 1000,
    baseHourlyRate: 160,
    cap: 10000,
    tickIntervalMinutes: 5,
    gridOffsetMs: offsetMs,
  });
  assert.equal(at5420.completedTicks, 1);
  assert.equal(at5420.currentStock, 913);
});

test('discrete 5-minute tick forecast aligns stockAtTime, targetReach, singleSiege, and timeline to server ticks', () => {
  const offsetMs = SEASON_META.tickGridOffsetMs; // 4m 20s
  // 12:11:30 시점, 직전 정산 슬롯 12:09:20 기준 보유 953 (160/시간)
  const baseTime = BASE_TIME + 11 * 60000; // 12:11:00
  const tickBaseTime = BASE_TIME + (9 * 60 + 20) * 1000; // 12:09:20

  // 12:13:00 (다음 정산 12:14:20 전) -> 아직 증가 0 (953 유지)
  const beforeNextTick = calculateStockAtTime({
    currentStock: 953,
    baseHourlyRate: 160,
    cap: 10000,
    baseTime,
    tickBaseTime,
    targetTime: BASE_TIME + 13 * 60000,
    tickIntervalMinutes: 5,
    gridOffsetMs: offsetMs,
  });
  assert.equal(beforeNextTick.projectedStock, 953);
  assert.equal(beforeNextTick.netGain, 0);

  // 12:15:00 (12:14:20 정산 후) -> +13 반영되어 966
  const afterNextTick = calculateStockAtTime({
    currentStock: 953,
    baseHourlyRate: 160,
    cap: 10000,
    baseTime,
    tickBaseTime,
    targetTime: BASE_TIME + 15 * 60000,
    tickIntervalMinutes: 5,
    gridOffsetMs: offsetMs,
  });
  assert.equal(afterNextTick.projectedStock, 966);
  assert.equal(afterNextTick.netGain, 13);

  // 목표 수량 966 달성 시각: 12:14:20 틱 -> 분 올림 12:15:00
  const reach966 = calculateTargetReach({
    currentStock: 953,
    baseHourlyRate: 160,
    cap: 10000,
    baseTime,
    tickBaseTime,
    targetAmount: 966,
    tickIntervalMinutes: 5,
    gridOffsetMs: offsetMs,
  });
  assert.equal(reach966.status, 'wait');
  assert.equal(reach966.exactTickMs, BASE_TIME + (14 * 60 + 20) * 1000);
  assert.equal(reach966.timeMs, BASE_TIME + 15 * 60000);

  // 제철소 +20/시간이 12:16:00에 반영될 때(150 -> 170 → 상한 160/h 적용!), 12:20:00 (12:19:20 틱)에
  // 150/12(12.5) + 160/12(13.333) = 25.833 -> 953 + 25.833 = 978
  const withBoostCapped = calculateStockAtTime({
    currentStock: 953,
    baseHourlyRate: 150,
    cap: 10000,
    baseTime,
    tickBaseTime,
    targetTime: BASE_TIME + 20 * 60000,
    boosts: [{ id: 'iw', hourlyDelta: 20, count: 1, effectiveAt: BASE_TIME + 16 * 60000 }],
    tickIntervalMinutes: 5,
    gridOffsetMs: offsetMs,
  });
  assert.equal(withBoostCapped.finalRate, 160);
  assert.equal(withBoostCapped.projectedStock, 978);

  // 즉시 적용 제철소도 160/시간 상한으로 제한되어야 함
  const immediateCap = calculateStockAtTime({
    currentStock: 100,
    baseHourlyRate: 155,
    cap: 10000,
    baseTime,
    targetTime: baseTime + 3600000,
    boosts: [{ id: 'iw2', level: 3, count: 1, hourlyDelta: 10, effectiveAt: '' }],
  });
  assert.equal(immediateCap.rawStartRate, 165);
  assert.equal(immediateCap.effectiveStartRate, 160);
  assert.equal(immediateCap.projectedStock, 260);

  // 연쇄 공성 자동 ETA도 5분 틱 기준으로 잡히고 모든 단계가 즉시 실행 가능해야 함
  const autoEta = computeAutoEtaSchedule({
    currentStock: 953,
    baseHourlyRate: 160,
    cap: 10000,
    baseTime: BASE_TIME + 14 * 60000, // 12:14:00 (12:14:20 정산 직후인 12:14:30 가정)
    tickBaseTime: BASE_TIME + (14 * 60 + 20) * 1000, // 이미 12:14:20 정산 완료됨
    events: [
      { id: 's1', presetId: 'city-4', isConnected: true }, // 500 -> 즉시 가능 (잔여 453)
      { id: 's2', presetId: 'city-4', isConnected: true }, // 500 -> 47 부족 -> 다음 12:19:20(+13) -> 12:24:20(+13) -> ...
    ],
    tickIntervalMinutes: 5,
    gridOffsetMs: offsetMs,
  });
  assert.equal(autoEta.simulation.steps[0].affordable, true);
  assert.equal(autoEta.simulation.steps[1].affordable, true);
  assert.equal(autoEta.simulation.steps[1].availableBeforeSpend >= 500, true);

  // 단건 공성 계산기도 5분 틱 격자를 그대로 따름
  const singleAt15 = calculateSingleSiege({
    currentStock: 953,
    baseHourlyRate: 160,
    cap: 10000,
    baseTime,
    tickBaseTime,
    targetTime: BASE_TIME + 15 * 60000,
    target: { presetId: 'city-4', customBaseCost: 966, isConnected: true },
    tickIntervalMinutes: 5,
    gridOffsetMs: offsetMs,
  });
  assert.equal(singleAt15.canAffordAtTarget, true);
});

test('W2 diamond map coordinate projection and road-tile route ETA match verified map geometry', () => {
  // 4개 꼭짓점 확인: L(1,1), T(1,1500), R(1500,1500), B(1500,1)
  const left = worldToImagePixel(1, 1);
  const right = worldToImagePixel(1500, 1500);
  const top = worldToImagePixel(1, 1500);
  const bottom = worldToImagePixel(1500, 1);

  assert.ok(left.px < right.px && Math.abs(left.py - right.py) < 0.01);
  assert.ok(top.py < bottom.py && Math.abs(top.px - bottom.px) < 0.01);

  // 역변환 라운드트립: 의도 핀(243, 652) & (100, 100)
  const yidu = worldToImagePixel(243, 652);
  const roundtrip = imagePixelToWorld(yidu.px, yidu.py);
  assert.equal(roundtrip.x, 243);
  assert.equal(roundtrip.y, 652);
  assert.equal(roundtrip.inBounds, true);
  assert.equal(findNearestW2Region(750, 750).name, '남군');
  assert.equal(W2_MAP_META.maxCoord, 1500);

  // 순차 길작 (야간 미적용): 10칸(이동 8초 + 점령 3분 = 188초/칸) => 1880초 = 31분 20초
  const route = calculateRoadRoute({
    start: { x: 243, y: 652 },
    end: { x: 253, y: 658 }, // max(|10|, |6|) = 10칸
    pacingMode: 'sequential',
    moveSecondsPerTile: 8,
    occupySecondsPerTile: 180,
    nightPenaltyEnabled: false,
    baseTime: BASE_TIME,
    targetReadyTime: BASE_TIME + 45 * 60000,
  });
  assert.equal(route.remainingTiles, 10);
  assert.equal(route.secondsPerTile, 188);
  assert.equal(route.totalDurationMs, 1880 * 1000);
  assert.equal(formatRoadDuration(route.totalDurationMs), '31분 20초');
  assert.equal(route.canFinishBeforeTarget, true);

  // 야간 패널티(02:00~09:00 3배 = 550초/칸, 주간 190초/칸) 실측 검증:
  // 16:00 출발 287칸 -> 11/26 11:43:45 도착 (총 19시간 43분 45초)
  const nightStart = Date.parse('2026-11-25T16:00:00+09:00');
  const nightRoute = calculateRoadRoute({
    start: { x: 235, y: 582 },
    end: { x: 59, y: 741 },
    completedTiles: 0,
    moveSecondsPerTile: 10,
    occupySecondsPerTile: 180,
    pacingMode: 'sequential',
    nightPenaltyEnabled: true,
    baseTime: nightStart + 287 * 0, // anchor at 16:00
  });
  // Make custom route with exact 287 tiles: (235,582) -> (235, 582+287=869)
  const exact287 = calculateRoadRoute({
    start: { x: 235, y: 582 },
    end: { x: 235, y: 869 }, // 287 tiles
    moveSecondsPerTile: 10,
    occupySecondsPerTile: 180,
    pacingMode: 'sequential',
    nightPenaltyEnabled: true,
    baseTime: nightStart,
  });
  assert.equal(exact287.remainingTiles, 287);
  assert.equal(exact287.nightSecondsPerTile, 550);
  assert.equal(exact287.crossesNightWindow, true);
  assert.equal(exact287.estimatedFinishMs, Date.parse('2026-11-26T11:43:45+09:00'));
  assert.equal(nightRoute.remainingTiles, 176);

  // 10칸 단위 경로 눈금 & 일괄 마커 파싱 검증
  const ticks = buildRouteTileTicks(
    [
      { x: 100, y: 100 },
      { x: 125, y: 110 },
    ],
    10
  );
  assert.equal(ticks.length, 2);
  assert.equal(ticks[0].tileIndex, 10);
  assert.equal(ticks[1].tileIndex, 20);

  const parsedMarkers = parseMapMarkersText('이릉, 성지, 5렙, 240, 660\n남군 동관문, 관문, 11관문, 920, 740\n요충지A, 요충지, 59, 741');
  assert.equal(parsedMarkers.length, 3);
  assert.equal(parsedMarkers[0].type, 'city');
  assert.equal(parsedMarkers[0].level, 5);
  assert.equal(parsedMarkers[1].type, 'gate');
  assert.equal(parsedMarkers[2].type, 'keypoint');
  assert.equal(W2_TERRAIN_ZONES.length, 16);
  assert.ok(W2_VERIFIED_MARKERS.length >= 4);

  // 경유지(우회) + 완료 타일 차감 + 2방향 맞길작 테스트
  const detour = calculateRoadRoute({
    start: { x: 100, y: 100 },
    waypoints: [{ x: 110, y: 100 }],
    end: { x: 110, y: 115 }, // 10 + 15 = 25칸 (직선 15칸, 우회 +10칸)
    completedTiles: 5, // 남은 타일 20칸
    lanes: 2, // 2방향 동시 길작 -> 10칸 분량
    pacingMode: 'march_only',
    moveSecondsPerTile: 8,
    baseTime: BASE_TIME,
  });
  assert.equal(detour.rawTotalTiles, 25);
  assert.equal(detour.detourTiles, 10);
  assert.equal(detour.remainingTiles, 20);
  assert.equal(detour.effectiveTiles, 10);
  assert.equal(formatRoadDuration(detour.totalDurationMs), '1분 20초');

  // 산·강 자동 우회(A*) 길찾기 검증: 의도 고시(235,582) -> 남군 중심(740,745)
  const autoDetour = calculateRoadRoute({
    start: { x: 235, y: 582 },
    end: { x: 740, y: 745 },
    avoidTerrain: true,
    nightPenaltyEnabled: false,
    baseTime: BASE_TIME,
  });
  assert.equal(autoDetour.avoidTerrain, true);
  assert.ok(autoDetour.autoDetourWaypoints.length > 0);
  assert.ok(autoDetour.rawTotalTiles >= autoDetour.directTiles);
  assert.ok(autoDetour.points.length >= 3);
});

test('ALLIANCE_ACTION_COSTS and standalone alliance action calculation match W2 confirmed values', () => {
  const garrison = ALLIANCE_ACTION_COSTS.find((a) => a.id === 'action-garrison');
  const invincible = ALLIANCE_ACTION_COSTS.find((a) => a.id === 'action-invincible');
  const preach = ALLIANCE_ACTION_COSTS.find((a) => a.id === 'action-preach');

  assert.equal(garrison?.cost, 500);
  assert.equal(invincible?.cost, 200);
  assert.equal(invincible?.prepareHours, 1);
  assert.equal(invincible?.durationHours, 6);
  assert.equal(invincible?.cooldownHours, 20);
  assert.equal(preach?.cost, 50);

  const invincibleCost = calculateSiegeCost(
    { presetId: 'action-invincible', isConnected: false, distanceCount: 3, isEnemyZone: true },
    { allianceHasNoCities: true }
  );
  assert.equal(invincibleCost.isAllianceAction, true);
  assert.equal(invincibleCost.prepareHours, 1);
  assert.equal(invincibleCost.durationHours, 6);
  assert.equal(invincibleCost.cooldownHours, 20);
  assert.equal(invincibleCost.penaltyCost, 0);
  assert.equal(invincibleCost.enemySurcharge, 0);
  assert.equal(invincibleCost.blockedByNoCityRule, false);
  assert.equal(invincibleCost.totalCost, 200);

  const cityWithGarrison = calculateSiegeCost({
    presetId: 'city-11',
    isConnected: true,
    extraCost: garrison.cost + preach.cost,
  });
  assert.equal(cityWithGarrison.totalCost, 2050);

  const formattedFull = formatFullDateTimeKST(Date.parse('2026-12-07T23:22:00+09:00'));
  assert.ok(formattedFull.includes('2026'));
  assert.ok(formattedFull.includes('12'));
  assert.ok(formattedFull.includes('07'));
});

test('solveHomography recovers 3D perspective tilted world coords accurately and rejects collinear triples', () => {
  // Ground-truth projective camera mapping world (wx, wy) -> screen (sx, sy)
  const trueWorldToScreen = [
    1.8, 1.5, 180,
    0.7, -0.95, 520,
    -0.0004, 0.0012, 1,
  ];
  const worldAnchors = [
    { x: 46, y: 49 },   // 무양
    { x: 145, y: 94 },  // 천릉성
    { x: 112, y: 7 },   // 남부 부두
    { x: 87, y: 158 },  // 적사
  ];
  const srcPts = worldAnchors.map((w) => {
    const p = applyHomography(trueWorldToScreen, w.x, w.y);
    return { x: p.x, y: p.y };
  });

  const solved = solveHomography(srcPts, worldAnchors);
  assert.equal(solved.ok, true);
  assert.ok(solved.maxError < 1e-6);

  // Check unseen interior test coordinate (117, 26)
  const dockScreen = applyHomography(trueWorldToScreen, 117, 26);
  const recovered = applyHomography(solved.H, dockScreen.x, dockScreen.y);
  assert.ok(Math.abs(recovered.x - 117) < 1e-5);
  assert.ok(Math.abs(recovered.y - 26) < 1e-5);

  // Verify UV roundtrip & bounds helper
  const bounds = computeWarpedUVBounds(solved.H, 1280, 720);
  assert.equal(bounds.ok, true);
  assert.ok(bounds.spanU > 10 && bounds.spanV > 10);
  const uv = worldToUV(145, 94);
  const rt = uvToWorld(uv.u, uv.v);
  assert.equal(rt.wx, 145);
  assert.equal(rt.wy, 94);

  // Collinear guard
  const collinear = solveHomography(
    [
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 200 },
      { x: 300, y: 50 },
    ],
    worldAnchors,
  );
  assert.equal(collinear.ok, false);

  // 3-point & 4-point Affine transform recovery (distortion-free, preserves parallel grid)
  const affPts = [
    { x: 46, y: 49 },
    { x: 145, y: 94 },
    { x: 87, y: 158 },
  ];
  const affSrc = affPts.map((w) => ({
    x: 120 + 2.1 * w.x + 1.8 * w.y,
    y: 420 + 0.9 * w.x - 1.1 * w.y,
  }));
  const affSolved = solveAffineTransform(affSrc, affPts);
  assert.equal(affSolved.ok, true);
  assert.ok(affSolved.maxError < 1e-6);
  const affBounds = computeWarpedUVBounds(affSolved.H, 1280, 720);
  assert.equal(affBounds.ok, true);
  assert.equal(affBounds.severePinch, false);
});

test('cameraModel parses filenames, masks HUD edges, and plans Wuling zigzag capture grid', () => {
  assert.deepEqual(parseCaptureFilenameCoords('46_49.png'), { x: 46, y: 49 });
  assert.deepEqual(parseCaptureFilenameCoords('wuling_145-94.jpg'), { x: 145, y: 94 });
  assert.equal(parseCaptureFilenameCoords('random_screenshot.png'), null);

  assert.equal(computeCleanHudWeight(0.5, 0.5) > 0.9, true);
  assert.equal(computeCleanHudWeight(0.02, 0.5), 0); // left HUD clipped
  assert.equal(computeCleanHudWeight(0.95, 0.5), 0); // right hero portraits clipped

  const fp = getCameraShotUVFootprint(46, 49);
  assert.ok(fp.spanU > 150 && fp.spanV > 60);

  const grid = planRegionCaptureGrid('wuling');
  assert.ok(grid.length >= 15 && grid.length <= 40);
  assert.ok(grid.every((pt) => pt.x >= 20 && pt.y >= 20 && pt.filename === `${pt.x}_${pt.y}.png`));
});

test('Wuling 2x2 fine terrain grid detects rivers/mountains, describes tiles, and detours inside Wuling', () => {
  assert.equal(getWulingFineTerrainAt(46, 49), 1); // 무양 open interior
  assert.equal(describeW2TerrainAt(46, 49).code, 'city');
  assert.equal(describeW2TerrainAt(183, 325).code, 'pass');

  const route = calculateRoadRoute({
    start: { x: 145, y: 94 }, // 천릉성
    end: { x: 165, y: 231 }, // 유양
    avoidTerrain: true,
    baseTime: Date.parse('2026-12-07T10:00:00+09:00'),
  });
  assert.ok(route.autoDetourWaypoints.length >= 1);
  assert.ok(route.rawTotalTiles >= route.directTiles);
});
