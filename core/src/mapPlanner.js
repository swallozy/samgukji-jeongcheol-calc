import { clampNonNegative, toEpochMs } from './calculator.js';

/**
 * 《삼국지: 천하결전》 W2 '남군의 봉화' 1500x1500 45도 회전 마름모 맵 메타데이터
 * - 꼭짓점 기준: 맨 왼쪽(1,1), 맨 위쪽(1,1500), 맨 오른쪽(1500,1500), 맨 아래쪽(1500,1)
 * - 인게임 실측 길작 속도: 1칸 이동 8초, 점령 3분(180초), 3x3(8방향) 연지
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
};

export const ROAD_PACING_MODES = [
  { id: 'sequential', label: '순차 길작 (이동 8초 + 점령 3분)' },
  { id: 'relay', label: '교대·선대기 (점령 3분 기준)' },
  { id: 'march_only', label: '단순 부대 행군 (이동 8초 기준)' },
  { id: 'custom', label: '직접 입력 (초/칸)' },
];

/**
 * 인게임 W2 전체 지도에서 확인된 권역 라벨 기준점 (빠른 이동 / 호버 위치 안내용)
 */
export const W2_REGIONS = [
  { id: 'nanyang', name: '남양', stage: '손권 방면', x: 150, y: 1350 },
  { id: 'jiangxia', name: '강하', stage: '전선 접경', x: 250, y: 1150 },
  { id: 'qichun', name: '기춘', stage: '손권 방면', x: 520, y: 1300 },
  { id: 'wuchang', name: '무창', stage: '전선 접경', x: 570, y: 1130 },
  { id: 'poyang', name: '포양', stage: '손권 방면', x: 1180, y: 1350 },
  { id: 'yuzhang', name: '예장', stage: '전선 접경', x: 980, y: 1100 },
  { id: 'yidu', name: '의도', stage: '1단계 전장', x: 243, y: 652 },
  { id: 'jianping', name: '건평', stage: '후방·접경', x: 320, y: 480 },
  { id: 'wuling', name: '무릉', stage: '유비 방면', x: 150, y: 150 },
  { id: 'lingling', name: '영릉', stage: '유비 방면', x: 600, y: 160 },
  { id: 'hengyang', name: '형양', stage: '전선 접경', x: 700, y: 350 },
  { id: 'nanjun', name: '남군', stage: '2단계 핵심 전장', x: 750, y: 750 },
  { id: 'changsha-w', name: '장사 서쪽', stage: '1단계 전장', x: 1000, y: 800 },
  { id: 'changsha-e', name: '장사 동쪽', stage: '1단계 전장', x: 1200, y: 700 },
  { id: 'xiangdong', name: '상동', stage: '전선 접경', x: 1150, y: 440 },
  { id: 'guiyang', name: '계양', stage: '유비 방면', x: 1350, y: 150 },
];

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
 * 인게임 좌표 (x, y)를 W2 지도 이미지 픽셀 (px, py)로 변환합니다.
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
 * W2 지도 이미지 픽셀 (px, py)를 인게임 좌표 (x, y)로 역변환합니다.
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
 * 출발점 → 경유지(산·강 우회) → 목표점까지 남은 길작 타일과 예상 완료 시각을 계산합니다.
 */
export function calculateRoadRoute({
  start = { x: 243, y: 652 },
  waypoints = [],
  end = { x: 750, y: 750 },
  completedTiles = 0,
  moveSecondsPerTile = DEFAULT_ROAD_TIMING.moveSecondsPerTile,
  occupySecondsPerTile = DEFAULT_ROAD_TIMING.occupySecondsPerTile,
  pacingMode = 'sequential',
  customSecondsPerTile = DEFAULT_ROAD_TIMING.moveSecondsPerTile + DEFAULT_ROAD_TIMING.occupySecondsPerTile,
  lanes = 1,
  baseTime = Date.now(),
  targetReadyTime = null,
} = {}) {
  const safeStart = normalizeMapPoint(start, { x: 243, y: 652 });
  const safeEnd = normalizeMapPoint(end, { x: 750, y: 750 });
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

  const secondsPerTile =
    pacingMode === 'relay'
      ? safeOccupySec
      : pacingMode === 'march_only'
      ? safeMoveSec
      : pacingMode === 'custom'
      ? safeCustomSec
      : safeMoveSec + safeOccupySec;

  const safeLanes = Math.max(1, Math.floor(clampNonNegative(lanes, 1)));
  const effectiveTiles = remainingTiles === 0 ? 0 : Math.ceil(remainingTiles / safeLanes);

  const baseMs = toEpochMs(baseTime);
  const safeBaseMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  const totalDurationMs = Math.round(effectiveTiles * secondsPerTile * 1000);
  const estimatedFinishMs = safeBaseMs + totalDurationMs;

  const targetMs = targetReadyTime !== null && targetReadyTime !== undefined ? toEpochMs(targetReadyTime) : NaN;
  const hasTargetComparison = Number.isFinite(targetMs);
  const marginMs = hasTargetComparison ? targetMs - estimatedFinishMs : null;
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
    secondsPerTile,
    pacingMode,
    lanes: safeLanes,
    effectiveTiles,
    baseTimeMs: safeBaseMs,
    totalDurationMs,
    estimatedFinishMs,
    hasTargetComparison,
    targetReadyTimeMs: hasTargetComparison ? targetMs : null,
    marginMs,
    canFinishBeforeTarget,
    startRegion: findNearestW2Region(safeStart.x, safeStart.y),
    endRegion: findNearestW2Region(safeEnd.x, safeEnd.y),
  };
}
