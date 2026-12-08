import {
  computeCleanHudWeight,
  getCameraShotUVFootprint,
  NSLG_ZOOM1_CAMERA,
  uvToWorld,
} from '@jeongcheol/core';
import { loadImageFromSrc } from './warpBake.js';

function bakeSingleShotTile(item, scaleUV, cam, zoomRel = 1.0) {
  const { cx, cy, bytes, srcW, srcH } = item;
  const invZoom = 1 / zoomRel;
  const u0 = cx + cy;
  const v0 = cx - cy;
  const fp = getCameraShotUVFootprint(cx, cy, cam);
  const halfU = Math.max(Math.abs(fp.minU - u0), Math.abs(fp.maxU - u0)) * zoomRel + 4;
  const halfV = Math.max(Math.abs(fp.minV - v0), Math.abs(fp.maxV - v0)) * zoomRel + 4;
  const minU = Math.floor(u0 - halfU);
  const maxU = Math.ceil(u0 + halfU);
  const minV = Math.floor(v0 - halfV);
  const maxV = Math.ceil(v0 + halfV);
  const tileW = Math.max(16, Math.round((maxU - minU) * scaleUV));
  const tileH = Math.max(16, Math.round((maxV - minV) * scaleUV));

  const buf = new Uint8ClampedArray(tileW * tileH * 4);
  const wt = new Float32Array(tileW * tileH);
  const fwt = new Float32Array(tileW * tileH);

  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = cam.H_worldRefToPx;
  const maxSX = srcW - 1.001;
  const maxSY = srcH - 1.001;

  for (let row = 0; row < tileH; row++) {
    const dv = (minV + (row + 0.5) / scaleUV - v0) * invZoom;
    for (let col = 0; col < tileW; col++) {
      const du = (minU + (col + 0.5) / scaleUV - u0) * invZoom;
      const wx = (u0 + du + v0 + dv) * 0.5;
      const wy = (u0 + du - v0 - dv) * 0.5;
      if (wx < -2 || wy < -2 || wx > 1502 || wy > 1502) continue;

      const lx = cam.refCenterWorld.x + (wx - cx) * invZoom;
      const ly = cam.refCenterWorld.y + (wy - cy) * invZoom;
      const w = h6 * lx + h7 * ly + h8;
      if (w <= 0.01) continue;

      const refX = (h0 * lx + h1 * ly + h2) / w;
      const refY = (h3 * lx + h4 * ly + h5) / w;
      const sxNorm = refX / cam.refWidth;
      const syNorm = refY / cam.refHeight;
      const cw = computeCleanHudWeight(sxNorm, syNorm);
      if (cw <= 0) continue;

      const sx = sxNorm * srcW;
      const sy = syNorm * srcH;
      if (sx < 0 || sy < 0 || sx >= maxSX || sy >= maxSY) continue;

      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const p00 = (y0 * srcW + x0) * 4;
      const p10 = p00 + 4;
      const p01 = p00 + srcW * 4;
      const p11 = p01 + 4;

      const oidx = row * tileW + col;
      const op = oidx * 4;
      buf[op] = (bytes[p00] * w00 + bytes[p10] * w10 + bytes[p01] * w01 + bytes[p11] * w11) | 0;
      buf[op + 1] =
        (bytes[p00 + 1] * w00 + bytes[p10 + 1] * w10 + bytes[p01 + 1] * w01 + bytes[p11 + 1] * w11) | 0;
      buf[op + 2] =
        (bytes[p00 + 2] * w00 + bytes[p10 + 2] * w10 + bytes[p01 + 2] * w01 + bytes[p11 + 2] * w11) | 0;
      buf[op + 3] = 255;

      const nx = (sxNorm - 0.486) / 0.41;
      const ny = (syNorm - 0.483) / 0.29;
      const r2 = nx * nx + ny * ny;
      wt[oidx] = cw * Math.exp(-r2 * 1.15);
      fwt[oidx] = cw * Math.exp(-r2 * 3.6);
    }
  }

  return {
    item,
    zoomRel,
    minU,
    maxU,
    minV,
    maxV,
    tileW,
    tileH,
    buf,
    wt,
    fwt,
    dc: 0,
    dr: 0,
  };
}

function accumulateTile(tile, dc, dr, sign, grid, useFinalWeight = false) {
  const { sumR, sumG, sumB, sumW, outW, outH, globalMinU, globalMinV, scaleUV } = grid;
  const bc = Math.round((tile.minU - globalMinU) * scaleUV) + dc;
  const br = Math.round((tile.minV - globalMinV) * scaleUV) + dr;
  const weights = useFinalWeight ? tile.fwt : tile.wt;
  for (let r = 0; r < tile.tileH; r++) {
    const gr = br + r;
    if (gr < 0 || gr >= outH) continue;
    for (let c = 0; c < tile.tileW; c++) {
      const gc = bc + c;
      if (gc < 0 || gc >= outW) continue;
      const ti = r * tile.tileW + c;
      const w = weights[ti];
      if (w <= 0) continue;
      const w2 = w * w;
      const wp = (useFinalWeight ? w2 * w2 : w2 * w) * sign;
      const gi = gr * outW + gc;
      const tp = ti * 4;
      sumR[gi] += tile.buf[tp] * wp;
      sumG[gi] += tile.buf[tp + 1] * wp;
      sumB[gi] += tile.buf[tp + 2] * wp;
      sumW[gi] += wp;
    }
  }
}

function estimateNeighborOffset(tile, placed) {
  const u0 = tile.item.cx + tile.item.cy;
  const v0 = tile.item.cx - tile.item.cy;
  const nearest = placed
    .map((p) => {
      const du = p.item.cx + p.item.cy - u0;
      const dv = p.item.cx - p.item.cy - v0;
      return { p, d2: du * du + dv * dv };
    })
    .sort((a, b) => a.d2 - b.d2)
    .slice(0, 3);
  let wSum = 0;
  let dcSum = 0;
  let drSum = 0;
  for (const { p, d2 } of nearest) {
    const w = 1 / Math.max(100, d2);
    wSum += w;
    dcSum += p.dc * w;
    drSum += p.dr * w;
  }
  return {
    initDC: wSum > 0 ? Math.round(dcSum / wSum) : 0,
    initDR: wSum > 0 ? Math.round(drSum / wSum) : 0,
  };
}

function measureTileOverlap(tile, dc, dr, grid) {
  const { sumW, outW, outH, globalMinU, globalMinV, scaleUV } = grid;
  const bc = Math.round((tile.minU - globalMinU) * scaleUV) + dc;
  const br = Math.round((tile.minV - globalMinV) * scaleUV) + dr;
  let ov = 0;
  for (let r = 8; r < tile.tileH - 8; r += 8) {
    const gr = br + r;
    if (gr < 0 || gr >= outH) continue;
    for (let c = 8; c < tile.tileW - 8; c += 8) {
      const gc = bc + c;
      if (gc < 0 || gc >= outW) continue;
      if (tile.wt[r * tile.tileW + c] > 0.06 && sumW[gr * outW + gc] > 0.001) ov++;
    }
  }
  return ov;
}

function findBestTileAlignment(tile, bc, br, rad, grid) {
  const { sumR, sumG, sumB, sumW, outW, outH } = grid;
  let maxN = 0;
  for (let r = 4; r < tile.tileH - 4; r += 4) {
    const gr = br + r;
    if (gr < 0 || gr >= outH) continue;
    for (let c = 4; c < tile.tileW - 4; c += 4) {
      const gc = bc + c;
      if (gc < 0 || gc >= outW) continue;
      if (tile.wt[r * tile.tileW + c] >= 0.06 && sumW[gr * outW + gc] >= 0.001) maxN++;
    }
  }
  const minCoarseN = Math.max(80, Math.floor(maxN * 0.58));
  const stepC = Math.max(2, Math.round(rad / 8));
  let bestScore = Infinity;
  let bestDC = 0;
  let bestDR = 0;
  let bestN = 0;
  for (let dr = -rad; dr <= rad; dr += stepC) {
    for (let dc = -rad; dc <= rad; dc += stepC) {
      let sad = 0;
      let n = 0;
      for (let r = 4; r < tile.tileH - 4; r += 4) {
        const gr = br + r + dr;
        if (gr < 0 || gr >= outH) continue;
        for (let c = 4; c < tile.tileW - 4; c += 4) {
          const gc = bc + c + dc;
          if (gc < 0 || gc >= outW) continue;
          const ti = r * tile.tileW + c;
          const gi = gr * outW + gc;
          const w2 = tile.wt[ti];
          const w1 = sumW[gi];
          if (w2 < 0.06 || w1 < 0.001) continue;
          const r1 = sumR[gi] / w1;
          const g1 = sumG[gi] / w1;
          const b1 = sumB[gi] / w1;
          const tp = ti * 4;
          sad += Math.abs(r1 - tile.buf[tp]) + Math.abs(g1 - tile.buf[tp + 1]) + Math.abs(b1 - tile.buf[tp + 2]);
          n++;
        }
      }
      if (n >= minCoarseN) {
        const score = (sad / n) * Math.pow(maxN / n, 0.25) + 0.05 * Math.hypot(dc, dr);
        if (score < bestScore) {
          bestScore = score;
          bestDC = dc;
          bestDR = dr;
          bestN = n;
        }
      }
    }
  }
  if (bestN === 0) return { sad: 999, dc: 0, dr: 0, n: 0 };
  const cDC = bestDC;
  const cDR = bestDR;
  let fineSad = Infinity;
  const minFineN = Math.max(120, Math.floor(bestN * 3));
  for (let dr = cDR - 3; dr <= cDR + 3; dr++) {
    for (let dc = cDC - 3; dc <= cDC + 3; dc++) {
      let sad = 0;
      let n = 0;
      for (let r = 2; r < tile.tileH - 2; r += 2) {
        const gr = br + r + dr;
        if (gr < 0 || gr >= outH) continue;
        for (let c = 2; c < tile.tileW - 2; c += 2) {
          const gc = bc + c + dc;
          if (gc < 0 || gc >= outW) continue;
          const ti = r * tile.tileW + c;
          const gi = gr * outW + gc;
          const w2 = tile.wt[ti];
          const w1 = sumW[gi];
          if (w2 < 0.06 || w1 < 0.001) continue;
          const r1 = sumR[gi] / w1;
          const g1 = sumG[gi] / w1;
          const b1 = sumB[gi] / w1;
          const tp = ti * 4;
          sad += Math.abs(r1 - tile.buf[tp]) + Math.abs(g1 - tile.buf[tp + 1]) + Math.abs(b1 - tile.buf[tp + 2]);
          n++;
        }
      }
      if (n >= minFineN) {
        const mean = sad / n;
        if (mean < fineSad) {
          fineSad = mean;
          bestDC = dc;
          bestDR = dr;
          bestN = n;
        }
      }
    }
  }
  return { sad: fineSad, dc: bestDC, dr: bestDR, n: bestN };
}

/**
 * (cx, cy)가 지정된 다중 인게임 스샷을 고정 3D 카메라 행렬로 1:1 (u, v) 평면에 펴고
 * 자동 픽셀 스냅 + 소프트 페더링으로 한 장의 무이음새 지도 텍스처로 합성
 */
export async function stitchBatchCameraShots(items, { cam = NSLG_ZOOM1_CAMERA, maxDim = 2200, onProgress } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('합성할 스샷이 없습니다.');
  }

  let globalMinU = Infinity;
  let globalMaxU = -Infinity;
  let globalMinV = Infinity;
  let globalMaxV = -Infinity;

  for (const item of items) {
    const fp = getCameraShotUVFootprint(item.x, item.y, cam);
    if (fp.minU < globalMinU) globalMinU = fp.minU;
    if (fp.maxU > globalMaxU) globalMaxU = fp.maxU;
    if (fp.minV < globalMinV) globalMinV = fp.minV;
    if (fp.maxV > globalMaxV) globalMaxV = fp.maxV;
  }

  globalMinU = Math.floor(globalMinU) - 8;
  globalMaxU = Math.ceil(globalMaxU) + 8;
  globalMinV = Math.floor(globalMinV) - 8;
  globalMaxV = Math.ceil(globalMaxV) + 8;

  const spanU = Math.max(10, globalMaxU - globalMinU);
  const spanV = Math.max(10, globalMaxV - globalMinV);
  const scaleUV = Math.max(1.8, Math.min(4.2, maxDim / Math.max(spanU, spanV)));
  const outW = Math.max(64, Math.min(maxDim, Math.round(spanU * scaleUV)));
  const outH = Math.max(64, Math.min(maxDim, Math.round(spanV * scaleUV)));

  const grid = {
    sumR: new Float32Array(outW * outH),
    sumG: new Float32Array(outW * outH),
    sumB: new Float32Array(outW * outH),
    sumW: new Float32Array(outW * outH),
    outW,
    outH,
    globalMinU,
    globalMinV,
    scaleUV,
  };

  // 원본 이미지 픽셀 버퍼 준비 + 초기 1.00 배율 타일 베이킹
  const prepared = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const srcW = it.image.naturalWidth || it.image.width;
    const srcH = it.image.naturalHeight || it.image.height;
    const tmpCanvas = document.createElement('canvas');
    tmpCanvas.width = srcW;
    tmpCanvas.height = srcH;
    const tmpCtx = tmpCanvas.getContext('2d', { willReadFrequently: true });
    tmpCtx.drawImage(it.image, 0, 0, srcW, srcH);
    const entry = {
      name: it.name,
      cx: it.x,
      cy: it.y,
      srcW,
      srcH,
      bytes: tmpCtx.getImageData(0, 0, srcW, srcH).data,
    };
    prepared.push(entry);
  }

  const tiles = new Map();
  for (const entry of prepared) {
    tiles.set(entry.name, bakeSingleShotTile(entry, scaleUV, cam, 1.0));
  }

  const done = new Set();
  const placed = [];
  const seedEntry =
    prepared.find((e) => Math.abs(e.cx - cam.refCenterWorld.x) < 1 && Math.abs(e.cy - cam.refCenterWorld.y) < 1) ||
    prepared[0];
  done.add(seedEntry.name);
  const seedTile = tiles.get(seedEntry.name);
  accumulateTile(seedTile, 0, 0, 1, grid, false);
  placed.push(seedTile);
  onProgress?.({ current: 1, total: items.length, name: seedEntry.name });

  const searchRad = Math.max(20, Math.round((32 * scaleUV) / 2.6));
  const zoomCandidates = [0.92, 0.96, 1.04, 1.08, 1.12];

  // 품질 우선(Best-First Prim) 순서로 겹침+SAD가 가장 좋은 스샷부터 전역 정합
  while (placed.length < prepared.length) {
    const cands = [];
    for (const entry of prepared) {
      if (done.has(entry.name)) continue;
      const ct = tiles.get(entry.name);
      const init = estimateNeighborOffset(ct, placed);
      const ov = measureTileOverlap(ct, init.initDC, init.initDR, grid);
      if (ov > 0) cands.push({ entry, ct, init, ov });
    }
    cands.sort((a, b) => b.ov - a.ov);
    const pool =
      cands.length > 0
        ? cands.slice(0, 8)
        : prepared
            .filter((e) => !done.has(e.name))
            .slice(0, 1)
            .map((entry) => ({
              entry,
              ct: tiles.get(entry.name),
              init: estimateNeighborOffset(tiles.get(entry.name), placed),
              ov: 0,
            }));

    let pick = null;
    let bestQuality = Infinity;
    for (const cand of pool) {
      let ct = cand.ct;
      const bc0 = Math.round((ct.minU - globalMinU) * scaleUV) + cand.init.initDC;
      const br0 = Math.round((ct.minV - globalMinV) * scaleUV) + cand.init.initDR;
      let al = findBestTileAlignment(ct, bc0, br0, searchRad, grid);
      let bestTotDC = cand.init.initDC + al.dc;
      let bestTotDR = cand.init.initDR + al.dr;
      if (cand.ov >= 60 && (al.sad > 44 || al.n < 120)) {
        for (const zr of zoomCandidates) {
          const tz = bakeSingleShotTile(cand.entry, scaleUV, cam, zr);
          const bcz = Math.round((tz.minU - globalMinU) * scaleUV) + cand.init.initDC;
          const brz = Math.round((tz.minV - globalMinV) * scaleUV) + cand.init.initDR;
          const az = findBestTileAlignment(tz, bcz, brz, searchRad, grid);
          if (az.n >= Math.max(300, al.n * 0.75) && az.sad < 36 && az.sad < al.sad - 8) {
            ct = tz;
            al = az;
            bestTotDC = cand.init.initDC + az.dc;
            bestTotDR = cand.init.initDR + az.dr;
          }
        }
      }
      const quality = (al.sad < 900 ? al.sad : 200) - Math.min(12, cand.ov * 0.01);
      if (quality < bestQuality) {
        bestQuality = quality;
        pick = { ...cand, ct, al, dc: bestTotDC, dr: bestTotDR };
      }
    }

    done.add(pick.entry.name);
    tiles.set(pick.entry.name, pick.ct);
    pick.ct.dc = pick.dc;
    pick.ct.dr = pick.dr;
    accumulateTile(pick.ct, pick.dc, pick.dr, 1, grid, false);
    placed.push(pick.ct);
    onProgress?.({ current: placed.length, total: items.length, name: pick.entry.name });
    await new Promise((r) => setTimeout(r, 0));
  }

  // 전역 이완(Relaxation) + 2칸 배율 스샷 재보정
  if (placed.length > 2) {
    for (let pass = 1; pass <= 3; pass++) {
      for (let i = 1; i < placed.length; i++) {
        const pt = placed[i];
        accumulateTile(pt, pt.dc, pt.dr, -1, grid, false);
        const bc = Math.round((pt.minU - globalMinU) * scaleUV) + pt.dc;
        const br = Math.round((pt.minV - globalMinV) * scaleUV) + pt.dr;
        let al = findBestTileAlignment(pt, bc, br, searchRad, grid);
        if (pass === 1 && al.sad > 44) {
          for (const zr of zoomCandidates) {
            const tz = bakeSingleShotTile(pt.item, scaleUV, cam, zr);
            const bcz = Math.round((tz.minU - globalMinU) * scaleUV) + pt.dc;
            const brz = Math.round((tz.minV - globalMinV) * scaleUV) + pt.dr;
            const az = findBestTileAlignment(tz, bcz, brz, searchRad, grid);
            if (az.n >= Math.max(400, al.n * 0.8) && az.sad < 34 && az.sad < al.sad - 10) {
              pt.zoomRel = tz.zoomRel;
              pt.minU = tz.minU;
              pt.maxU = tz.maxU;
              pt.minV = tz.minV;
              pt.maxV = tz.maxV;
              pt.tileW = tz.tileW;
              pt.tileH = tz.tileH;
              pt.buf = tz.buf;
              pt.wt = tz.wt;
              pt.fwt = tz.fwt;
              al = az;
            }
          }
        }
        if (al.n >= 160 && al.sad < 65) {
          pt.dc += al.dc;
          pt.dr += al.dr;
        }
        accumulateTile(pt, pt.dc, pt.dr, 1, grid, false);
      }
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  // 중앙 지배 블렌딩(fwt^4)으로 3D 성지 배너 고스트 최소화 최종 합성
  grid.sumR.fill(0);
  grid.sumG.fill(0);
  grid.sumB.fill(0);
  grid.sumW.fill(0);
  for (const pt of placed) {
    accumulateTile(pt, pt.dc, pt.dr, 1, grid, true);
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(outW, outH);
  const dst = outImg.data;
  const { sumR, sumG, sumB, sumW } = grid;
  for (let i = 0; i < outW * outH; i++) {
    const w = sumW[i];
    if (w <= 1e-12) continue;
    const op = i * 4;
    dst[op] = Math.min(255, Math.round(sumR[i] / w));
    dst[op + 1] = Math.min(255, Math.round(sumG[i] / w));
    dst[op + 2] = Math.min(255, Math.round(sumB[i] / w));
    dst[op + 3] = 255;
  }
  outCtx.putImageData(outImg, 0, 0);

  let dataUrl = '';
  try {
    dataUrl = outCanvas.toDataURL('image/webp', 0.9);
  } catch {
    dataUrl = outCanvas.toDataURL('image/png');
  }

  const image = await loadImageFromSrc(dataUrl);
  const centerWorld = uvToWorld((globalMinU + globalMaxU) * 0.5, (globalMinV + globalMaxV) * 0.5);

  return {
    id: `overlay-batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `일괄 1:1 합성 (${items.length}장)`,
    dataUrl,
    image,
    minU: globalMinU,
    maxU: globalMinU + outW / scaleUV,
    minV: globalMinV,
    maxV: globalMinV + outH / scaleUV,
    centerX: Math.max(1, Math.min(1500, centerWorld.wx)),
    centerY: Math.max(1, Math.min(1500, centerWorld.wy)),
    spanU,
    spanV,
    visible: true,
    opacity: 0.92,
    createdAt: Date.now(),
  };
}
