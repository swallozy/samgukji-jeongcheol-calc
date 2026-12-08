import {
  computeCleanHudWeight,
  getCameraShotUVFootprint,
  NSLG_ZOOM1_CAMERA,
  uvToWorld,
} from '@jeongcheol/core';
import { loadImageFromSrc } from './warpBake.js';

function bakeSingleShotTile(imgEl, cx, cy, scaleUV, cam) {
  const srcW = imgEl.naturalWidth || imgEl.width;
  const srcH = imgEl.naturalHeight || imgEl.height;
  const tmpCanvas = document.createElement('canvas');
  tmpCanvas.width = srcW;
  tmpCanvas.height = srcH;
  const tmpCtx = tmpCanvas.getContext('2d', { willReadFrequently: true });
  tmpCtx.drawImage(imgEl, 0, 0, srcW, srcH);
  const bytes = tmpCtx.getImageData(0, 0, srcW, srcH).data;

  const fp = getCameraShotUVFootprint(cx, cy, cam);
  const pad = 2;
  const minU = Math.floor(fp.minU) - pad;
  const maxU = Math.ceil(fp.maxU) + pad;
  const minV = Math.floor(fp.minV) - pad;
  const maxV = Math.ceil(fp.maxV) + pad;
  const tileW = Math.max(16, Math.round((maxU - minU) * scaleUV));
  const tileH = Math.max(16, Math.round((maxV - minV) * scaleUV));

  const buf = new Uint8ClampedArray(tileW * tileH * 4);
  const wt = new Float32Array(tileW * tileH);

  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = cam.H_worldRefToPx;
  const dxOff = cx - cam.refCenterWorld.x;
  const dyOff = cy - cam.refCenterWorld.y;
  const scaleX = srcW / cam.refWidth;
  const scaleY = srcH / cam.refHeight;
  const maxSX = srcW - 1.001;
  const maxSY = srcH - 1.001;

  for (let row = 0; row < tileH; row++) {
    const v = minV + (row + 0.5) / scaleUV;
    for (let col = 0; col < tileW; col++) {
      const u = minU + (col + 0.5) / scaleUV;
      const wx = (u + v) * 0.5;
      const wy = (u - v) * 0.5;
      if (wx < -2 || wy < -2 || wx > 1502 || wy > 1502) continue;

      const lx = wx - dxOff;
      const ly = wy - dyOff;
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
      const centerBias = Math.exp(-(nx * nx + ny * ny) * 2.4);
      wt[oidx] = cw * centerBias;
    }
  }

  return {
    minU,
    maxU,
    minV,
    maxV,
    tileW,
    tileH,
    buf,
    wt,
    scaleX,
    scaleY,
  };
}

/**
 * (cx, cy)가 지정된 다중 인게임 스샷을 고정 3D 카메라 행렬로 1:1 (u, v) 평면에 펴고
 * 자동 픽셀 스냅 + 소프트 페더링으로 한 장의 무이음새 지도 텍스처로 합성
 */
export async function stitchBatchCameraShots(items, { cam = NSLG_ZOOM1_CAMERA, maxDim = 1800, onProgress } = {}) {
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

  globalMinU = Math.floor(globalMinU) - 4;
  globalMaxU = Math.ceil(globalMaxU) + 4;
  globalMinV = Math.floor(globalMinV) - 4;
  globalMaxV = Math.ceil(globalMaxV) + 4;

  const spanU = Math.max(10, globalMaxU - globalMinU);
  const spanV = Math.max(10, globalMaxV - globalMinV);
  const scaleUV = Math.max(1.8, Math.min(4.2, maxDim / Math.max(spanU, spanV)));
  const outW = Math.max(64, Math.min(maxDim, Math.round(spanU * scaleUV)));
  const outH = Math.max(64, Math.min(maxDim, Math.round(spanV * scaleUV)));

  const sumR = new Float32Array(outW * outH);
  const sumG = new Float32Array(outW * outH);
  const sumB = new Float32Array(outW * outH);
  const sumW = new Float32Array(outW * outH);

  // 중앙에 가까운 순서(또는 입력 순)로 1장씩 스냅 합성
  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    onProgress?.({ current: idx + 1, total: items.length, name: item.name });
    await new Promise((r) => setTimeout(r, 0));

    const tile = bakeSingleShotTile(item.image, item.x, item.y, scaleUV, cam);
    const baseCol = Math.round((tile.minU - globalMinU) * scaleUV);
    const baseRow = Math.round((tile.minV - globalMinV) * scaleUV);

    let bestDC = 0;
    let bestDR = 0;
    if (idx > 0) {
      let bestSad = Infinity;
      for (let dr = -18; dr <= 18; dr += 3) {
        for (let dc = -18; dc <= 18; dc += 3) {
          let sad = 0;
          let matches = 0;
          for (let r = 8; r < tile.tileH - 8; r += 6) {
            const gr = baseRow + r + dr;
            if (gr < 0 || gr >= outH) continue;
            for (let c = 8; c < tile.tileW - 8; c += 6) {
              const gc = baseCol + c + dc;
              if (gc < 0 || gc >= outW) continue;
              const ti = r * tile.tileW + c;
              const gi = gr * outW + gc;
              const w2 = tile.wt[ti];
              const w1 = sumW[gi];
              if (w2 < 0.2 || w1 < 0.01) continue;
              const r1 = sumR[gi] / w1;
              const g1 = sumG[gi] / w1;
              const b1 = sumB[gi] / w1;
              const tp = ti * 4;
              sad +=
                Math.abs(r1 - tile.buf[tp]) +
                Math.abs(g1 - tile.buf[tp + 1]) +
                Math.abs(b1 - tile.buf[tp + 2]);
              matches++;
            }
          }
          if (matches > 120) {
            const mean = sad / matches;
            if (mean < bestSad) {
              bestSad = mean;
              bestDC = dc;
              bestDR = dr;
            }
          }
        }
      }

      // 1px 정밀 미세 조정
      const coarseC = bestDC;
      const coarseR = bestDR;
      let fineSad = Infinity;
      for (let dr = coarseR - 3; dr <= coarseR + 3; dr++) {
        for (let dc = coarseC - 3; dc <= coarseC + 3; dc++) {
          let sad = 0;
          let matches = 0;
          for (let r = 4; r < tile.tileH - 4; r += 4) {
            const gr = baseRow + r + dr;
            if (gr < 0 || gr >= outH) continue;
            for (let c = 4; c < tile.tileW - 4; c += 4) {
              const gc = baseCol + c + dc;
              if (gc < 0 || gc >= outW) continue;
              const ti = r * tile.tileW + c;
              const gi = gr * outW + gc;
              const w2 = tile.wt[ti];
              const w1 = sumW[gi];
              if (w2 < 0.2 || w1 < 0.01) continue;
              const r1 = sumR[gi] / w1;
              const g1 = sumG[gi] / w1;
              const b1 = sumB[gi] / w1;
              const tp = ti * 4;
              sad +=
                Math.abs(r1 - tile.buf[tp]) +
                Math.abs(g1 - tile.buf[tp + 1]) +
                Math.abs(b1 - tile.buf[tp + 2]);
              matches++;
            }
          }
          if (matches > 160) {
            const mean = sad / matches;
            if (mean < fineSad) {
              fineSad = mean;
              bestDC = dc;
              bestDR = dr;
            }
          }
        }
      }
    }

    for (let r = 0; r < tile.tileH; r++) {
      const gr = baseRow + r + bestDR;
      if (gr < 0 || gr >= outH) continue;
      for (let c = 0; c < tile.tileW; c++) {
        const gc = baseCol + c + bestDC;
        if (gc < 0 || gc >= outW) continue;
        const ti = r * tile.tileW + c;
        const w = tile.wt[ti];
        if (w <= 0) continue;
        const wp = w * w * w * w;
        const gi = gr * outW + gc;
        const tp = ti * 4;
        sumR[gi] += tile.buf[tp] * wp;
        sumG[gi] += tile.buf[tp + 1] * wp;
        sumB[gi] += tile.buf[tp + 2] * wp;
        sumW[gi] += wp;
      }
    }
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(outW, outH);
  const dst = outImg.data;
  for (let i = 0; i < outW * outH; i++) {
    const w = sumW[i];
    if (w <= 1e-8) continue;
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
    maxU: globalMaxU,
    minV: globalMinV,
    maxV: globalMaxV,
    centerX: Math.max(1, Math.min(1500, centerWorld.wx)),
    centerY: Math.max(1, Math.min(1500, centerWorld.wy)),
    spanU,
    spanV,
    visible: true,
    opacity: 0.88,
    createdAt: Date.now(),
  };
}
