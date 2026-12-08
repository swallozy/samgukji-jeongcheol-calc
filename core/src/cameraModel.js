import { applyHomography, uvToWorld, worldToUV } from './homography.js';
import { W2_TERRAIN_ZONES } from './w2MapVectors.js';

/**
 * 《삼국지: 천하결전》 1091x548 (16:9~2:1 창, 돋보기 이동 후 휠 1칸 확대) 고정 카메라 프로파일
 * - 기준 좌표 (46, 49)에서 보정된 정규화 화면 좌표 [0..1] 기준 행렬
 */
export const NSLG_ZOOM1_CAMERA = {
  id: 'nslg-1090-zoom1',
  label: '기본 창(~1090×548) · 돋보기 이동 + 휠 1칸 확대',
  refWidth: 1091,
  refHeight: 548,
  refCenterWorld: { x: 46, y: 49 },
  // 46_49 기준 화면 픽셀(sx, sy) -> 기준 월드 좌표(lx, ly)
  // 33장 무릉 실측 전역 스티칭(v13) + 15개 검증 랜드마크 정합으로 스케일/전단 미세 보정 반영
  H_pxToWorldRef: [
    0.12916400655978427, 0.2001113297417218, -69.86782478432978,
    0.1188047026702321, -0.13994640373294298, 28.90149202795091,
    -0.00004986838379841643, 0.0006329005730312816, 1,
  ],
  // 기준 월드 좌표(lx, ly) -> 46_49 기준 화면 픽셀(sx, sy)
  H_worldRefToPx: [
    3.211840813283443, 4.959304970795659, 81.0730181000188,
    2.4406937571935376, -2.5509871280173226, 244.25329792360367,
    -0.0013845471671454252, 0.0018618337387746194, 0.8494549281616787,
  ],
};

/**
 * 파일명에서 (X, Y) 좌표 추출
 * 예: "46_49.png", "wuling_145_94.jpg", "(332, 190).png", "117-26.webp" -> { x, y }
 */
export function parseCaptureFilenameCoords(filename) {
  if (!filename || typeof filename !== 'string') return null;
  const stem = filename.replace(/\.[^.]+$/, '');
  const m = stem.match(/(\d{1,4})\s*[_,.\-\s]\s*(\d{1,4})/);
  if (!m) return null;
  const x = Number(m[1]);
  const y = Number(m[2]);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || x > 1500 || y < 1 || y > 1500) {
    return null;
  }
  return { x, y };
}

/**
 * 1091x548 기준 HUD(상단 바, 좌측 버튼, 하단 채팅/메뉴, 우측 무장 초상화)를 제외한
 * 깨끗한 지형 영역의 부드러운 페더링 가중치 [0..1] 반환
 */
export function computeCleanHudWeight(sxNorm, syNorm, featherNorm = 0.032) {
  // 정규화 좌표 [0..1] 기준 안전 영역 (refWidth=1091, refHeight=548 환산)
  const left = 78 / 1091;
  const right = 982 / 1091;
  const top = 102 / 548;
  const bottom = 428 / 548;
  if (sxNorm <= left || sxNorm >= right || syNorm <= top || syNorm >= bottom) {
    return 0;
  }
  const evRight = 375 / 1091;
  const evBottom = 122 / 548;
  if (sxNorm <= evRight && syNorm <= evBottom) return 0;

  const chatRight = 235 / 1091;
  const chatTop = 380 / 548;
  if (sxNorm <= chatRight && syNorm >= chatTop) return 0;

  let d = Math.min(sxNorm - left, right - sxNorm, (syNorm - top) * 0.55, (bottom - syNorm) * 0.55);
  if (sxNorm < evRight + 0.025 && syNorm < evBottom + 0.035) {
    d = Math.min(d, Math.max(sxNorm - evRight, (syNorm - evBottom) * 0.55));
  }
  if (sxNorm < chatRight + 0.025 && syNorm > chatTop - 0.035) {
    d = Math.min(d, Math.max(sxNorm - chatRight, (chatTop - syNorm) * 0.55));
  }
  const t = Math.max(0, Math.min(1, d / featherNorm));
  return t * t * (3 - 2 * t);
}

/**
 * 고정 카메라 중심 (cx, cy)일 때, 특정 월드 좌표 (wx, wy)를 이미지 픽셀 (sx, sy)로 투영
 */
export function projectWorldToCameraShot(wx, wy, cx, cy, imgW, imgH, cam = NSLG_ZOOM1_CAMERA) {
  const lx = wx - (cx - cam.refCenterWorld.x);
  const ly = wy - (cy - cam.refCenterWorld.y);
  const p = applyHomography(cam.H_worldRefToPx, lx, ly);
  if (!p || p.w <= 0.01) return null;
  const sxNorm = p.x / cam.refWidth;
  const syNorm = p.y / cam.refHeight;
  return {
    sx: sxNorm * imgW,
    sy: syNorm * imgH,
    sxNorm,
    syNorm,
  };
}

/**
 * 고정 카메라 중심 (cx, cy)의 안전 HUD 내부가 덮는 1:1 (u, v) 바운딩 박스 계산
 */
export function getCameraShotUVFootprint(cx, cy, cam = NSLG_ZOOM1_CAMERA) {
  const corners = [
    [78, 102],
    [982, 102],
    [982, 428],
    [78, 428],
  ];
  const dxOff = cx - cam.refCenterWorld.x;
  const dyOff = cy - cam.refCenterWorld.y;
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;

  for (const [sx, sy] of corners) {
    const refW = applyHomography(cam.H_pxToWorldRef, sx, sy);
    if (!refW) continue;
    const wx = refW.x + dxOff;
    const wy = refW.y + dyOff;
    const { u, v } = worldToUV(wx, wy);
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  return {
    minU,
    maxU,
    minV,
    maxV,
    spanU: maxU - minU,
    spanV: maxV - minV,
  };
}

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointNearPolygon(x, y, poly, margin = 35) {
  if (pointInPolygon(x, y, poly)) return true;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0];
    const ay = poly[j][1];
    const bx = poly[i][0];
    const by = poly[i][1];
    const abx = bx - ax;
    const aby = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / (abx * abx + aby * aby + 1e-12)));
    if (Math.hypot(x - (ax + t * abx), y - (ay + t * aby)) <= margin) return true;
  }
  return false;
}

/**
 * 무릉(또는 지정 폴리곤) 전체를 빈틈없이 덮으면서 장수를 최소화한 촬영 좌표표 생성
 * 지그재그(지렁이) 순서로 반환하여 이동 동선이 깔끔하다.
 */
export function planRegionCaptureGrid(zoneId = 'wuling', stepU = 142, stepV = 66) {
  const zone = W2_TERRAIN_ZONES.find((z) => z.id === zoneId);
  if (!zone) return [];
  const poly = zone.points;

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [px, py] of poly) {
    const { u, v } = worldToUV(px, py);
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const rows = [];
  let rowIndex = 0;
  for (let v = minV + 34; v <= maxV - 10; v += stepV) {
    const rowPts = [];
    for (let u = minU + 84; u <= maxU - 10; u += stepU) {
      const { wx, wy } = uvToWorld(u, v);
      const cx = Math.round(wx);
      const cy = Math.round(wy);
      if (cx < 20 || cy < 20 || cx > 1480 || cy > 1480) continue;
      if (pointNearPolygon(cx, cy, poly, 28)) {
        rowPts.push({ x: cx, y: cy, filename: `${cx}_${cy}.png` });
      }
    }
    if (rowPts.length > 0) {
      if (rowIndex % 2 === 1) rowPts.reverse();
      rows.push(...rowPts);
      rowIndex += 1;
    }
  }
  return rows;
}
