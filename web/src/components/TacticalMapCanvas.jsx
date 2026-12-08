import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildRouteTileTicks,
  describeW2TerrainAt,
  findNearestW2Region,
  getW2TerrainGrid,
  getWulingFineTerrainAt,
  getWulingTerrainGrid,
  MAP_MARKER_TYPES,
  W2_FERRY_LINKS,
  W2_MAP_META,
  W2_MOUNTAIN_RIDGES,
  W2_RIVERS,
  W2_TERRAIN_CELL_TILES,
  W2_TERRAIN_GRID_SIZE,
  W2_TERRAIN_ZONES,
  W2_TRUNK_ROADS,
  WULING_TERRAIN_CELL_TILES,
  WULING_TERRAIN_HEIGHT,
  WULING_TERRAIN_WIDTH,
} from '@jeongcheol/core';

const SQRT2 = Math.SQRT2;
const MIN_PX_PER_TILE = 0.42;
const MAX_PX_PER_TILE = 26;

function clampCam(cam) {
  return {
    cx: Math.max(1, Math.min(1500, cam.cx)),
    cy: Math.max(1, Math.min(1500, cam.cy)),
    pxPerTile: Math.max(MIN_PX_PER_TILE, Math.min(MAX_PX_PER_TILE, cam.pxPerTile)),
  };
}

function worldToScreen(wx, wy, cam, cssW, cssH) {
  const step = cam.pxPerTile / SQRT2;
  return {
    sx: cssW / 2 + ((wx - cam.cx) + (wy - cam.cy)) * step,
    sy: cssH / 2 + ((wx - cam.cx) - (wy - cam.cy)) * step,
  };
}

function screenToWorldFloat(sx, sy, cam, cssW, cssH) {
  const step = cam.pxPerTile / SQRT2;
  const a = (sx - cssW / 2) / step;
  const b = (sy - cssH / 2) / step;
  return {
    x: cam.cx + (a + b) / 2,
    y: cam.cy + (a - b) / 2,
  };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function boxesOverlap(a, b, pad = 3) {
  return !(
    a.x + a.w + pad < b.x ||
    b.x + b.w + pad < a.x ||
    a.y + a.h + pad < b.y ||
    b.y + b.h + pad < a.y
  );
}

export function TacticalMapCanvas({
  camera,
  onCameraChange,
  markers,
  selectedMarkerId,
  onSelectMarker,
  route,
  toolMode,
  showGrid,
  showTerrainRef,
  showVectorOverlay,
  showBuiltinVectors = true,
  warpedOverlays = [],
  customVectors = null,
  traceDraft = null,
  onCanvasClickWorld,
  onHoverWorld,
}) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const rasterRef = useRef(null);
  const terrainRasterRef = useRef(null);
  const [rasterLoaded, setRasterLoaded] = useState(false);
  const [hoverScreenMarkerId, setHoverScreenMarkerId] = useState(null);
  const [hoverWorldPt, setHoverWorldPt] = useState(null);
  const screenMarkersRef = useRef([]);
  const dragRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origCx: camera.cx,
    origCy: camera.cy,
  });

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      rasterRef.current = img;
      setRasterLoaded(true);
    };
    img.src = W2_MAP_META.imagePath;
  }, []);

  // Pre-bake low-zoom (pxPerTile < 2.0) 900x900 UV terrain overview (W2 coarse + Wuling 2x2 fine)
  useEffect(() => {
    if (terrainRasterRef.current || typeof document === 'undefined') return;
    const off = document.createElement('canvas');
    off.width = 900;
    off.height = 900;
    const octx = off.getContext('2d');
    const sc = 0.3; // u: 0..3000, v: -1500..1500
    const drawOffDiamond = (wx0, wy0, cell, fill) => {
      const cx = wx0 + cell * 0.5;
      const cy = wy0 + cell * 0.5;
      const u0 = cx + cy;
      const v0 = cx - cy;
      const px = u0 * sc;
      const py = (v0 + 1500) * sc;
      const hr = Math.max(0.8, cell * sc);
      octx.fillStyle = fill;
      octx.beginPath();
      octx.moveTo(px - hr, py);
      octx.lineTo(px, py - hr);
      octx.lineTo(px + hr, py);
      octx.lineTo(px, py + hr);
      octx.closePath();
      octx.fill();
    };
    const coarse = getW2TerrainGrid();
    for (let gy = 0; gy < W2_TERRAIN_GRID_SIZE; gy += 1) {
      for (let gx = 0; gx < W2_TERRAIN_GRID_SIZE; gx += 1) {
        const val = coarse[gy * W2_TERRAIN_GRID_SIZE + gx];
        if (val === 0) continue;
        const wx0 = gx * W2_TERRAIN_CELL_TILES + 1;
        const wy0 = gy * W2_TERRAIN_CELL_TILES + 1;
        if (getWulingFineTerrainAt(wx0 + 2, wy0 + 2) !== 0) continue;
        drawOffDiamond(wx0, wy0, W2_TERRAIN_CELL_TILES, val === 1 ? 'rgba(104, 84, 64, 0.72)' : 'rgba(29, 128, 172, 0.72)');
      }
    }
    const fine = getWulingTerrainGrid();
    for (let gy = 0; gy < WULING_TERRAIN_HEIGHT; gy += 1) {
      for (let gx = 0; gx < WULING_TERRAIN_WIDTH; gx += 1) {
        const val = fine[gy * WULING_TERRAIN_WIDTH + gx];
        if (val !== 2 && val !== 3) continue;
        const wx0 = gx * WULING_TERRAIN_CELL_TILES + 1;
        const wy0 = gy * WULING_TERRAIN_CELL_TILES + 1;
        drawOffDiamond(wx0, wy0, WULING_TERRAIN_CELL_TILES, val === 2 ? 'rgba(116, 92, 70, 0.85)' : 'rgba(32, 138, 184, 0.82)');
      }
    }
    terrainRasterRef.current = off;
  }, []);

  // Mouse wheel zoom centered on cursor (works reliably on mount/toggle)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
      onCameraChange((prev) => {
        const nextScale = Math.max(MIN_PX_PER_TILE, Math.min(MAX_PX_PER_TILE, prev.pxPerTile * factor));
        const before = screenToWorldFloat(sx, sy, prev, rect.width, rect.height);
        const step = nextScale / SQRT2;
        const dxScreen = sx - rect.width / 2;
        const dyScreen = sy - rect.height / 2;
        const a = dxScreen / step;
        const b = dyScreen / step;
        const nextCx = before.x - (a + b) / 2;
        const nextCy = before.y - (a - b) / 2;
        return clampCam({ cx: nextCx, cy: nextCy, pxPerTile: nextScale });
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [onCameraChange]);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const cssW = wrap.clientWidth;
    const cssH = wrap.clientHeight;
    if (cssW <= 0 || cssH <= 0) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);

    // Outer tactical void
    ctx.fillStyle = '#0a0f14';
    ctx.fillRect(0, 0, cssW, cssH);

    // Outer 1..1500 world diamond
    const corners = [
      worldToScreen(1, 1500, camera, cssW, cssH),
      worldToScreen(1500, 1500, camera, cssW, cssH),
      worldToScreen(1500, 1, camera, cssW, cssH),
      worldToScreen(1, 1, camera, cssW, cssH),
    ];

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(corners[0].sx, corners[0].sy);
    ctx.lineTo(corners[1].sx, corners[1].sy);
    ctx.lineTo(corners[2].sx, corners[2].sy);
    ctx.lineTo(corners[3].sx, corners[3].sy);
    ctx.closePath();
    ctx.clip();

    // Base moss-green 2D tactical field (Tianxia Ark style)
    ctx.fillStyle = '#1b3625';
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle checker turf blocks for depth when zoomed into 1:1 tiles
    const p1 = screenToWorldFloat(0, 0, camera, cssW, cssH);
    const p2 = screenToWorldFloat(cssW, 0, camera, cssW, cssH);
    const p3 = screenToWorldFloat(cssW, cssH, camera, cssW, cssH);
    const p4 = screenToWorldFloat(0, cssH, camera, cssW, cssH);
    const minWX = Math.max(1, Math.floor(Math.min(p1.x, p2.x, p3.x, p4.x)) - 2);
    const maxWX = Math.min(1500, Math.ceil(Math.max(p1.x, p2.x, p3.x, p4.x)) + 2);
    const minWY = Math.max(1, Math.floor(Math.min(p1.y, p2.y, p3.y, p4.y)) - 2);
    const maxWY = Math.min(1500, Math.ceil(Math.max(p1.y, p2.y, p3.y, p4.y)) + 2);

    if (camera.pxPerTile >= 7 && (maxWX - minWX) * (maxWY - minWY) <= 4500) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.024)';
      for (let gx = minWX; gx <= maxWX; gx += 1) {
        for (let gy = minWY; gy <= maxWY; gy += 1) {
          if (((gx + gy) & 1) === 0) continue;
          const a = worldToScreen(gx - 0.5, gy + 0.5, camera, cssW, cssH);
          const b = worldToScreen(gx + 0.5, gy + 0.5, camera, cssW, cssH);
          const c = worldToScreen(gx + 0.5, gy - 0.5, camera, cssW, cssH);
          const d = worldToScreen(gx - 0.5, gy - 0.5, camera, cssW, cssH);
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.lineTo(c.sx, c.sy);
          ctx.lineTo(d.sx, d.sy);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Optional raster terrain texture ONLY at low-medium zoom so 1:1 stays crisp
    if (showTerrainRef && rasterLoaded && rasterRef.current && camera.pxPerTile < 4.5) {
      const topLeftWorld = worldToScreen(1, 1500, camera, cssW, cssH);
      const bottomRightWorld = worldToScreen(1500, 1, camera, cssW, cssH);
      const leftWorld = worldToScreen(1, 1, camera, cssW, cssH);
      const rightWorld = worldToScreen(1500, 1500, camera, cssW, cssH);
      const scaleX = (rightWorld.sx - leftWorld.sx) / (W2_MAP_META.diamondRadius * 2);
      const scaleY = (bottomRightWorld.sy - topLeftWorld.sy) / (W2_MAP_META.diamondRadius * 2);
      const centerWorld = worldToScreen(750.5, 750.5, camera, cssW, cssH);
      const drawW = W2_MAP_META.imageWidth * scaleX;
      const drawH = W2_MAP_META.imageHeight * scaleY;
      const drawX = centerWorld.sx - W2_MAP_META.diamondCenterX * scaleX;
      const drawY = centerWorld.sy - W2_MAP_META.diamondCenterY * scaleY;

      const fadeAlpha =
        camera.pxPerTile <= 2.2 ? 0.52 : Math.max(0.08, 0.52 * (1 - (camera.pxPerTile - 2.2) / 2.3));
      ctx.save();
      ctx.globalAlpha = fadeAlpha;
      ctx.drawImage(rasterRef.current, drawX, drawY, drawW, drawH);
      ctx.restore();
    }

    // 4-point Homography Warped 1:1 Screenshot Overlays (UV-aligned!)
    warpedOverlays.forEach((ov) => {
      if (!ov?.visible || !ov?.image) return;
      const tl = worldToScreen((ov.minU + ov.minV) * 0.5, (ov.minU - ov.minV) * 0.5, camera, cssW, cssH);
      const br = worldToScreen((ov.maxU + ov.maxV) * 0.5, (ov.maxU - ov.maxV) * 0.5, camera, cssW, cssH);
      const drawW = br.sx - tl.sx;
      const drawH = br.sy - tl.sy;
      if (drawW <= 1 || drawH <= 1) return;
      if (tl.sx > cssW + 20 || br.sx < -20 || tl.sy > cssH + 20 || br.sy < -20) return;
      ctx.save();
      ctx.globalAlpha = Number.isFinite(ov.opacity) ? ov.opacity : 0.78;
      ctx.drawImage(ov.image, tl.sx, tl.sy, drawW, drawH);
      ctx.restore();
    });

    // Tianxia Ark style crisp 2D terrain tile layer (W2 10x10 coarse + Wuling 2x2 extracted small hills & rivers)
    if (camera.pxPerTile < 2.0 && terrainRasterRef.current) {
      const tl = worldToScreen(-750, 750, camera, cssW, cssH);
      const br = worldToScreen(2250, 750, camera, cssW, cssH);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(terrainRasterRef.current, tl.sx, tl.sy, br.sx - tl.sx, br.sy - tl.sy);
      ctx.restore();
    } else {
      const appendDiamond = (x0, y0, cell) => {
        const a = worldToScreen(x0, y0 + cell, camera, cssW, cssH);
        const b = worldToScreen(x0 + cell, y0 + cell, camera, cssW, cssH);
        const c = worldToScreen(x0 + cell, y0, camera, cssW, cssH);
        const d = worldToScreen(x0, y0, camera, cssW, cssH);
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.lineTo(c.sx, c.sy);
        ctx.lineTo(d.sx, d.sy);
        ctx.closePath();
      };
      const appendHatch = (x0, y0, cell) => {
        const a = worldToScreen(x0 + cell * 0.15, y0 + cell * 0.85, camera, cssW, cssH);
        const c = worldToScreen(x0 + cell * 0.85, y0 + cell * 0.15, camera, cssW, cssH);
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(c.sx, c.sy);
        const b = worldToScreen(x0 + cell * 0.5, y0 + cell * 0.9, camera, cssW, cssH);
        const d = worldToScreen(x0 + cell * 0.9, y0 + cell * 0.5, camera, cssW, cssH);
        ctx.moveTo(b.sx, b.sy);
        ctx.lineTo(d.sx, d.sy);
      };

      const step = camera.pxPerTile / SQRT2;
      const renderRivers = [];
      const renderMountains = [];

      // Coarse 10x10 W2 terrain outside Wuling fine coverage
      const coarse = getW2TerrainGrid();
      const cMinX = Math.max(0, Math.floor((minWX - 1) / W2_TERRAIN_CELL_TILES));
      const cMaxX = Math.min(W2_TERRAIN_GRID_SIZE - 1, Math.floor((maxWX - 1) / W2_TERRAIN_CELL_TILES));
      const cMinY = Math.max(0, Math.floor((minWY - 1) / W2_TERRAIN_CELL_TILES));
      const cMaxY = Math.min(W2_TERRAIN_GRID_SIZE - 1, Math.floor((maxWY - 1) / W2_TERRAIN_CELL_TILES));
      for (let gy = cMinY; gy <= cMaxY; gy += 1) {
        const y0 = gy * W2_TERRAIN_CELL_TILES + 1;
        for (let gx = cMinX; gx <= cMaxX; gx += 1) {
          const val = coarse[gy * W2_TERRAIN_GRID_SIZE + gx];
          if (val === 0) continue;
          const x0 = gx * W2_TERRAIN_CELL_TILES + 1;
          if (getWulingFineTerrainAt(x0 + 2, y0 + 2) !== 0) continue;
          if (val === 1) renderMountains.push([x0, y0, W2_TERRAIN_CELL_TILES]);
          else if (val === 2) renderRivers.push([x0, y0, W2_TERRAIN_CELL_TILES]);
        }
      }

      // High-res 2x2 Wuling extracted rivers & small rock ridges
      const fine = getWulingTerrainGrid();
      const fMinX = Math.max(0, Math.floor((minWX - 1) / WULING_TERRAIN_CELL_TILES));
      const fMaxX = Math.min(WULING_TERRAIN_WIDTH - 1, Math.floor((maxWX - 1) / WULING_TERRAIN_CELL_TILES));
      const fMinY = Math.max(0, Math.floor((minWY - 1) / WULING_TERRAIN_CELL_TILES));
      const fMaxY = Math.min(WULING_TERRAIN_HEIGHT - 1, Math.floor((maxWY - 1) / WULING_TERRAIN_CELL_TILES));
      if (fMaxX >= fMinX && fMaxY >= fMinY) {
        for (let gy = fMinY; gy <= fMaxY; gy += 1) {
          const y0 = gy * WULING_TERRAIN_CELL_TILES + 1;
          for (let gx = fMinX; gx <= fMaxX; gx += 1) {
            const val = fine[gy * WULING_TERRAIN_WIDTH + gx];
            if (val !== 2 && val !== 3) continue;
            const x0 = gx * WULING_TERRAIN_CELL_TILES + 1;
            if (val === 3) renderRivers.push([x0, y0, WULING_TERRAIN_CELL_TILES]);
            else renderMountains.push([x0, y0, WULING_TERRAIN_CELL_TILES]);
          }
        }
      }

      if (renderRivers.length > 0) {
        ctx.beginPath();
        for (let i = 0; i < renderRivers.length; i += 1) {
          const [x0, y0, cell] = renderRivers[i];
          appendDiamond(x0, y0, cell);
        }
        ctx.fillStyle = 'rgba(26, 128, 174, 0.78)';
        ctx.fill();
        if (step >= 2.2) {
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.34)';
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }
      }

      if (renderMountains.length > 0) {
        ctx.beginPath();
        for (let i = 0; i < renderMountains.length; i += 1) {
          const [x0, y0, cell] = renderMountains[i];
          appendDiamond(x0, y0, cell);
        }
        ctx.fillStyle = 'rgba(106, 84, 65, 0.82)';
        ctx.fill();
        if (step >= 2.0) {
          ctx.strokeStyle = 'rgba(196, 168, 138, 0.42)';
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }
        if (camera.pxPerTile >= 3.0) {
          ctx.beginPath();
          for (let i = 0; i < renderMountains.length; i += 1) {
            const [x0, y0, cell] = renderMountains[i];
            appendHatch(x0, y0, cell);
          }
          ctx.strokeStyle = 'rgba(226, 206, 182, 0.34)';
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }
      }
    }

    // Region polygons & subtle vector borders
    if (!showTerrainRef || showVectorOverlay || camera.pxPerTile >= 1.2) {
      W2_TERRAIN_ZONES.forEach((zone) => {
        ctx.beginPath();
        zone.points.forEach(([px, py], i) => {
          const s = worldToScreen(px, py, camera, cssW, cssH);
          if (i === 0) ctx.moveTo(s.sx, s.sy);
          else ctx.lineTo(s.sx, s.sy);
        });
        ctx.closePath();
        ctx.fillStyle =
          zone.id === 'wuling'
            ? 'rgba(52, 211, 153, 0.06)'
            : zone.group === 'core'
            ? 'rgba(240, 179, 66, 0.05)'
            : 'rgba(148, 163, 184, 0.025)';
        ctx.fill();
        ctx.strokeStyle =
          zone.id === 'wuling' ? 'rgba(251, 211, 125, 0.42)' : 'rgba(203, 213, 225, 0.2)';
        ctx.lineWidth = zone.id === 'wuling' ? 1.6 : 1;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      });
    }

    // Adaptive coordinate grid (300 -> 50 -> 10 -> true 1x1 diamond tiles!)
    const drawGridLines = (stepTiles, strokeStyle, lineWidth, dashed = false) => {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.setLineDash(dashed ? [3, 4] : []);
      ctx.beginPath();
      const startX = Math.max(stepTiles, Math.floor(minWX / stepTiles) * stepTiles);
      for (let x = startX; x <= maxWX; x += stepTiles) {
        const a = worldToScreen(x, minWY, camera, cssW, cssH);
        const b = worldToScreen(x, maxWY, camera, cssW, cssH);
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
      }
      const startY = Math.max(stepTiles, Math.floor(minWY / stepTiles) * stepTiles);
      for (let y = startY; y <= maxWY; y += stepTiles) {
        const a = worldToScreen(minWX, y, camera, cssW, cssH);
        const b = worldToScreen(maxWX, y, camera, cssW, cssH);
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    };

    if (showGrid) {
      if (camera.pxPerTile >= 6) {
        drawGridLines(1, 'rgba(255, 255, 255, 0.09)', 0.75, false);
        drawGridLines(10, 'rgba(251, 211, 125, 0.22)', 1.1, false);
      } else if (camera.pxPerTile >= 1.5) {
        drawGridLines(10, 'rgba(255, 255, 255, 0.065)', 0.7, false);
        drawGridLines(50, 'rgba(251, 211, 125, 0.2)', 1.0, true);
      } else {
        drawGridLines(300, 'rgba(251, 211, 125, 0.24)', 1, true);
      }
    }

    // World map outer border (1..1500)
    const pCorner00 = worldToScreen(1, 1, camera, cssW, cssH);
    const pCorner01 = worldToScreen(1, 1500, camera, cssW, cssH);
    const pCorner11 = worldToScreen(1500, 1500, camera, cssW, cssH);
    const pCorner10 = worldToScreen(1500, 1, camera, cssW, cssH);
    ctx.beginPath();
    ctx.moveTo(pCorner00.sx, pCorner00.sy);
    ctx.lineTo(pCorner01.sx, pCorner01.sy);
    ctx.lineTo(pCorner11.sx, pCorner11.sy);
    ctx.lineTo(pCorner10.sx, pCorner10.sy);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.48)';
    ctx.lineWidth = camera.pxPerTile >= 3 ? 2.4 : 1.4;
    ctx.stroke();

    const drawRoadPath = (road, custom = false) => {
      if (!road || road.length < 2) return;
      ctx.beginPath();
      road.forEach(([x, y], i) => {
        const p = worldToScreen(x, y, camera, cssW, cssH);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      const roadW = Math.max(2, Math.min(9, camera.pxPerTile * 0.55));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = custom ? 'rgba(245, 198, 107, 0.36)' : 'rgba(214, 179, 118, 0.28)';
      ctx.lineWidth = roadW + 3;
      ctx.stroke();
      ctx.strokeStyle = custom ? '#f5c66b' : 'rgba(229, 196, 134, 0.62)';
      ctx.lineWidth = roadW;
      ctx.stroke();
    };

    const drawRiverPath = (points, width = 2.4, custom = false) => {
      if (!points || points.length < 2) return;
      ctx.beginPath();
      points.forEach(([x, y], i) => {
        const p = worldToScreen(x, y, camera, cssW, cssH);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      const rWidth = Math.max(width * 1.4, width * Math.min(3.5, Math.sqrt(camera.pxPerTile)));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(14, 116, 144, 0.48)';
      ctx.lineWidth = rWidth + 3;
      ctx.stroke();
      ctx.strokeStyle = custom ? '#7dd3fc' : '#38bdf8';
      ctx.lineWidth = rWidth;
      ctx.globalAlpha = custom ? 0.92 : 0.78;
      ctx.stroke();
      ctx.globalAlpha = 1;
    };

    const drawRidgePath = (points, custom = false) => {
      if (!points || points.length < 2) return;
      ctx.beginPath();
      points.forEach(([x, y], i) => {
        const p = worldToScreen(x, y, camera, cssW, cssH);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      const ridgeW = Math.max(4.5, 3.4 * Math.sqrt(camera.pxPerTile));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.68)';
      ctx.lineWidth = ridgeW + 4;
      ctx.stroke();
      ctx.strokeStyle = custom ? 'rgba(203, 213, 225, 0.78)' : 'rgba(148, 163, 184, 0.56)';
      ctx.lineWidth = ridgeW;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
      ctx.lineWidth = Math.max(1.2, ridgeW * 0.28);
      ctx.stroke();
    };

    // Dirt / Trunk Roads
    if (showBuiltinVectors) {
      W2_TRUNK_ROADS.forEach((road) => drawRoadPath(road, false));
    }
    (customVectors?.roads || []).forEach((item) => drawRoadPath(item.points, true));

    // Rivers & Mountain Ridges outside Wuling fine grid (inside Wuling, crisp 2x2 extracted tiles already render!)
    const inWulingFineBox = (pts) =>
      Array.isArray(pts) &&
      pts.length > 0 &&
      pts.every(([x, y]) => x <= WULING_TERRAIN_WIDTH * WULING_TERRAIN_CELL_TILES && y <= WULING_TERRAIN_HEIGHT * WULING_TERRAIN_CELL_TILES);

    if (showBuiltinVectors) {
      W2_RIVERS.forEach((river) => {
        if (!inWulingFineBox(river.points)) drawRiverPath(river.points, river.width, false);
      });
    }
    (customVectors?.rivers || []).forEach((item) => drawRiverPath(item.points, item.width || 2.4, true));

    // Mountain ridges (multi-pass dark base + rock ridge spine)
    if (showBuiltinVectors) {
      W2_MOUNTAIN_RIDGES.forEach((ridge) => {
        if (!inWulingFineBox(ridge.points)) drawRidgePath(ridge.points, false);
      });
    }
    (customVectors?.ridges || []).forEach((item) => drawRidgePath(item.points, true));

    // Live Terrain Trace Draft Polyline
    if (traceDraft?.points?.length) {
      const traceColor =
        traceDraft.kind === 'river'
          ? '#38bdf8'
          : traceDraft.kind === 'ridge'
          ? '#cbd5e1'
          : '#f5c66b';
      ctx.beginPath();
      traceDraft.points.forEach(([x, y], i) => {
        const p = worldToScreen(x, y, camera, cssW, cssH);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      if (hoverWorldPt?.inBounds) {
        const hp = worldToScreen(hoverWorldPt.x, hoverWorldPt.y, camera, cssW, cssH);
        ctx.lineTo(hp.sx, hp.sy);
      }
      ctx.strokeStyle = traceColor;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      traceDraft.points.forEach(([x, y], i) => {
        const p = worldToScreen(x, y, camera, cssW, cssH);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, i === 0 ? 5 : 4, 0, Math.PI * 2);
        ctx.fillStyle = traceColor;
        ctx.fill();
        ctx.strokeStyle = '#0b1018';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      });
    }

    // Ferry dock crossings connecting A <-> center <-> B
    W2_FERRY_LINKS.forEach((link) => {
      ctx.beginPath();
      link.points.forEach(([x, y], i) => {
        const p = worldToScreen(x, y, camera, cssW, cssH);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = Math.max(2.2, Math.min(5, camera.pxPerTile * 0.32));
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // Subtle region watermarks
    if (camera.pxPerTile < 8) {
      W2_TERRAIN_ZONES.forEach((z) => {
        const p = worldToScreen(z.labelX, z.labelY, camera, cssW, cssH);
        if (p.sx < -80 || p.sx > cssW + 80 || p.sy < -40 || p.sy > cssH + 40) return;
        ctx.font = `800 ${z.id === 'wuling' ? 14 : 12}px Pretendard, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = z.id === 'wuling' ? 'rgba(253, 224, 141, 0.45)' : 'rgba(226, 232, 240, 0.28)';
        ctx.fillText(z.name, p.sx, p.sy);
      });
    }

    // City territory dashed diamond footprints (at medium/deep zoom, like Tianxia Ark!)
    if (camera.pxPerTile >= 1.6) {
      markers.forEach((mk) => {
        if (mk.type !== 'city' && mk.type !== 'gate') return;
        const rad = mk.type === 'gate' ? 3 : Number(mk.level) >= 13 ? 5 : 4;
        const t1 = worldToScreen(mk.x - rad, mk.y + rad, camera, cssW, cssH);
        const t2 = worldToScreen(mk.x + rad, mk.y + rad, camera, cssW, cssH);
        const t3 = worldToScreen(mk.x + rad, mk.y - rad, camera, cssW, cssH);
        const t4 = worldToScreen(mk.x - rad, mk.y - rad, camera, cssW, cssH);
        if (
          Math.max(t1.sx, t2.sx, t3.sx, t4.sx) < -20 ||
          Math.min(t1.sx, t2.sx, t3.sx, t4.sx) > cssW + 20 ||
          Math.max(t1.sy, t2.sy, t3.sy, t4.sy) < -20 ||
          Math.min(t1.sy, t2.sy, t3.sy, t4.sy) > cssH + 20
        ) {
          return;
        }
        ctx.beginPath();
        ctx.moveTo(t1.sx, t1.sy);
        ctx.lineTo(t2.sx, t2.sy);
        ctx.lineTo(t3.sx, t3.sy);
        ctx.lineTo(t4.sx, t4.sy);
        ctx.closePath();
        ctx.fillStyle =
          mk.type === 'gate' ? 'rgba(167, 139, 250, 0.14)' : 'rgba(251, 211, 125, 0.1)';
        ctx.fill();
        ctx.strokeStyle =
          mk.type === 'gate' ? 'rgba(167, 139, 250, 0.7)' : 'rgba(251, 211, 125, 0.65)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      });
    }

    // Hovered 1x1 diamond tile highlight
    if (hoverWorldPt && hoverWorldPt.inBounds) {
      const hx = hoverWorldPt.x;
      const hy = hoverWorldPt.y;
      const ha = worldToScreen(hx - 0.5, hy + 0.5, camera, cssW, cssH);
      const hb = worldToScreen(hx + 0.5, hy + 0.5, camera, cssW, cssH);
      const hc = worldToScreen(hx + 0.5, hy - 0.5, camera, cssW, cssH);
      const hd = worldToScreen(hx - 0.5, hy - 0.5, camera, cssW, cssH);
      ctx.beginPath();
      ctx.moveTo(ha.sx, ha.sy);
      ctx.lineTo(hb.sx, hb.sy);
      ctx.lineTo(hc.sx, hc.sy);
      ctx.lineTo(hd.sx, hd.sy);
      ctx.closePath();
      ctx.fillStyle = 'rgba(251, 211, 125, 0.24)';
      ctx.fill();
      ctx.strokeStyle = '#fbd37d';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Road route polyline + step ticks
    if (route?.hasRoute !== false && route?.points?.length >= 2) {
      const routeScreenPts = route.points.map((pt) => worldToScreen(pt.x, pt.y, camera, cssW, cssH));
      ctx.beginPath();
      routeScreenPts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(9, 13, 20, 0.85)';
      ctx.lineWidth = 6;
      ctx.stroke();

      ctx.strokeStyle = '#fbd37d';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Route ticks with smart spacing
      if (route.rawTotalTiles > 0) {
        let totalPxLen = 0;
        for (let i = 0; i < routeScreenPts.length - 1; i += 1) {
          totalPxLen += Math.hypot(
            routeScreenPts[i + 1].sx - routeScreenPts[i].sx,
            routeScreenPts[i + 1].sy - routeScreenPts[i].sy
          );
        }
        const maxTicks = Math.max(2, Math.floor(totalPxLen / 38));
        const step = [10, 20, 25, 50, 100, 200, 300].find(
          (s) => Math.floor((route.rawTotalTiles - 1) / s) <= maxTicks
        ) ?? 300;
        const ticks = buildRouteTileTicks(route.points, step);
        ctx.font = '800 10.5px Pretendard, sans-serif';
        ticks.forEach((tk) => {
          const tp = worldToScreen(tk.x, tk.y, camera, cssW, cssH);
          const lbl = String(tk.tileIndex);
          const rw = Math.max(18, ctx.measureText(lbl).width + 8);
          const rh = 15;
          drawRoundedRect(ctx, tp.sx - rw / 2, tp.sy - rh / 2, rw, rh, 7);
          ctx.fillStyle = '#0f172a';
          ctx.fill();
          ctx.strokeStyle = '#e5a93c';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = '#fde68a';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, tp.sx, tp.sy + 0.5);
        });
      }

      // Waypoint pins
      (route.waypoints || []).forEach((wp, idx) => {
        const p = worldToScreen(wp.x, wp.y, camera, cssW, cssH);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 8.5, 0, Math.PI * 2);
        ctx.fillStyle = '#0c192c';
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#bae6fd';
        ctx.font = '800 10px Pretendard, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), p.sx, p.sy + 0.5);
      });

      // Start & End badges
      const sp = routeScreenPts[0];
      const ep = routeScreenPts[routeScreenPts.length - 1];
      if (sp) {
        ctx.beginPath();
        ctx.arc(sp.sx, sp.sy, 10, 0, Math.PI * 2);
        ctx.fillStyle = '#064e3b';
        ctx.fill();
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.fillStyle = '#ecfdf5';
        ctx.font = '800 11px Pretendard, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('출', sp.sx, sp.sy + 0.5);
      }
      if (ep) {
        ctx.beginPath();
        ctx.arc(ep.sx, ep.sy, 10, 0, Math.PI * 2);
        ctx.fillStyle = '#4c0519';
        ctx.fill();
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.fillStyle = '#ffe4e6';
        ctx.font = '800 11px Pretendard, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('목', ep.sx, ep.sy + 0.5);
      }
    }

    // Markers (sorted by priority for non-overlapping labels!)
    const priorityScore = (mk) => {
      if (mk.id === selectedMarkerId) return 1000;
      if (mk.id === hoverScreenMarkerId) return 900;
      if (mk.type === 'gate') return 500;
      if (mk.type === 'city') return 300 + (Number(mk.level) || 0);
      if (mk.type === 'keypoint') return 200;
      return 100;
    };
    const orderedMarkers = [...markers].sort((a, b) => priorityScore(a) - priorityScore(b));
    const hitBoxes = [];

    orderedMarkers.forEach((mk) => {
      const p = worldToScreen(mk.x, mk.y, camera, cssW, cssH);
      if (p.sx < -40 || p.sx > cssW + 40 || p.sy < -40 || p.sy > cssH + 40) return;

      const meta = MAP_MARKER_TYPES.find((t) => t.id === mk.type) ?? MAP_MARKER_TYPES[0];
      const isSelected = mk.id === selectedMarkerId;
      const isHovered = mk.id === hoverScreenMarkerId;
      const r =
        mk.type === 'pass'
          ? camera.pxPerTile >= 6
            ? 8.5
            : 6
          : isSelected || isHovered
          ? 12
          : camera.pxPerTile >= 4
          ? 10.5
          : 8.5;

      if (mk.owned || isSelected || isHovered) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r + 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = mk.owned ? '#34d399' : '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.setLineDash(mk.owned ? [] : [3, 2]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (mk.type === 'city') {
        ctx.beginPath();
        ctx.moveTo(p.sx, p.sy - r);
        ctx.lineTo(p.sx + r, p.sy);
        ctx.lineTo(p.sx, p.sy + r);
        ctx.lineTo(p.sx - r, p.sy);
        ctx.closePath();
        ctx.fillStyle = '#1c1814';
        ctx.fill();
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (mk.type === 'gate') {
        drawRoundedRect(ctx, p.sx - r * 0.85, p.sy - r * 0.85, r * 1.7, r * 1.7, 3);
        ctx.fillStyle = '#1f1635';
        ctx.fill();
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r * 0.88, 0, Math.PI * 2);
        ctx.fillStyle = '#0f1f2b';
        ctx.fill();
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      ctx.fillStyle = meta.color;
      ctx.font = `800 ${r >= 10 ? 10 : 8.5}px Pretendard, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(mk.level ? String(mk.level) : meta.short, p.sx, p.sy + 0.5);

      hitBoxes.push({ id: mk.id, x: mk.x, y: mk.y, sx: p.sx, sy: p.sy, r: Math.max(12, r + 4) });
    });

    // Second pass (highest priority first) for collision-free crisp label pills
    const placedLabels = [];
    const labelOrder = [...orderedMarkers].reverse();
    labelOrder.forEach((mk) => {
      const p = worldToScreen(mk.x, mk.y, camera, cssW, cssH);
      if (p.sx < -40 || p.sx > cssW + 40 || p.sy < -40 || p.sy > cssH + 40) return;

      const isSelected = mk.id === selectedMarkerId;
      const isHovered = mk.id === hoverScreenMarkerId;
      const showLabel =
        isSelected ||
        isHovered ||
        mk.type !== 'pass' ||
        camera.pxPerTile >= 9;
      if (!showLabel) return;

      const labelText =
        camera.pxPerTile >= 9 || isSelected || isHovered
          ? `${mk.name} (${mk.x},${mk.y})`
          : mk.name;

      ctx.font = `${isSelected ? '800' : '700'} 11.5px Pretendard, sans-serif`;
      const textW = ctx.measureText(labelText).width;
      const pillW = textW + 12;
      const pillH = 18;
      const r = mk.type === 'pass' ? 8 : 11;
      const box = { x: p.sx - pillW / 2, y: p.sy + r + 4, w: pillW, h: pillH };

      if (!isSelected && !isHovered && placedLabels.some((b) => boxesOverlap(b, box))) {
        return;
      }
      placedLabels.push(box);

      drawRoundedRect(ctx, box.x, box.y, box.w, box.h, 5);
      ctx.fillStyle = isSelected ? 'rgba(180, 83, 9, 0.92)' : 'rgba(11, 15, 22, 0.86)';
      ctx.fill();
      ctx.strokeStyle = isSelected
        ? '#fde68a'
        : isHovered
        ? 'rgba(255, 255, 255, 0.5)'
        : 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, p.sx, box.y + pillH / 2 + 0.5);
    });

    screenMarkersRef.current = hitBoxes;
    ctx.restore();

    // Crisp outer world diamond border
    ctx.beginPath();
    ctx.moveTo(corners[0].sx, corners[0].sy);
    ctx.lineTo(corners[1].sx, corners[1].sy);
    ctx.lineTo(corners[2].sx, corners[2].sy);
    ctx.lineTo(corners[3].sx, corners[3].sy);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(229, 169, 60, 0.65)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.restore();
  }, [
    camera,
    markers,
    selectedMarkerId,
    hoverScreenMarkerId,
    hoverWorldPt,
    route,
    showGrid,
    showTerrainRef,
    showVectorOverlay,
    showBuiltinVectors,
    rasterLoaded,
    warpedOverlays,
    customVectors,
    traceDraft,
  ]);

  useEffect(() => {
    drawFrame();
  }, [drawFrame]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => drawFrame());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [drawFrame]);

  const findMarkerNear = (sx, sy) => {
    const boxes = screenMarkersRef.current;
    for (let i = boxes.length - 1; i >= 0; i -= 1) {
      const m = boxes[i];
      if (Math.hypot(sx - m.sx, sy - m.sy) <= m.r) return m;
    }
    return null;
  };

  const handlePointerDown = (e) => {
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origCx: camera.cx,
      origCy: camera.cy,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (dragRef.current.active) {
      const dxScreen = e.clientX - dragRef.current.startX;
      const dyScreen = e.clientY - dragRef.current.startY;
      if (Math.hypot(dxScreen, dyScreen) > 4) {
        dragRef.current.moved = true;
      }
      if (dragRef.current.moved) {
        const step = camera.pxPerTile / SQRT2;
        const a = -dxScreen / step;
        const b = -dyScreen / step;
        onCameraChange(
          clampCam({
            cx: dragRef.current.origCx + (a + b) / 2,
            cy: dragRef.current.origCy + (a - b) / 2,
            pxPerTile: camera.pxPerTile,
          })
        );
        return;
      }
    }

    const hit = findMarkerNear(sx, sy);
    setHoverScreenMarkerId(hit ? hit.id : null);

    const wf = screenToWorldFloat(sx, sy, camera, rect.width, rect.height);
    const wx = Math.round(wf.x);
    const wy = Math.round(wf.y);
    const inBounds = wx >= 1 && wx <= 1500 && wy >= 1 && wy <= 1500;
    const nextHover = inBounds
      ? {
          x: wx,
          y: wy,
          inBounds: true,
          region: findNearestW2Region(wx, wy),
          terrain: describeW2TerrainAt(wx, wy, markers),
        }
      : { x: wx, y: wy, inBounds: false, region: null, terrain: null };
    setHoverWorldPt(nextHover);
    onHoverWorld?.(nextHover);
  };

  const handlePointerUp = (e) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    dragRef.current.moved = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (wasMoved) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (toolMode !== 'trace') {
      const hit = findMarkerNear(sx, sy);
      if (hit) {
        onSelectMarker?.(hit);
        return;
      }
    }

    const wf = screenToWorldFloat(sx, sy, camera, rect.width, rect.height);
    const wx = Math.max(1, Math.min(1500, Math.round(wf.x)));
    const wy = Math.max(1, Math.min(1500, Math.round(wf.y)));
    onCanvasClickWorld?.({ x: wx, y: wy });
  };

  return (
    <div
      ref={wrapRef}
      className="map-canvas-wrap"
      style={{
        cursor: dragRef.current.active
          ? 'grabbing'
          : toolMode === 'waypoint' || toolMode === 'trace'
          ? 'crosshair'
          : 'grab',
      }}
    >
      <canvas
        ref={canvasRef}
        className="map-canvas"
        aria-label="W2 남군의 봉화 고해상도 전략 지도"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setHoverScreenMarkerId(null);
          setHoverWorldPt(null);
          onHoverWorld?.(null);
        }}
      />
    </div>
  );
}
