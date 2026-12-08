import { clampNonNegative, toEpochMs } from './calculator.js';
import {
  getW2TerrainGrid,
  W2_TERRAIN_CELL_TILES,
  W2_TERRAIN_GRID_SIZE,
} from './w2TerrainGrid.js';
import {
  getWulingFineTerrainAt,
  getWulingTerrainGrid,
  WULING_TERRAIN_CELL_TILES,
  WULING_TERRAIN_HEIGHT,
  WULING_TERRAIN_WIDTH,
} from './wulingTerrainGrid.js';
import { W2_VERIFIED_MARKERS } from './w2MapVectors.js';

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

function worldToGridCell(pt, gw, gh, cellTiles) {
  const gx = Math.min(gw - 1, Math.max(0, Math.floor((clampMapCoord(pt.x) - 1) / cellTiles)));
  const gy = Math.min(gh - 1, Math.max(0, Math.floor((clampMapCoord(pt.y) - 1) / cellTiles)));
  return { gx, gy };
}

function gridCellToWorld(gx, gy, cellTiles) {
  return {
    x: clampMapCoord(gx * cellTiles + Math.floor(cellTiles / 2) + 1),
    y: clampMapCoord(gy * cellTiles + Math.floor(cellTiles / 2) + 1),
  };
}

function pointToSegmentDistance(pt, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(pt.x - a.x, pt.y - a.y);
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

const BLOCKED_TERRAIN_COST = 1e6;

function isSegmentBlockedOnGrid(a, b, gw, gh, cellTiles, costs, blockedThreshold = 1e5) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const { gx, gy } = worldToGridCell({ x, y }, gw, gh, cellTiles);
    if (costs[gy * gw + gx] >= blockedThreshold) return true;
  }
  return false;
}

function simplifyPolylineCollisionFree(pts, epsilon, gw, gh, cellTiles, costs) {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let maxIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i += 1) {
    const d = pointToSegmentDistance(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  const mustSplitForObstacle =
    maxDist <= epsilon && isSegmentBlockedOnGrid(first, last, gw, gh, cellTiles, costs);
  if (maxDist > epsilon || mustSplitForObstacle) {
    const splitIdx = maxIdx > 0 && maxIdx < pts.length - 1 ? maxIdx : Math.floor(pts.length / 2);
    const left = simplifyPolylineCollisionFree(pts.slice(0, splitIdx + 1), epsilon, gw, gh, cellTiles, costs);
    const right = simplifyPolylineCollisionFree(pts.slice(splitIdx), epsilon, gw, gh, cellTiles, costs);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function buildTerrainCostMap(markers = W2_VERIFIED_MARKERS, ridgePenalty = BLOCKED_TERRAIN_COST, riverPenalty = BLOCKED_TERRAIN_COST) {
  const size = W2_TERRAIN_GRID_SIZE;
  const raw = getW2TerrainGrid();
  const costs = new Float32Array(size * size);
  for (let i = 0; i < costs.length; i += 1) {
    costs[i] = raw[i] === 1 ? ridgePenalty : raw[i] === 2 ? riverPenalty : 1.0;
  }
  if (Array.isArray(markers)) {
    for (const mk of markers) {
      if (!mk || (mk.type !== 'gate' && mk.type !== 'pass' && mk.type !== 'keypoint')) continue;
      const { gx, gy } = worldToGridCell(mk, size, size, W2_TERRAIN_CELL_TILES);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (nx >= 0 && nx < size && ny >= 0 && ny < size) {
            costs[ny * size + nx] = 1.0;
          }
        }
      }
    }
  }
  return costs;
}

function buildWulingFineCostMap(markers = W2_VERIFIED_MARKERS, ridgePenalty = BLOCKED_TERRAIN_COST, riverPenalty = BLOCKED_TERRAIN_COST) {
  const gw = WULING_TERRAIN_WIDTH;
  const gh = WULING_TERRAIN_HEIGHT;
  const cellTiles = WULING_TERRAIN_CELL_TILES;
  const fine = getWulingTerrainGrid();
  const coarse = getW2TerrainGrid();
  const costs = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy += 1) {
    const wy = gy * cellTiles + 1;
    const cy = Math.min(W2_TERRAIN_GRID_SIZE - 1, Math.floor((wy - 1) / W2_TERRAIN_CELL_TILES));
    for (let gx = 0; gx < gw; gx += 1) {
      const idx = gy * gw + gx;
      const v = fine[idx];
      if (v === 2) costs[idx] = ridgePenalty;
      else if (v === 3) costs[idx] = riverPenalty;
      else if (v === 1) costs[idx] = 1.0;
      else {
        const wx = gx * cellTiles + 1;
        const cx = Math.min(W2_TERRAIN_GRID_SIZE - 1, Math.floor((wx - 1) / W2_TERRAIN_CELL_TILES));
        const cv = coarse[cy * W2_TERRAIN_GRID_SIZE + cx];
        costs[idx] = cv === 1 ? ridgePenalty : cv === 2 ? riverPenalty : 1.0;
      }
    }
  }
  if (Array.isArray(markers)) {
    for (const mk of markers) {
      if (!mk || (mk.type !== 'gate' && mk.type !== 'pass' && mk.type !== 'keypoint')) continue;
      if (mk.x > gw * cellTiles + 10 || mk.y > gh * cellTiles + 10) continue;
      const { gx, gy } = worldToGridCell(mk, gw, gh, cellTiles);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (nx >= 0 && nx < gw && ny >= 0 && ny < gh) {
            costs[ny * gw + nx] = 1.0;
          }
        }
      }
    }
  }
  return costs;
}

function runTerrainAStar({
  gw,
  gh,
  cellTiles,
  costs,
  safeStart,
  safeEnd,
  simplifyEpsilon = 16,
  minEndpointMargin = 12,
}) {
  const sCell = worldToGridCell(safeStart, gw, gh, cellTiles);
  const eCell = worldToGridCell(safeEnd, gw, gh, cellTiles);
  if (Math.max(Math.abs(eCell.gx - sCell.gx), Math.abs(eCell.gy - sCell.gy)) <= 2) {
    return [];
  }

  const startIdx = sCell.gy * gw + sCell.gx;
  const endIdx = eCell.gy * gw + eCell.gx;
  costs[startIdx] = 1.0;
  costs[endIdx] = 1.0;

  const totalNodes = gw * gh;
  const gScore = new Float32Array(totalNodes);
  gScore.fill(1e12);
  const parent = new Int32Array(totalNodes);
  parent.fill(-1);
  const closed = new Uint8Array(totalNodes);

  const heapIdx = [];
  const heapF = [];
  const pushHeap = (idx, f) => {
    heapIdx.push(idx);
    heapF.push(f);
    let pos = heapIdx.length - 1;
    while (pos > 0) {
      const p = (pos - 1) >> 1;
      if (heapF[p] <= heapF[pos]) break;
      [heapIdx[p], heapIdx[pos]] = [heapIdx[pos], heapIdx[p]];
      [heapF[p], heapF[pos]] = [heapF[pos], heapF[p]];
      pos = p;
    }
  };
  const popHeap = () => {
    const top = heapIdx[0];
    const lastIdx = heapIdx.pop();
    const lastF = heapF.pop();
    if (heapIdx.length > 0) {
      heapIdx[0] = lastIdx;
      heapF[0] = lastF;
      let pos = 0;
      const len = heapIdx.length;
      while (true) {
        let best = pos;
        const l = pos * 2 + 1;
        const r = l + 1;
        if (l < len && heapF[l] < heapF[best]) best = l;
        if (r < len && heapF[r] < heapF[best]) best = r;
        if (best === pos) break;
        [heapIdx[pos], heapIdx[best]] = [heapIdx[best], heapIdx[pos]];
        [heapF[pos], heapF[best]] = [heapF[best], heapF[pos]];
        pos = best;
      }
    }
    return top;
  };

  const heuristic = (gx, gy) => Math.max(Math.abs(eCell.gx - gx), Math.abs(eCell.gy - gy));
  gScore[startIdx] = 0;
  pushHeap(startIdx, heuristic(sCell.gx, sCell.gy));

  const vecDx = eCell.gx - sCell.gx;
  const vecDy = eCell.gy - sCell.gy;

  while (heapIdx.length > 0) {
    const cur = popHeap();
    if (cur === endIdx) break;
    if (closed[cur]) continue;
    closed[cur] = 1;

    const cx = cur % gw;
    const cy = Math.floor(cur / gw);
    const curG = gScore[cur];

    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= gw || ny < 0 || ny >= gh) continue;
        const nIdx = ny * gw + nx;
        if (closed[nIdx]) continue;

        let stepCost = costs[nIdx];
        if (dx !== 0 && dy !== 0) {
          const sideA = costs[cy * gw + nx];
          const sideB = costs[ny * gw + cx];
          if (sideA >= 1e5 && sideB >= 1e5) {
            stepCost = Math.max(stepCost, Math.min(sideA, sideB));
          }
        }
        const crossTie = Math.abs((nx - sCell.gx) * vecDy - vecDx * (ny - sCell.gy)) * 1e-5;
        const tentativeG = curG + stepCost + (dx !== 0 && dy !== 0 ? 0.0002 : 0) + crossTie;

        if (tentativeG < gScore[nIdx]) {
          gScore[nIdx] = tentativeG;
          parent[nIdx] = cur;
          pushHeap(nIdx, tentativeG + heuristic(nx, ny));
        }
      }
    }
  }

  if (parent[endIdx] === -1) return [];

  const cellChain = [];
  let cursor = endIdx;
  while (cursor !== -1) {
    cellChain.push(gridCellToWorld(cursor % gw, Math.floor(cursor / gw), cellTiles));
    if (cursor === startIdx) break;
    cursor = parent[cursor];
  }
  cellChain.reverse();
  cellChain[0] = safeStart;
  cellChain[cellChain.length - 1] = safeEnd;

  const simplified = simplifyPolylineCollisionFree(cellChain, simplifyEpsilon, gw, gh, cellTiles, costs);
  return simplified.slice(1, -1).filter((pt) => {
    const dStart = Math.max(Math.abs(pt.x - safeStart.x), Math.abs(pt.y - safeStart.y));
    const dEnd = Math.max(Math.abs(pt.x - safeEnd.x), Math.abs(pt.y - safeEnd.y));
    return dStart >= minEndpointMargin && dEnd >= minEndpointMargin;
  });
}

/**
 * 무릉 고해상도(2x2타일) 우선 + W2 전역(10x10타일) 비용 격자 위에서 A* 8방향 최단 우회 경유점을 탐색합니다.
 */
export function findTerrainDetourWaypoints({
  start,
  end,
  markers = W2_VERIFIED_MARKERS,
  ridgePenalty = BLOCKED_TERRAIN_COST,
  riverPenalty = BLOCKED_TERRAIN_COST,
  simplifyEpsilon = 16,
} = {}) {
  const safeStart = normalizeMapPoint(start, { x: 235, y: 582 });
  const safeEnd = normalizeMapPoint(end, { x: 740, y: 745 });
  const maxFineX = WULING_TERRAIN_WIDTH * WULING_TERRAIN_CELL_TILES;
  const maxFineY = WULING_TERRAIN_HEIGHT * WULING_TERRAIN_CELL_TILES;

  if (
    safeStart.x <= maxFineX &&
    safeStart.y <= maxFineY &&
    safeEnd.x <= maxFineX &&
    safeEnd.y <= maxFineY
  ) {
    return runTerrainAStar({
      gw: WULING_TERRAIN_WIDTH,
      gh: WULING_TERRAIN_HEIGHT,
      cellTiles: WULING_TERRAIN_CELL_TILES,
      costs: buildWulingFineCostMap(markers, ridgePenalty, riverPenalty),
      safeStart,
      safeEnd,
      simplifyEpsilon: Math.min(simplifyEpsilon, 4),
      minEndpointMargin: 4,
    });
  }

  return runTerrainAStar({
    gw: W2_TERRAIN_GRID_SIZE,
    gh: W2_TERRAIN_GRID_SIZE,
    cellTiles: W2_TERRAIN_CELL_TILES,
    costs: buildTerrainCostMap(markers, ridgePenalty, riverPenalty),
    safeStart,
    safeEnd,
    simplifyEpsilon,
    minEndpointMargin: 12,
  });
}

/**
 * (wx, wy) 1칸 좌표의 지형 유형을 반환 (천하방주 스타일 호버 HUD 표시용)
 */
export function describeW2TerrainAt(wx, wy, markers = W2_VERIFIED_MARKERS) {
  const x = clampMapCoord(wx);
  const y = clampMapCoord(wy);
  if (Array.isArray(markers)) {
    for (const mk of markers) {
      if (!mk) continue;
      const d = Math.max(Math.abs(x - mk.x), Math.abs(y - mk.y));
      if ((mk.type === 'gate' || mk.type === 'pass') && d <= 2) {
        return { x, y, code: 'pass', label: `${mk.name || '관문·부두'} (통행 가능)`, blocked: false };
      }
      if (mk.type === 'city') {
        const half = mk.level >= 10 ? 4 : mk.level >= 8 ? 3 : 2;
        if (d <= half) {
          return { x, y, code: 'city', label: `${mk.name || '성지'} 내부 부지`, blocked: false };
        }
      }
    }
  }
  const fine = getWulingFineTerrainAt(x, y);
  if (fine === 2) return { x, y, code: 'mountain', label: '산 · 통행불가', blocked: true };
  if (fine === 3) return { x, y, code: 'river', label: '강 · 수계(부두 필요)', blocked: true };
  if (fine === 1) return { x, y, code: 'open', label: '공터 (무릉 2×2 실측)', blocked: false };

  const gx = Math.min(W2_TERRAIN_GRID_SIZE - 1, Math.max(0, Math.floor((x - 1) / W2_TERRAIN_CELL_TILES)));
  const gy = Math.min(W2_TERRAIN_GRID_SIZE - 1, Math.max(0, Math.floor((y - 1) / W2_TERRAIN_CELL_TILES)));
  const coarse = getW2TerrainGrid()[gy * W2_TERRAIN_GRID_SIZE + gx];
  if (coarse === 1) return { x, y, code: 'mountain', label: '산맥 능선 (개략)', blocked: true };
  if (coarse === 2) return { x, y, code: 'river', label: '강 · 수계 (개략)', blocked: true };
  return { x, y, code: 'open', label: '공터', blocked: false };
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
  avoidTerrain = false,
  markers = W2_VERIFIED_MARKERS,
  lanes = 1,
  baseTime = Date.now(),
  targetReadyTime = null,
} = {}) {
  const safeStart = normalizeMapPoint(start, { x: 235, y: 582 });
  const safeEnd = normalizeMapPoint(end, { x: 740, y: 745 });
  const safeWaypoints = Array.isArray(waypoints)
    ? waypoints.map((wp) => normalizeMapPoint(wp, safeStart))
    : [];

  const manualPoints = [safeStart, ...safeWaypoints, safeEnd];
  const autoDetourWaypoints = [];
  const points = [safeStart];

  for (let i = 0; i < manualPoints.length - 1; i += 1) {
    const segStart = manualPoints[i];
    const segEnd = manualPoints[i + 1];
    if (avoidTerrain) {
      const detours = findTerrainDetourWaypoints({
        start: segStart,
        end: segEnd,
        markers,
      });
      for (const dp of detours) {
        autoDetourWaypoints.push(dp);
        points.push(dp);
      }
    }
    points.push(segEnd);
  }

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
    autoDetourWaypoints,
    avoidTerrain: Boolean(avoidTerrain),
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
