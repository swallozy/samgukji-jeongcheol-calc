/**
 * 2D 평면 투시 변환 (4점 호모그래피, Hartley 정규화 DLT)
 * 인게임 3D 원근 스샷 (sx, sy) <-> W2 2D 타일 좌표 (wx, wy) 변환용
 */

export function worldToUV(wx, wy) {
  return { u: wx + wy, v: wx - wy };
}

export function uvToWorld(u, v) {
  return { wx: (u + v) * 0.5, wy: (u - v) * 0.5 };
}

function triangleArea2(a, b, c) {
  return Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
}

function hasCollinearTriple(pts, minArea = 1e-3) {
  const triples = [
    [0, 1, 2],
    [0, 1, 3],
    [0, 2, 3],
    [1, 2, 3],
  ];
  for (const [i, j, k] of triples) {
    if (triangleArea2(pts[i], pts[j], pts[k]) <= minArea) {
      return true;
    }
  }
  return false;
}

function buildNormalizationMatrix(pts) {
  const n = pts.length;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= n;
  my /= n;

  let meanDist = 0;
  for (const p of pts) {
    meanDist += Math.hypot(p.x - mx, p.y - my);
  }
  meanDist /= n;
  const s = meanDist > 1e-9 ? Math.SQRT2 / meanDist : 1;

  const T = [
    s, 0, -s * mx,
    0, s, -s * my,
    0, 0, 1,
  ];
  const TInv = [
    1 / s, 0, mx,
    0, 1 / s, my,
    0, 0, 1,
  ];
  const normed = pts.map((p) => ({
    x: s * (p.x - mx),
    y: s * (p.y - my),
  }));
  return { T, TInv, normed };
}

export function multiply3x3(A, B) {
  const C = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      C[r * 3 + c] =
        A[r * 3 + 0] * B[0 * 3 + c] +
        A[r * 3 + 1] * B[1 * 3 + c] +
        A[r * 3 + 2] * B[2 * 3 + c];
    }
  }
  return C;
}

export function invert3x3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const H = -(a * f - c * d);
  const I = a * e - b * d;
  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const invDet = 1 / det;
  return [
    A * invDet, D * invDet, G * invDet,
    B * invDet, E * invDet, H * invDet,
    C * invDet, F * invDet, I * invDet,
  ];
}

function solveLinear8x8(A, b) {
  const n = 8;
  const M = A.map((row, idx) => [...row, b[idx]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-11) return null;
    if (pivotRow !== col) {
      [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    }
    const diag = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= diag;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) {
        M[row][c] -= factor * M[col][c];
      }
    }
  }
  return M.map((row) => row[n]);
}

function solveLinear3x3(A, b) {
  const M = A.map((row, idx) => [...row, b[idx]]);
  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < 3; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-11) return null;
    if (pivotRow !== col) [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    const diag = M[col][col];
    for (let c = col; c <= 3; c++) M[col][c] /= diag;
    for (let row = 0; row < 3; row++) {
      if (row === col) continue;
      const f = M[row][col];
      for (let c = col; c <= 3; c++) M[row][c] -= f * M[col][c];
    }
  }
  return [M[0][3], M[1][3], M[2][3]];
}

export function applyHomography(H, x, y) {
  if (!H) return null;
  const w = H[6] * x + H[7] * y + H[8];
  if (!Number.isFinite(w) || Math.abs(w) < 1e-8) return null;
  return {
    x: (H[0] * x + H[1] * y + H[2]) / w,
    y: (H[3] * x + H[4] * y + H[5]) / w,
    w,
  };
}

/**
 * 4쌍의 대응점 (srcPts -> dstPts)으로 3x3 호모그래피 행렬 계산
 */
export function solveHomography(srcPts, dstPts) {
  if (!Array.isArray(srcPts) || !Array.isArray(dstPts) || srcPts.length !== 4 || dstPts.length !== 4) {
    return { ok: false, error: '정확히 4쌍의 기준점이 필요합니다.' };
  }
  const sNorm = srcPts.map((p) => ({ x: Number(p?.x), y: Number(p?.y) }));
  const dNorm = dstPts.map((p) => ({ x: Number(p?.x), y: Number(p?.y) }));
  if ([...sNorm, ...dNorm].some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
    return { ok: false, error: '모든 기준점 좌표가 유효한 숫자여야 합니다.' };
  }
  if (hasCollinearTriple(sNorm, 1e-2)) {
    return { ok: false, error: '사진 위 점 3개 이상이 일직선(또는 너무 가까움)에 있습니다. 사각형 형태로 넓게 찍어주세요.' };
  }
  if (hasCollinearTriple(dNorm, 1e-2)) {
    return { ok: false, error: '지도 좌표 3개 이상이 일직선상에 있습니다. 흩어진 4개 거점을 선택해 주세요.' };
  }

  const normSrc = buildNormalizationMatrix(sNorm);
  const normDst = buildNormalizationMatrix(dNorm);

  const A = [];
  const rhs = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = normSrc.normed[i];
    const { x: u, y: v } = normDst.normed[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    rhs.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    rhs.push(v);
  }

  const hVec = solveLinear8x8(A, rhs);
  if (!hVec) {
    return { ok: false, error: '투시 행렬을 풀 수 없습니다. 기준점 순서나 위치를 확인해 주세요.' };
  }

  const HNorm = [
    hVec[0], hVec[1], hVec[2],
    hVec[3], hVec[4], hVec[5],
    hVec[6], hVec[7], 1,
  ];
  const HRaw = multiply3x3(normDst.TInv, multiply3x3(HNorm, normSrc.T));
  const scale = Math.abs(HRaw[8]) > 1e-12 ? HRaw[8] : 1;
  const H = HRaw.map((v) => v / scale);
  const HInv = invert3x3(H);
  if (!HInv) {
    return { ok: false, error: '역행렬을 생성할 수 없는 퇴화 좌표입니다.' };
  }

  let maxError = 0;
  for (let i = 0; i < 4; i++) {
    const proj = applyHomography(H, sNorm[i].x, sNorm[i].y);
    if (!proj) {
      return { ok: false, error: '소실점 왜곡이 너무 심해 변환할 수 없습니다.' };
    }
    const err = Math.hypot(proj.x - dNorm[i].x, proj.y - dNorm[i].y);
    if (err > maxError) maxError = err;
  }

  return { ok: true, H, HInv, maxError };
}

/**
 * 3점 이상 대응점으로 최소자승 평행 변환(6자유도 Affine) 행렬 계산
 * 소실점 왜곡/구겨짐 없이 평행선 비율을 그대로 유지해 2D로 펴준다.
 */
export function solveAffineTransform(srcPts, dstPts) {
  if (!Array.isArray(srcPts) || !Array.isArray(dstPts) || srcPts.length < 3 || srcPts.length !== dstPts.length) {
    return { ok: false, error: '최소 3쌍 이상의 기준점이 필요합니다.' };
  }
  const sNorm = srcPts.map((p) => ({ x: Number(p?.x), y: Number(p?.y) }));
  const dNorm = dstPts.map((p) => ({ x: Number(p?.x), y: Number(p?.y) }));
  if ([...sNorm, ...dNorm].some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
    return { ok: false, error: '모든 기준점 좌표가 유효한 숫자여야 합니다.' };
  }

  // 비공선 삼각형이 하나라도 있는지 확인
  let hasTriangle = false;
  for (let i = 0; i < sNorm.length && !hasTriangle; i++) {
    for (let j = i + 1; j < sNorm.length && !hasTriangle; j++) {
      for (let k = j + 1; k < sNorm.length && !hasTriangle; k++) {
        if (
          triangleArea2(sNorm[i], sNorm[j], sNorm[k]) > 1e-2 &&
          triangleArea2(dNorm[i], dNorm[j], dNorm[k]) > 1e-2
        ) {
          hasTriangle = true;
        }
      }
    }
  }
  if (!hasTriangle) {
    return { ok: false, error: '기준점들이 일직선상에 몰려 있습니다. 삼각형/사각형 형태로 넓게 찍어주세요.' };
  }

  const normSrc = buildNormalizationMatrix(sNorm);
  const normDst = buildNormalizationMatrix(dNorm);

  const XtX = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const Xtu = [0, 0, 0];
  const Xtv = [0, 0, 0];

  for (let i = 0; i < sNorm.length; i++) {
    const row = [normSrc.normed[i].x, normSrc.normed[i].y, 1];
    const u = normDst.normed[i].x;
    const v = normDst.normed[i].y;
    for (let r = 0; r < 3; r++) {
      Xtu[r] += row[r] * u;
      Xtv[r] += row[r] * v;
      for (let c = 0; c < 3; c++) {
        XtX[r][c] += row[r] * row[c];
      }
    }
  }

  const cu = solveLinear3x3(XtX, Xtu);
  const cv = solveLinear3x3(XtX, Xtv);
  if (!cu || !cv) {
    return { ok: false, error: '평행 정합 행렬을 계산할 수 없습니다.' };
  }

  const HNorm = [
    cu[0], cu[1], cu[2],
    cv[0], cv[1], cv[2],
    0, 0, 1,
  ];
  const H = multiply3x3(normDst.TInv, multiply3x3(HNorm, normSrc.T));
  const HInv = invert3x3(H);
  if (!HInv) {
    return { ok: false, error: '역변환 행렬을 생성할 수 없습니다.' };
  }

  let maxError = 0;
  for (let i = 0; i < sNorm.length; i++) {
    const proj = applyHomography(H, sNorm[i].x, sNorm[i].y);
    if (!proj) return { ok: false, error: '변환 오류가 발생했습니다.' };
    const err = Math.hypot(proj.x - dNorm[i].x, proj.y - dNorm[i].y);
    if (err > maxError) maxError = err;
  }

  return { ok: true, H, HInv, maxError };
}

/**
 * 원본 스샷 (0..imgW, 0..imgH)을 1:1 (u = wx+wy, v = wx-wy) 평면으로 투영할 때의 경계 계산
 */
export function computeWarpedUVBounds(H_srcToWorld, imgW, imgH, maxSpanUV = 900) {
  if (!H_srcToWorld || imgW <= 0 || imgH <= 0) {
    return { ok: false, error: '유효하지 않은 이미지 크기 또는 변환 행렬입니다.' };
  }
  const samples = [
    [0, 0],
    [imgW * 0.5, 0],
    [imgW, 0],
    [imgW, imgH * 0.5],
    [imgW, imgH],
    [imgW * 0.5, imgH],
    [0, imgH],
    [0, imgH * 0.5],
    [imgW * 0.5, imgH * 0.5],
  ];

  // 기준 소실점 부호 판단을 위해 중앙점 w 부호 확인
  const centerProj = applyHomography(H_srcToWorld, imgW * 0.5, imgH * 0.5);
  if (!centerProj) {
    return { ok: false, error: '이미지 중앙 좌표를 변환할 수 없습니다.' };
  }
  const centerSign = centerProj.w >= 0 ? 1 : -1;

  const validUV = [];
  let clippedByHorizon = false;
  let wMin = Infinity;
  let wMax = -Infinity;
  for (const [sx, sy] of samples) {
    const p = applyHomography(H_srcToWorld, sx, sy);
    if (!p || p.w * centerSign <= 1e-4) {
      clippedByHorizon = true;
      continue;
    }
    const wSigned = p.w * centerSign;
    if (wSigned < wMin) wMin = wSigned;
    if (wSigned > wMax) wMax = wSigned;
    const wx = Math.max(-80, Math.min(1580, p.x));
    const wy = Math.max(-80, Math.min(1580, p.y));
    validUV.push(worldToUV(wx, wy));
  }
  const wRatio = wMax > 1e-9 && Number.isFinite(wMin) ? wMin / wMax : 0;

  if (validUV.length < 3) {
    return { ok: false, error: '원근 왜곡이 지나치게 커서 경계를 계산할 수 없습니다.' };
  }

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const { u, v } of validUV) {
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  // 과도한 캔버스 메모리 할당 방지용 중앙 기준 span 제한
  const centerUV = worldToUV(
    Math.max(1, Math.min(1500, centerProj.x)),
    Math.max(1, Math.min(1500, centerProj.y)),
  );
  if (maxU - minU > maxSpanUV) {
    minU = Math.max(minU, centerUV.u - maxSpanUV * 0.5);
    maxU = Math.min(maxU, centerUV.u + maxSpanUV * 0.5);
    clippedByHorizon = true;
  }
  if (maxV - minV > maxSpanUV) {
    minV = Math.max(minV, centerUV.v - maxSpanUV * 0.5);
    maxV = Math.min(maxV, centerUV.v + maxSpanUV * 0.5);
    clippedByHorizon = true;
  }

  const centerWorld = uvToWorld((minU + maxU) * 0.5, (minV + maxV) * 0.5);
  return {
    ok: true,
    minU,
    maxU,
    minV,
    maxV,
    spanU: Math.max(1, maxU - minU),
    spanV: Math.max(1, maxV - minV),
    centerX: Math.max(1, Math.min(1500, centerWorld.wx)),
    centerY: Math.max(1, Math.min(1500, centerWorld.wy)),
    clippedByHorizon,
    wRatio,
    severePinch: clippedByHorizon || wRatio < 0.35,
  };
}
