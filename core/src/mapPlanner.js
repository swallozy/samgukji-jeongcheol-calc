import { clampNonNegative, toEpochMs } from './calculator.js';

/**
 * 《삼국지: 천하결전》 W2 '남군의 봉화' 1500x1500 45도 회전 마름모 맵 메타데이터
 * - 꼭짓점 기준: 맨 왼쪽(1,1), 맨 위쪽(1,1500), 맨 오른쪽(1500,1500), 맨 아래쪽(1500,1)
 * - 인게임 실측 길작 속도: 1칸 이동 8초(조정 가능), 점령 3분(180초), 야간(02:00~09:00 KST) 점령 3배(9분)
 */
export const W2_MAP_META = {
  minCoord: 1,
  maxCoord: 1500,
  imagePath: '/maps/w2-nanggun-map.png',
  imageWidth: 540,
  imageHeight: 516,
  diamondCenterX: 269.5,
  diamondCenterY: 256.0,
  diamondRadius: 243.0,
};

export const DEFAULT_ROAD_TIMING = {
  moveSecondsPerTile: 8,
  occupySecondsPerTile: 180,
  nightStartHour: 2,
  nightEndHour: 9,
  nightOccupyMultiplier: 3,
};

export const ROAD_PACING_MODES = [
  { id: 'sequential', label: '순차 길작 (이동 + 점령)' },
  { id: 'relay', label: '교대·선대기 (점령 위주)' },
  { id: 'march_only', label: '단순 부대 행군 (이동만)' },
  { id: 'custom', label: '직접 입력 (초/칸)' },
];

export const MAP_MARKER_TYPES = [
  { id: 'city', label: '성지', color: '#fbd37d', short: '성' },
  { id: 'gate', label: '관문', color: '#a78bfa', short: '관' },
  { id: 'keypoint', label: '요충지', color: '#34d399', short: '요' },
  { id: 'pass', label: '부두·산길', color: '#38bdf8', short: '길' },
];

/**
 * 인게임 W2 전체 지도에서 확인된 16개 권역 기준점
 */
export const W2_REGIONS = [
  { id: 'nanyang', name: '남양', stage: '손권 방면', x: 155, y: 1355 },
  { id: 'jiangxia', name: '강하', stage: '전선 접경', x: 255, y: 1120 },
  { id: 'qichun', name: '기춘', stage: '손권 방면', x: 550, y: 1320 },
  { id: 'wuchang', name: '무창', stage: '전선 접경', x: 590, y: 1110 },
  { id: 'poyang', name: '포양', stage: '손권 방면', x: 1240, y: 1340 },
  { id: 'yuzhang', name: '예장', stage: '전선 접경', x: 1010, y: 1100 },
  { id: 'yidu', name: '의도', stage: '1단계 전장', x: 243, y: 652 },
  { id: 'jianping', name: '건평', stage: '후방·접경', x: 300, y: 460 },
  { id: 'wuling', name: '무릉', stage: '유비 방면', x: 150, y: 165 },
  { id: 'lingling', name: '영릉', stage: '유비 방면', x: 590, y: 165 },
  { id: 'hengyang', name: '형양', stage: '전선 접경', x: 690, y: 365 },
  { id: 'nanjun', name: '남군', stage: '2단계 핵심 전장', x: 740, y: 745 },
  { id: 'changsha-w', name: '장사 서쪽', stage: '1단계 전장', x: 1020, y: 790 },
  { id: 'changsha-e', name: '장사 동쪽', stage: '1단계 전장', x: 1220, y: 700 },
  { id: 'xiangdong', name: '상동', stage: '전선 접경', x: 1110, y: 430 },
  { id: 'guiyang', name: '계양', stage: '유비 방면', x: 1340, y: 150 },
];

const KST_OFFSET_MS = 9 * 3600000;
const DAY_MS = 24 * 3600000;
const HOUR_MS = 3600000;

/**
 * 좌표를 1~1500 정수 범위로 보정합니다.
 */
export function clampMapCoord(value, fallback = 750, meta = W2_MAP_META) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(meta.minCoord, Math.min(meta.maxCoord, Math.round(num)));
}

/**
 * 좌표 객체를 정규화합니다.
 */
export function normalizeMapPoint(point = {}, fallback = { x: 750, y: 750 }, meta = W2_MAP_META) {
  return {
    x: clampMapCoord(point?.x, fallback.x, meta),
    y: clampMapCoord(point?.y, fallback.y, meta),
  };
}

/**
 * 인게임 좌표 (x, y)를 W2 지도 이미지/SVG 좌표 (px, py)로 변환합니다.
 */
export function worldToImagePixel(x, y, meta = W2_MAP_META) {
  const span = meta.maxCoord - meta.minCoord;
  const clampedX = clampMapCoord(x, 750, meta);
  const clampedY = clampMapCoord(y, 750, meta);
  const tx = (clampedX - meta.minCoord) / span;
  const ty = (clampedY - meta.minCoord) / span;

  const px = meta.diamondCenterX + (tx + ty - 1) * meta.diamondRadius;
  const py = meta.diamondCenterY + (tx - ty) * meta.diamondRadius;
  return {
    x: clampedX,
    y: clampedY,
    px,
    py,
    normX: px / meta.imageWidth,
    normY: py / meta.imageHeight,
  };
}

/**
 * W2 지도 SVG 픽셀 (px, py)를 인게임 좌표 (x, y)로 역변환합니다.
 */
export function imagePixelToWorld(px, py, meta = W2_MAP_META) {
  const dxNorm = (px - meta.diamondCenterX) / meta.diamondRadius;
  const dyNorm = (py - meta.diamondCenterY) / meta.diamondRadius;
  const inBounds = Math.abs(dxNorm) + Math.abs(dyNorm) <= 1.02;

  const tx = Math.max(0, Math.min(1, (1 + dxNorm + dyNorm) / 2));
  const ty = Math.max(0, Math.min(1, (1 + dxNorm - dyNorm) / 2));
  const span = meta.maxCoord - meta.minCoord;

  return {
    x: clampMapCoord(meta.minCoord + tx * span, 750, meta),
    y: clampMapCoord(meta.minCoord + ty * span, 750, meta),
    inBounds,
  };
}

/**
 * 주어진 좌표에서 가장 가까운 W2 권역을 찾습니다.
 */
export function findNearestW2Region(x, y) {
  const safeX = clampMapCoord(x, 750);
  const safeY = clampMapCoord(y, 750);
  let best = W2_REGIONS[0];
  let bestDist = Infinity;

  for (const region of W2_REGIONS) {
    const dist = Math.max(Math.abs(region.x - safeX), Math.abs(region.y - safeY));
    if (dist < bestDist) {
      bestDist = dist;
      best = region;
    }
  }
  return { ...best, distanceTiles: bestDist };
}

/**
 * 두 좌표 사이의 8방향(3x3 구궁격) 최단 타일 거리 및 4방향 거리를 계산합니다.
 */
export function calculateTileDistance(a = {}, b = {}) {
  const pa = normalizeMapPoint(a);
  const pb = normalizeMapPoint(b);
  const dx = Math.abs(pb.x - pa.x);
  const dy = Math.abs(pb.y - pa.y);
  return {
    dx,
    dy,
    chebyshevTiles: Math.max(dx, dy),
    manhattanTiles: dx + dy,
  };
}

/**
 * 경로 폴리라인 위에서 일정 타일 간격(기본 10칸)마다 마커 좌표를 추출합니다.
 */
export function buildRouteTileTicks(points = [], interval = 10) {
  if (!Array.isArray(points) || points.length < 2) return [];
  const stepInterval = Math.max(1, Math.floor(interval));
  const ticks = [];

  let cumulative = 0;
  let nextMark = stepInterval;

  for (let i = 0; i < points.length - 1; i += 1) {
    const a = normalizeMapPoint(points[i]);
    const b = normalizeMapPoint(points[i + 1]);
    const segTiles = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    if (segTiles <= 0) continue;

    while (nextMark < cumulative + segTiles) {
      const localOffset = nextMark - cumulative;
      const t = localOffset / segTiles;
      ticks.push({
        tileIndex: nextMark,
        x: Math.round(a.x + (b.x - a.x) * t),
        y: Math.round(a.y + (b.y - a.y) * t),
      });
      nextMark += stepInterval;
    }
    cumulative += segTiles;
  }

  return ticks;
}

/**
 * 길작 소요 시간을 초 단위 정밀도를 유지해 보기 좋게 포맷합니다.
 */
export function formatRoadDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0초 (즉시)';
  const totalSec = Math.ceil(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  const parts = [];
  if (days > 0) parts.push(`${days}일`);
  if (hours > 0) parts.push(`${hours}시간`);
  if (minutes > 0) parts.push(`${minutes}분`);
  if (seconds > 0 && days === 0 && hours === 0) {
    parts.push(`${seconds}초`);
  } else if (parts.length === 0) {
    parts.push(`${seconds}초`);
  }
  return parts.join(' ');
}

/**
 * KST 기준 시각(epochMs)이 야간 패널티 시간대(02:00 ~ 09:00)에 속하는지 및 다음 경계까지 남은 ms 반환
 */
function resolveKstNightWindow(epochMs, nightStartHour = 2, nightEndHour = 9) {
  const kstMs = epochMs + KST_OFFSET_MS;
  const dayStartKst = Math.floor(kstMs / DAY_MS) * DAY_MS;
  const msInDay = kstMs - dayStartKst;

  const nightStartMs = nightStartHour * HOUR_MS;
  const nightEndMs = nightEndHour * HOUR_MS;
  const isNight = msInDay >= nightStartMs && msInDay < nightEndMs;

  let nextBoundaryMs;
  if (msInDay < nightStartMs) {
    nextBoundaryMs = dayStartKst + nightStartMs - KST_OFFSET_MS;
  } else if (msInDay < nightEndMs) {
    nextBoundaryMs = dayStartKst + nightEndMs - KST_OFFSET_MS;
  } else {
    nextBoundaryMs = dayStartKst + DAY_MS + nightStartMs - KST_OFFSET_MS;
  }

  return { isNight, nextBoundaryMs };
}

/**
 * 일반 시간대(normalSecPerTile)와 야간(02:00~09:00, nightSecPerTile)을 구간별로 정확히 반영해 소요 시간 계산
 */
export function simulateRoadDurationWithNight({
  tiles,
  startTimeMs,
  normalSecPerTile,
  nightSecPerTile,
  nightPenaltyEnabled = true,
}) {
  if (!Number.isFinite(tiles) || tiles <= 0) {
    return {
      totalDurationMs: 0,
      estimatedFinishMs: startTimeMs,
      normalTiles: 0,
      nightTiles: 0,
    };
  }

  if (
    !nightPenaltyEnabled ||
    nightSecPerTile <= normalSecPerTile ||
    normalSecPerTile <= 0
  ) {
    const durationMs = Math.round(tiles * normalSecPerTile * 1000);
    return {
      totalDurationMs: durationMs,
      estimatedFinishMs: startTimeMs + durationMs,
      normalTiles: tiles,
      nightTiles: 0,
    };
  }

  let cursorMs = startTimeMs;
  let remaining = tiles;
  let normalTiles = 0;
  let nightTiles = 0;

  // 안전 상한(최대 365일 경계 반복 = ~730)
  for (let iter = 0; iter < 800 && remaining > 1e-9; iter += 1) {
    const { isNight, nextBoundaryMs } = resolveKstNightWindow(
      cursorMs,
      DEFAULT_ROAD_TIMING.nightStartHour,
      DEFAULT_ROAD_TIMING.nightEndHour
    );
    const rateSec = isNight ? nightSecPerTile : normalSecPerTile;
    const segMs = Math.max(1, nextBoundaryMs - cursorMs);
    const maxTilesInSeg = segMs / (rateSec * 1000);

    if (remaining <= maxTilesInSeg + 1e-9) {
      const spendMs = remaining * rateSec * 1000;
      if (isNight) nightTiles += remaining;
      else normalTiles += remaining;
      cursorMs += spendMs;
      remaining = 0;
      break;
    }

    if (isNight) nightTiles += maxTilesInSeg;
    else normalTiles += maxTilesInSeg;
    remaining -= maxTilesInSeg;
    cursorMs = nextBoundaryMs;
  }

  const totalDurationMs = Math.round((cursorMs - startTimeMs) / 1000) * 1000;
  return {
    totalDurationMs,
    estimatedFinishMs: startTimeMs + totalDurationMs,
    normalTiles,
    nightTiles,
  };
}

/**
 * 출발점 → 경유지(산·강 우회) → 목표점까지 남은 길작 타일과 야간 포함 예상 완료 시각을 계산합니다.
 */
export function calculateRoadRoute({
  start = { x: 235, y: 582 },
  waypoints = [],
  end = { x: 740, y: 745 },
  completedTiles = 0,
  moveSecondsPerTile = DEFAULT_ROAD_TIMING.moveSecondsPerTile,
  occupySecondsPerTile = DEFAULT_ROAD_TIMING.occupySecondsPerTile,
  pacingMode = 'sequential',
  customSecondsPerTile = DEFAULT_ROAD_TIMING.moveSecondsPerTile + DEFAULT_ROAD_TIMING.occupySecondsPerTile,
  nightPenaltyEnabled = true,
  lanes = 1,
  baseTime = Date.now(),
  targetReadyTime = null,
} = {}) {
  const safeStart = normalizeMapPoint(start, { x: 235, y: 582 });
  const safeEnd = normalizeMapPoint(end, { x: 740, y: 745 });
  const safeWaypoints = Array.isArray(waypoints)
    ? waypoints.map((wp) => normalizeMapPoint(wp, safeStart))
    : [];

  const points = [safeStart, ...safeWaypoints, safeEnd];
  const segments = [];
  let rawTotalTiles = 0;
  let manhattanTotalTiles = 0;

  for (let i = 0; i < points.length - 1; i += 1) {
    const dist = calculateTileDistance(points[i], points[i + 1]);
    rawTotalTiles += dist.chebyshevTiles;
    manhattanTotalTiles += dist.manhattanTiles;
    segments.push({
      index: i + 1,
      from: points[i],
      to: points[i + 1],
      tiles: dist.chebyshevTiles,
      manhattanTiles: dist.manhattanTiles,
      dx: dist.dx,
      dy: dist.dy,
    });
  }

  const directDist = calculateTileDistance(safeStart, safeEnd);
  const detourTiles = Math.max(0, rawTotalTiles - directDist.chebyshevTiles);

  const safeCompletedTiles = Math.min(
    rawTotalTiles,
    Math.floor(clampNonNegative(completedTiles, 0))
  );
  const remainingTiles = Math.max(0, rawTotalTiles - safeCompletedTiles);

  const safeMoveSec = clampNonNegative(moveSecondsPerTile, DEFAULT_ROAD_TIMING.moveSecondsPerTile);
  const safeOccupySec = clampNonNegative(
    occupySecondsPerTile,
    DEFAULT_ROAD_TIMING.occupySecondsPerTile
  );
  const safeCustomSec = clampNonNegative(customSecondsPerTile, safeMoveSec + safeOccupySec);

  const normalSecPerTile =
    pacingMode === 'relay'
      ? safeOccupySec
      : pacingMode === 'march_only'
      ? safeMoveSec
      : pacingMode === 'custom'
      ? safeCustomSec
      : safeMoveSec + safeOccupySec;

  const nightOccupySec = safeOccupySec * DEFAULT_ROAD_TIMING.nightOccupyMultiplier;
  const nightSecPerTile =
    pacingMode === 'march_only'
      ? safeMoveSec
      : pacingMode === 'relay'
      ? nightOccupySec
      : pacingMode === 'custom'
      ? safeCustomSec
      : safeMoveSec + nightOccupySec;

  const effectiveNightEnabled =
    Boolean(nightPenaltyEnabled) && pacingMode !== 'march_only' && pacingMode !== 'custom';

  const safeLanes = Math.max(1, Math.floor(clampNonNegative(lanes, 1)));
  const effectiveTiles = remainingTiles === 0 ? 0 : Math.ceil(remainingTiles / safeLanes);

  const baseMs = toEpochMs(baseTime);
  const safeBaseMs = Number.isFinite(baseMs) ? baseMs : Date.now();

  const sim = simulateRoadDurationWithNight({
    tiles: effectiveTiles,
    startTimeMs: safeBaseMs,
    normalSecPerTile,
    nightSecPerTile,
    nightPenaltyEnabled: effectiveNightEnabled,
  });

  const targetMs =
    targetReadyTime !== null && targetReadyTime !== undefined ? toEpochMs(targetReadyTime) : NaN;
  const hasTargetComparison = Number.isFinite(targetMs);
  const marginMs = hasTargetComparison ? targetMs - sim.estimatedFinishMs : null;
  const canFinishBeforeTarget = hasTargetComparison ? marginMs >= 0 : null;

  return {
    points,
    start: safeStart,
    waypoints: safeWaypoints,
    end: safeEnd,
    segments,
    directTiles: directDist.chebyshevTiles,
    detourTiles,
    rawTotalTiles,
    manhattanTotalTiles,
    completedTiles: safeCompletedTiles,
    remainingTiles,
    secondsPerTile: normalSecPerTile,
    nightSecondsPerTile: effectiveNightEnabled ? nightSecPerTile : normalSecPerTile,
    nightPenaltyEnabled: effectiveNightEnabled,
    pacingMode,
    lanes: safeLanes,
    effectiveTiles,
    normalTiles: sim.normalTiles,
    nightTiles: sim.nightTiles,
    crossesNightWindow: sim.nightTiles > 0,
    baseTimeMs: safeBaseMs,
    totalDurationMs: sim.totalDurationMs,
    estimatedFinishMs: sim.estimatedFinishMs,
    hasTargetComparison,
    targetReadyTimeMs: hasTargetComparison ? targetMs : null,
    marginMs,
    canFinishBeforeTarget,
    startRegion: findNearestW2Region(safeStart.x, safeStart.y),
    endRegion: findNearestW2Region(safeEnd.x, safeEnd.y),
  };
}

/**
 * 텍스트(CSV/줄단위: "이름, 성지/관문/요충지/부두, 레벨, X, Y")로 여러 거점 마커를 일괄 파싱합니다.
 */
export function parseMapMarkersText(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  const results = [];
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  lines.forEach((line, idx) => {
    const parts = line.split(/[,\t|]+/).map((s) => s.trim());
    if (parts.length < 3) return;

    // 형식: 이름, 유형, [레벨], X, Y 또는 이름, X, Y
    const coords = parts
      .slice(-2)
      .map((n) => Number(String(n).replace(/[^\d.-]/g, '')));
    if (!Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return;

    const x = clampMapCoord(coords[0]);
    const y = clampMapCoord(coords[1]);
    const name = parts[0] || `거점 ${idx + 1}`;
    const metaCols = parts.slice(1, -2).join(' ');

    let type = 'city';
    if (/관문|관/.test(metaCols)) type = 'gate';
    else if (/요충지|요/.test(metaCols)) type = 'keypoint';
    else if (/부두|산길|나루|선교/.test(metaCols)) type = 'pass';

    const lvlMatch = metaCols.match(/\d+/);
    const level = lvlMatch ? Math.min(20, Math.max(1, Number(lvlMatch[0]))) : null;
    const presetId =
      type === 'gate' && level === 11
        ? 'gate-11'
        : type === 'city' && level
        ? `city-${level}`
        : null;

    results.push({
      id: `mk-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      type,
      level,
      presetId,
      region: findNearestW2Region(x, y).name,
      x,
      y,
      verified: false,
    });
  });

  return results;
}
