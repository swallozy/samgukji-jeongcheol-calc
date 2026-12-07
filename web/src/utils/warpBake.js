import { applyHomography, uvToWorld } from '@jeongcheol/core';

/**
 * 4점 호모그래피 역행렬(worldToSrc)을 사용해 원본 스샷을
 * 1:1 직교 (u = wx+wy, v = wx-wy) 평면 캔버스로 이중선형(Bilinear) 보간해 굽는다.
 */
export function bakeScreenshotToUVCanvas(imgEl, H_worldToSrc, bounds, maxDim = 1536) {
  const srcW = imgEl.naturalWidth || imgEl.width;
  const srcH = imgEl.naturalHeight || imgEl.height;
  if (!srcW || !srcH || !H_worldToSrc || !bounds?.ok) {
    throw new Error('유효한 스샷 또는 변환 경계가 없습니다.');
  }

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  srcCtx.drawImage(imgEl, 0, 0, srcW, srcH);
  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

  const { minU, minV, spanU, spanV } = bounds;
  const maxSpan = Math.max(spanU, spanV);
  const pxPerUV = Math.min(7, maxDim / Math.max(1, maxSpan));
  const outW = Math.max(64, Math.min(maxDim, Math.round(spanU * pxPerUV)));
  const outH = Math.max(64, Math.min(maxDim, Math.round(spanV * pxPerUV)));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(outW, outH);
  const dst = outImg.data;

  // 중앙 기준 w 부호 확인 (카메라 뒤쪽 소실점 반전 방지)
  const centerWorld = uvToWorld((minU + minU + spanU) * 0.5, (minV + minV + spanV) * 0.5);
  const centerSample = applyHomography(H_worldToSrc, centerWorld.wx, centerWorld.wy);
  const centerSign = centerSample && centerSample.w < 0 ? -1 : 1;

  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H_worldToSrc;
  const invW = 1 / outW;
  const invH = 1 / outH;
  const maxSX = srcW - 1.001;
  const maxSY = srcH - 1.001;

  for (let row = 0; row < outH; row++) {
    const v = minV + (row + 0.5) * invH * spanV;
    const rowOffset = row * outW * 4;
    for (let col = 0; col < outW; col++) {
      const u = minU + (col + 0.5) * invW * spanU;
      const wx = (u + v) * 0.5;
      const wy = (u - v) * 0.5;
      if (wx < -12 || wx > 1512 || wy < -12 || wy > 1512) continue;

      const w = h6 * wx + h7 * wy + h8;
      if (w * centerSign <= 1e-4) continue;
      const sx = (h0 * wx + h1 * wy + h2) / w;
      const sy = (h3 * wx + h4 * wy + h5) / w;
      if (sx < 0 || sx >= maxSX || sy < 0 || sy >= maxSY) continue;

      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const ifx = 1 - fx;
      const ify = 1 - fy;

      const idx00 = (y0 * srcW + x0) * 4;
      const idx10 = idx00 + 4;
      const idx01 = idx00 + srcW * 4;
      const idx11 = idx01 + 4;

      const w00 = ifx * ify;
      const w10 = fx * ify;
      const w01 = ifx * fy;
      const w11 = fx * fy;

      const outIdx = rowOffset + col * 4;
      dst[outIdx] = (srcData[idx00] * w00 + srcData[idx10] * w10 + srcData[idx01] * w01 + srcData[idx11] * w11) | 0;
      dst[outIdx + 1] = (srcData[idx00 + 1] * w00 + srcData[idx10 + 1] * w10 + srcData[idx01 + 1] * w01 + srcData[idx11 + 1] * w11) | 0;
      dst[outIdx + 2] = (srcData[idx00 + 2] * w00 + srcData[idx10 + 2] * w10 + srcData[idx01 + 2] * w01 + srcData[idx11 + 2] * w11) | 0;
      dst[outIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  let dataUrl = '';
  try {
    dataUrl = outCanvas.toDataURL('image/webp', 0.9);
  } catch {
    dataUrl = outCanvas.toDataURL('image/png');
  }
  return { canvas: outCanvas, outW, outH, dataUrl };
}

export function loadImageFromSrc(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 불러오지 못했습니다.'));
    img.src = src;
  });
}
