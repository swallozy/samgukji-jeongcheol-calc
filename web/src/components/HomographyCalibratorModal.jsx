import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyHomography,
  computeWarpedUVBounds,
  parseCaptureFilenameCoords,
  planRegionCaptureGrid,
  solveAffineTransform,
  solveHomography,
} from '@jeongcheol/core';
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Crosshair,
  Images,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { stitchBatchCameraShots } from '../utils/batchStitch.js';
import { bakeScreenshotToUVCanvas, loadImageFromSrc } from '../utils/warpBake.js';

const PIN_COLORS = ['#38bdf8', '#f5c66b', '#34d399', '#a78bfa'];

function makeDefaultAnchors() {
  return [
    { sx: null, sy: null, wx: '', wy: '', markerId: '' },
    { sx: null, sy: null, wx: '', wy: '', markerId: '' },
    { sx: null, sy: null, wx: '', wy: '', markerId: '' },
    { sx: null, sy: null, wx: '', wy: '', markerId: '' },
  ];
}

export function HomographyCalibratorModal({
  open,
  markers = [],
  onClose,
  onApplyOverlay,
}) {
  const [tab, setTab] = useState('single');
  const [imageName, setImageName] = useState('무릉 보정 스샷');
  const [imgEl, setImgEl] = useState(null);
  const [fitMode, setFitMode] = useState('affine');
  const [anchors, setAnchors] = useState(makeDefaultAnchors);
  const [activeIdx, setActiveIdx] = useState(0);
  const [hoverPx, setHoverPx] = useState(null);
  const [draggingPin, setDraggingPin] = useState(null);
  const [baking, setBaking] = useState(false);
  const [bakeError, setBakeError] = useState('');

  // 일괄 자동 1:1 합성 상태
  const [batchItems, setBatchItems] = useState([]);
  const [batchProgress, setBatchProgress] = useState(null);
  const [batchError, setBatchError] = useState('');
  const [gridCopied, setGridCopied] = useState(false);

  const previewCanvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const batchInputRef = useRef(null);

  const wulingGuide = useMemo(() => planRegionCaptureGrid('wuling'), []);

  const loadBatchFiles = useCallback(async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f.type?.startsWith('image/'));
    if (files.length === 0) return;
    setBatchError('');
    const loaded = [];
    for (const file of files) {
      const dataUrl = await new Promise((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ''));
        r.onerror = () => resolve('');
        r.readAsDataURL(file);
      });
      if (!dataUrl) continue;
      try {
        const image = await loadImageFromSrc(dataUrl);
        const parsed = parseCaptureFilenameCoords(file.name);
        const isMoveShot = file.name.includes('이동');
        loaded.push({
          id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          image,
          x: parsed ? String(parsed.x) : '',
          y: parsed ? String(parsed.y) : '',
          enabled: Boolean(parsed) && !isMoveShot,
          isMoveShot,
        });
      } catch {
        // skip invalid image
      }
    }
    setBatchItems((prev) => [...prev, ...loaded]);
  }, []);

  const handleBatchStitch = async () => {
    const valid = batchItems
      .filter((it) => it.enabled && it.x !== '' && it.y !== '')
      .map((it) => ({
        name: it.name,
        image: it.image,
        x: Math.max(1, Math.min(1500, Number(it.x))),
        y: Math.max(1, Math.min(1500, Number(it.y))),
      }))
      .filter((it) => Number.isFinite(it.x) && Number.isFinite(it.y));

    if (valid.length === 0) {
      setBatchError('합성할 유효 좌표 스샷을 최소 1장 이상 체크해 주세요.');
      return;
    }
    setBaking(true);
    setBatchError('');
    try {
      const record = await stitchBatchCameraShots(valid, {
        onProgress: (p) => setBatchProgress(p),
      });
      await onApplyOverlay(record);
      onClose();
    } catch (err) {
      setBatchError(err?.message || '일괄 합성 중 오류가 발생했습니다.');
    } finally {
      setBaking(false);
      setBatchProgress(null);
    }
  };

  const handleCopyWulingGuide = async () => {
    const text = wulingGuide.map((g, i) => `${i + 1}. (${g.x}, ${g.y}) -> ${g.filename}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setGridCopied(true);
      setTimeout(() => setGridCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const loadImageFile = useCallback(async (file) => {
    if (!file || !file.type.startsWith('image/')) return;
    setBakeError('');
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const img = await loadImageFromSrc(String(reader.result));
        setImgEl(img);
        const cleanName = file.name ? file.name.replace(/\.[^.]+$/, '') : '붙여넣기 스샷';
        setImageName(cleanName.slice(0, 32) || '인게임 스샷');
        setAnchors(makeDefaultAnchors());
        setActiveIdx(0);
      } catch (err) {
        setBakeError(err?.message || '이미지를 불러올 수 없습니다.');
      }
    };
    reader.readAsDataURL(file);
  }, []);

  // Modal open state Ctrl+V screenshot paste handler
  useEffect(() => {
    if (!open) return undefined;
    const onPaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            loadImageFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, loadImageFile]);

  const markerOptions = useMemo(() => {
    const specialCorner = {
      id: '__corner_1_1__',
      name: '맵 외곽 모서리',
      regionName: '무릉',
      x: 1,
      y: 1,
      label: '[외곽] 모서리 (1, 1)',
    };
    const sorted = [...markers]
      .sort((a, b) => {
        if (a.regionName === '무릉' && b.regionName !== '무릉') return -1;
        if (a.regionName !== '무릉' && b.regionName === '무릉') return 1;
        return a.name.localeCompare(b.name, 'ko');
      })
      .map((m) => ({
        ...m,
        label: `[${m.regionName || '기타'}] ${m.name} (${m.x}, ${m.y})`,
      }));
    return [specialCorner, ...sorted];
  }, [markers]);

  const calibration = useMemo(() => {
    if (!imgEl) return { readyCount: 0, solved: null, bounds: null, minNeeded: 3 };
    const completePairs = anchors.filter(
      (a) =>
        Number.isFinite(a.sx) &&
        Number.isFinite(a.sy) &&
        a.wx !== '' &&
        a.wy !== '' &&
        Number.isFinite(Number(a.wx)) &&
        Number.isFinite(Number(a.wy)),
    );
    const minNeeded = fitMode === 'affine' ? 3 : 4;
    if (completePairs.length < minNeeded) {
      return { readyCount: completePairs.length, solved: null, bounds: null, minNeeded };
    }
    const srcPts = completePairs.map((a) => ({ x: a.sx, y: a.sy }));
    const dstPts = completePairs.map((a) => ({ x: Number(a.wx), y: Number(a.wy) }));
    const solved =
      fitMode === 'affine'
        ? solveAffineTransform(srcPts, dstPts)
        : solveHomography(srcPts, dstPts);
    if (!solved.ok) {
      return { readyCount: completePairs.length, solved, bounds: null, minNeeded };
    }
    const bounds = computeWarpedUVBounds(solved.H, imgEl.naturalWidth, imgEl.naturalHeight);
    return { readyCount: completePairs.length, solved, bounds, minNeeded };
  }, [imgEl, anchors, fitMode]);

  // Draw interactive source screenshot + live projected grid preview + pins + zoom loupe
  useEffect(() => {
    if (!open || !imgEl) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || 680));
    const cssH = Math.max(240, Math.round(rect.height || 440));
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#090e17';
    ctx.fillRect(0, 0, cssW, cssH);

    const imgW = imgEl.naturalWidth;
    const imgH = imgEl.naturalHeight;
    const scale = Math.min(cssW / imgW, cssH / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const offX = (cssW - drawW) * 0.5;
    const offY = (cssH - drawH) * 0.5;

    ctx.drawImage(imgEl, offX, offY, drawW, drawH);

    const imgToView = (ix, iy) => ({
      vx: offX + ix * scale,
      vy: offY + iy * scale,
    });

    // Live projected 2D coordinate grid & markers directly over source image when calibrated!
    if (calibration.solved?.ok && calibration.bounds?.ok) {
      const { HInv } = calibration.solved;
      const centerW = applyHomography(HInv, calibration.bounds.centerX, calibration.bounds.centerY);
      const wSign = centerW && centerW.w < 0 ? -1 : 1;

      const worldToView = (wx, wy) => {
        const sp = applyHomography(HInv, wx, wy);
        if (!sp || sp.w * wSign <= 1e-4) return null;
        if (sp.x < -imgW * 0.4 || sp.x > imgW * 1.4 || sp.y < -imgH * 0.4 || sp.y > imgH * 1.4) {
          return null;
        }
        return imgToView(sp.x, sp.y);
      };

      const minWX = Math.max(1, Math.floor((calibration.bounds.centerX - 180) / 25) * 25);
      const maxWX = Math.min(1500, Math.ceil((calibration.bounds.centerX + 180) / 25) * 25);
      const minWY = Math.max(1, Math.floor((calibration.bounds.centerY - 180) / 25) * 25);
      const maxWY = Math.min(1500, Math.ceil((calibration.bounds.centerY + 180) / 25) * 25);

      ctx.save();
      ctx.beginPath();
      ctx.rect(offX, offY, drawW, drawH);
      ctx.clip();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.34)';
      ctx.lineWidth = 1;
      for (let x = minWX; x <= maxWX; x += 25) {
        ctx.beginPath();
        let moved = false;
        for (let y = minWY; y <= maxWY; y += 25) {
          const p = worldToView(x, y);
          if (!p) {
            moved = false;
            continue;
          }
          if (!moved) {
            ctx.moveTo(p.vx, p.vy);
            moved = true;
          } else {
            ctx.lineTo(p.vx, p.vy);
          }
        }
        ctx.stroke();
      }
      for (let y = minWY; y <= maxWY; y += 25) {
        ctx.beginPath();
        let moved = false;
        for (let x = minWX; x <= maxWX; x += 25) {
          const p = worldToView(x, y);
          if (!p) {
            moved = false;
            continue;
          }
          if (!moved) {
            ctx.moveTo(p.vx, p.vy);
            moved = true;
          } else {
            ctx.lineTo(p.vx, p.vy);
          }
        }
        ctx.stroke();
      }

      // Project all known markers right onto screenshot to visually verify accuracy!
      markers.forEach((mk) => {
        const p = worldToView(mk.x, mk.y);
        if (!p) return;
        ctx.beginPath();
        ctx.arc(p.vx, p.vy, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();
        ctx.font = '700 10px Pretendard, sans-serif';
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(p.vx + 6, p.vy - 8, mk.name.length * 9 + 8, 15);
        ctx.fillStyle = '#e0f2fe';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(mk.name, p.vx + 10, p.vy - 0.5);
      });
      ctx.restore();
    }

    // Quad outline connecting placed pins
    const placed = anchors
      .map((a, idx) => (Number.isFinite(a.sx) && Number.isFinite(a.sy) ? { ...a, idx } : null))
      .filter(Boolean);
    if (placed.length >= 2) {
      ctx.beginPath();
      placed.forEach((a, i) => {
        const p = imgToView(a.sx, a.sy);
        if (i === 0) ctx.moveTo(p.vx, p.vy);
        else ctx.lineTo(p.vx, p.vy);
      });
      if (placed.length === 4) ctx.closePath();
      ctx.strokeStyle = 'rgba(245, 198, 107, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Pins #1..#4
    anchors.forEach((a, idx) => {
      if (!Number.isFinite(a.sx) || !Number.isFinite(a.sy)) return;
      const { vx, vy } = imgToView(a.sx, a.sy);
      const color = PIN_COLORS[idx];
      const isAct = idx === activeIdx;
      ctx.beginPath();
      ctx.arc(vx, vy, isAct ? 10 : 8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10, 14, 22, 0.86)';
      ctx.fill();
      ctx.lineWidth = isAct ? 2.6 : 2;
      ctx.strokeStyle = color;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(vx - 14, vy);
      ctx.lineTo(vx - 5, vy);
      ctx.moveTo(vx + 5, vy);
      ctx.lineTo(vx + 14, vy);
      ctx.moveTo(vx, vy - 14);
      ctx.lineTo(vx, vy - 5);
      ctx.moveTo(vx, vy + 5);
      ctx.lineTo(vx, vy + 14);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.font = '800 11px Pretendard, sans-serif';
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), vx, vy + 0.5);
    });

    // Precision 2.8x Magnifying Loupe while hovering or dragging
    const loupeFocus =
      draggingPin !== null && Number.isFinite(anchors[draggingPin]?.sx)
        ? { x: anchors[draggingPin].sx, y: anchors[draggingPin].sy }
        : hoverPx;
    if (loupeFocus) {
      const boxSize = 104;
      const pad = 10;
      const sampleRadius = 24;
      const lx = cssW - boxSize - pad;
      const ly = pad;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(lx, ly, boxSize, boxSize, 10);
      ctx.clip();
      ctx.fillStyle = '#090e17';
      ctx.fillRect(lx, ly, boxSize, boxSize);
      ctx.drawImage(
        imgEl,
        loupeFocus.x - sampleRadius,
        loupeFocus.y - sampleRadius,
        sampleRadius * 2,
        sampleRadius * 2,
        lx,
        ly,
        boxSize,
        boxSize,
      );
      ctx.strokeStyle = PIN_COLORS[draggingPin ?? activeIdx];
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(lx + boxSize * 0.5, ly);
      ctx.lineTo(lx + boxSize * 0.5, ly + boxSize);
      ctx.moveTo(lx, ly + boxSize * 0.5);
      ctx.lineTo(lx + boxSize, ly + boxSize * 0.5);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = 'rgba(245, 198, 107, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(lx, ly, boxSize, boxSize, 10);
      ctx.stroke();
    }
  }, [open, imgEl, anchors, activeIdx, hoverPx, draggingPin, calibration, markers]);

  const getEventImageCoords = (e) => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !imgEl) return null;
    const rect = canvas.getBoundingClientRect();
    const vx = e.clientX - rect.left;
    const vy = e.clientY - rect.top;
    const imgW = imgEl.naturalWidth;
    const imgH = imgEl.naturalHeight;
    const scale = Math.min(rect.width / imgW, rect.height / imgH);
    const offX = (rect.width - imgW * scale) * 0.5;
    const offY = (rect.height - imgH * scale) * 0.5;
    const ix = (vx - offX) / scale;
    const iy = (vy - offY) / scale;
    if (ix < 0 || ix > imgW || iy < 0 || iy > imgH) return null;
    return { ix: Math.round(ix * 10) / 10, iy: Math.round(iy * 10) / 10, scale, vx, vy, offX, offY };
  };

  const handleCanvasPointerDown = (e) => {
    const hit = getEventImageCoords(e);
    if (!hit) return;

    // Check if user grabbed an existing pin within 14 view pixels
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      if (!Number.isFinite(a.sx) || !Number.isFinite(a.sy)) continue;
      const pvX = hit.offX + a.sx * hit.scale;
      const pvY = hit.offY + a.sy * hit.scale;
      if (Math.hypot(pvX - hit.vx, pvY - hit.vy) <= 14) {
        setDraggingPin(i);
        setActiveIdx(i);
        e.currentTarget.setPointerCapture?.(e.pointerId);
        return;
      }
    }

    // Place at activeIdx, then advance to next unset pin automatically
    const targetIdx = activeIdx;
    setAnchors((prev) =>
      prev.map((a, idx) => (idx === targetIdx ? { ...a, sx: hit.ix, sy: hit.iy } : a)),
    );
    const nextUnset = anchors.findIndex(
      (a, idx) => idx !== targetIdx && (!Number.isFinite(a.sx) || !Number.isFinite(a.sy)),
    );
    if (nextUnset !== -1) setActiveIdx(nextUnset);
  };

  const handleCanvasPointerMove = (e) => {
    const hit = getEventImageCoords(e);
    setHoverPx(hit ? { x: hit.ix, y: hit.iy } : null);
    if (draggingPin !== null && hit) {
      setAnchors((prev) =>
        prev.map((a, idx) => (idx === draggingPin ? { ...a, sx: hit.ix, sy: hit.iy } : a)),
      );
    }
  };

  const handleCanvasPointerUp = () => {
    setDraggingPin(null);
  };

  const handleSelectMarker = (idx, markerId) => {
    const found = markerOptions.find((m) => m.id === markerId);
    setAnchors((prev) =>
      prev.map((a, i) =>
        i === idx
          ? {
              ...a,
              markerId,
              wx: found ? String(found.x) : a.wx,
              wy: found ? String(found.y) : a.wy,
            }
          : a,
      ),
    );
  };

  const handleBakeAndApply = async () => {
    if (!imgEl || !calibration.solved?.ok || !calibration.bounds?.ok) return;
    setBaking(true);
    setBakeError('');
    try {
      const baked = bakeScreenshotToUVCanvas(imgEl, calibration.solved.HInv, calibration.bounds, 1536);
      const bakedImg = await loadImageFromSrc(baked.dataUrl);
      const record = {
        id: `overlay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: imageName.trim() || '보정 스샷',
        dataUrl: baked.dataUrl,
        image: bakedImg,
        minU: calibration.bounds.minU,
        maxU: calibration.bounds.maxU,
        minV: calibration.bounds.minV,
        maxV: calibration.bounds.maxV,
        centerX: calibration.bounds.centerX,
        centerY: calibration.bounds.centerY,
        spanU: calibration.bounds.spanU,
        spanV: calibration.bounds.spanV,
        visible: true,
        opacity: 0.78,
        anchors: anchors.map((a) => ({
          sx: a.sx,
          sy: a.sy,
          wx: Number(a.wx),
          wy: Number(a.wy),
        })),
        createdAt: Date.now(),
      };
      await onApplyOverlay(record);
      onClose();
    } catch (err) {
      setBakeError(err?.message || '스샷 변환 중 오류가 발생했습니다.');
    } finally {
      setBaking(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="modal-backdrop calibrator-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="스샷 4점 원근 보정기"
      onClick={onClose}
    >
      <div className="calibrator-modal" onClick={(e) => e.stopPropagation()}>
        <div className="calibrator-header">
          <div>
            <h3>스샷 1:1 평면 보정 · 일괄 합성기</h3>
            <p className="muted tiny">
              {tab === 'batch'
                ? '고정 창(~1090×548 · 휠 1칸 확대)에서 X_Y.png 여러 장을 올리면 UI를 잘라내고 자동으로 1:1 무이음새 합성합니다.'
                : '스샷에서 성지·부두·외곽 모서리 3~4곳을 클릭하고 좌표를 연결하면, 기울기를 수학적으로 펴서 1:1 격자 바닥에 깔아줍니다.'}
            </p>
            <div className="batch-tab-row">
              <button
                type="button"
                className={tab === 'single' ? 'primary-btn compact' : 'ghost-btn compact'}
                onClick={() => setTab('single')}
              >
                <Crosshair size={13} /> 단일 스샷 보정 (3~4점)
              </button>
              <button
                type="button"
                className={tab === 'batch' ? 'primary-btn compact' : 'ghost-btn compact'}
                onClick={() => setTab('batch')}
              >
                <Images size={13} /> 일괄 자동 1:1 합성 (X_Y.png 여러 장)
              </button>
            </div>
          </div>
          <button type="button" className="ghost-btn compact" onClick={onClose} aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        {tab === 'batch' ? (
          <div className="calibrator-body">
            <div
              className="calibrator-canvas-pane"
              style={{ padding: 14, gap: 10 }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer?.files?.length) loadBatchFiles(e.dataTransfer.files);
              }}
            >
              <div className="row wrap gap-xs" style={{ justifyContent: 'space-between' }}>
                <div className="row gap-xs wrap">
                  <button
                    type="button"
                    className="primary-btn compact"
                    onClick={() => batchInputRef.current?.click()}
                  >
                    <Upload size={14} /> 스샷 여러 장 선택 (X_Y.png)
                  </button>
                  {batchItems.length > 0 && (
                    <button
                      type="button"
                      className="ghost-btn compact"
                      onClick={() => setBatchItems([])}
                    >
                      목록 비우기
                    </button>
                  )}
                </div>
                <span className="tiny muted">
                  총 {batchItems.length}장 · 선택됨{' '}
                  <strong>
                    {batchItems.filter((i) => i.enabled && i.x !== '' && i.y !== '').length}장
                  </strong>
                </span>
              </div>

              {batchItems.length === 0 ? (
                <div className="calibrator-dropzone" style={{ minHeight: 280 }}>
                  <Images size={30} className="accent" />
                  <div className="drop-title">`X_Y.png` 스샷 파일들을 한꺼번에 끌어다 놓으세요</div>
                  <p className="muted tiny">
                    예: <code>46_49.png</code>, <code>61_49.png</code>, <code>46_64.png</code>,{' '}
                    <code>61_64.png</code> · 파일명에서 좌표를 자동 추출하며 <code>_이동</code> 스샷은
                    자동 제외됩니다.
                  </p>
                </div>
              ) : (
                <div className="batch-shot-list">
                  {batchItems.map((it) => (
                    <div key={it.id} className="batch-shot-row">
                      <input
                        type="checkbox"
                        checked={it.enabled}
                        onChange={(e) =>
                          setBatchItems((prev) =>
                            prev.map((row) =>
                              row.id === it.id ? { ...row, enabled: e.target.checked } : row,
                            ),
                          )
                        }
                      />
                      <span className="tiny batch-filename" title={it.name}>
                        {it.name}
                      </span>
                      {it.isMoveShot && <span className="pill neutral tiny">이동스샷</span>}
                      <span className="tiny muted">X</span>
                      <input
                        type="number"
                        className="batch-coord-input"
                        min={1}
                        max={1500}
                        value={it.x}
                        onChange={(e) =>
                          setBatchItems((prev) =>
                            prev.map((row) =>
                              row.id === it.id ? { ...row, x: e.target.value } : row,
                            ),
                          )
                        }
                      />
                      <span className="tiny muted">Y</span>
                      <input
                        type="number"
                        className="batch-coord-input"
                        min={1}
                        max={1500}
                        value={it.y}
                        onChange={(e) =>
                          setBatchItems((prev) =>
                            prev.map((row) =>
                              row.id === it.id ? { ...row, y: e.target.value } : row,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="ghost-btn compact"
                        onClick={() =>
                          setBatchItems((prev) => prev.filter((row) => row.id !== it.id))
                        }
                        aria-label="제거"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <input
                ref={batchInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files?.length) loadBatchFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="calibrator-sidebar">
              <div className="batch-guide-box">
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <strong className="tiny">무릉 전체 최소 촬영 좌표표 ({wulingGuide.length}장)</strong>
                  <button
                    type="button"
                    className="ghost-btn compact"
                    onClick={handleCopyWulingGuide}
                  >
                    {gridCopied ? <Check size={12} /> : <Copy size={12} />}
                    {gridCopied ? '복사됨' : '좌표표 복사'}
                  </button>
                </div>
                <p className="tiny muted" style={{ margin: '0 0 6px' }}>
                  창 크기(~1090×548) 유지 · 돋보기 <code>이동</code> → 중앙에서 <strong>휠 1칸</strong>{' '}
                  확대 후 아래 좌표 이름(<code>X_Y.png</code>)으로 저장하세요.
                </p>
                <div className="batch-guide-grid tiny num">
                  {wulingGuide.map((g, idx) => (
                    <span key={`${g.x}-${g.y}`} className="batch-guide-chip">
                      {idx + 1}. ({g.x},{g.y})
                    </span>
                  ))}
                </div>
              </div>

              <div className="calibrator-status-box">
                {batchProgress ? (
                  <span className="tiny status-ok">
                    자동 스냅·페더링 합성 중... ({batchProgress.current}/{batchProgress.total}){' '}
                    {batchProgress.name}
                  </span>
                ) : batchError ? (
                  <span className="tiny status-bad">{batchError}</span>
                ) : (
                  <span className="tiny muted">
                    UI(상단바·채팅·초상화) 자동 제거 + 픽셀 스냅 정렬 + 경계 페더링까지 한 번에 처리됩니다.
                  </span>
                )}
              </div>

              <button
                type="button"
                className="primary-btn full-width"
                disabled={
                  baking ||
                  batchItems.filter((i) => i.enabled && i.x !== '' && i.y !== '').length === 0
                }
                onClick={handleBatchStitch}
              >
                {baking
                  ? '1:1 지도 자동 합성 중...'
                  : `선택한 ${batchItems.filter((i) => i.enabled && i.x !== '' && i.y !== '').length}장 자동 1:1 합성 후 지도에 얹기`}
              </button>
            </div>
          </div>
        ) : (
        <div className="calibrator-body">
          <div
            className="calibrator-canvas-pane"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer?.files?.[0];
              if (f) loadImageFile(f);
            }}
          >
            {!imgEl ? (
              <div className="calibrator-dropzone">
                <Upload size={28} className="accent" />
                <div className="drop-title">인게임 전략 지도 스샷을 올려주세요</div>
                <p className="muted tiny">
                  이미지 파일 선택 · 드래그 앤 드롭 · 또는 화면 캡처 후 <strong>Ctrl+V</strong> 바로 붙여넣기
                </p>
                <div className="row wrap gap-xs">
                  <button
                    type="button"
                    className="primary-btn compact"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={14} /> 스샷 파일 선택
                  </button>
                  <span className="pill neutral tiny">
                    <ClipboardPaste size={13} /> Ctrl+V 붙여넣기 지원
                  </span>
                </div>
              </div>
            ) : (
              <div className="calibrator-preview-wrap">
                <canvas
                  ref={previewCanvasRef}
                  className="calibrator-canvas"
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerLeave={() => {
                    setHoverPx(null);
                    setDraggingPin(null);
                  }}
                />
                <div className="calibrator-canvas-bar">
                  <span className="tiny muted">
                    클릭: 기준점 #{activeIdx + 1} 배치 · 핀 드래그: 미세 조정 · 우상단 2.8배 확대경
                  </span>
                  <div className="row gap-xs">
                    <button
                      type="button"
                      className="ghost-btn compact"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      사진 바꾸기
                    </button>
                    <button
                      type="button"
                      className="ghost-btn compact"
                      onClick={() => {
                        setAnchors(makeDefaultAnchors());
                        setActiveIdx(0);
                      }}
                    >
                      <RotateCcw size={13} /> 핀 초기화
                    </button>
                  </div>
                </div>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) loadImageFile(f);
                e.target.value = '';
              }}
            />
          </div>

          <div className="calibrator-sidebar">
            <div className="field-inline">
              <label className="tiny muted">변환 방식</label>
              <div className="row gap-xs wrap">
                <button
                  type="button"
                  className={fitMode === 'affine' ? 'primary-btn compact' : 'ghost-btn compact'}
                  onClick={() => setFitMode('affine')}
                >
                  평행 정합 (3~4점 · 구겨짐 없음)
                </button>
                <button
                  type="button"
                  className={fitMode === 'projective' ? 'primary-btn compact' : 'ghost-btn compact'}
                  onClick={() => setFitMode('projective')}
                >
                  원근 정합 (4점 투시)
                </button>
              </div>
            </div>

            <div className="field-inline">
              <label className="tiny muted" htmlFor="calibrator-layer-name">
                레이어 이름
              </label>
              <input
                id="calibrator-layer-name"
                type="text"
                value={imageName}
                onChange={(e) => setImageName(e.target.value)}
                placeholder="예: 무양-천릉성 구역"
              />
            </div>

            <div className="calibrator-anchor-list">
              {anchors.map((a, idx) => {
                const color = PIN_COLORS[idx];
                const isAct = idx === activeIdx;
                const hasPx = Number.isFinite(a.sx) && Number.isFinite(a.sy);
                return (
                  <div
                    key={idx}
                    className={`calibrator-anchor-row ${isAct ? 'is-active' : ''}`}
                    onClick={() => setActiveIdx(idx)}
                  >
                    <div className="calibrator-anchor-head">
                      <span className="anchor-badge" style={{ borderColor: color, color }}>
                        <Crosshair size={12} /> 기준점 #{idx + 1}
                      </span>
                      <span className="tiny muted tabular">
                        {hasPx ? `픽셀 (${Math.round(a.sx)}, ${Math.round(a.sy)})` : '왼쪽 스샷 클릭 대기'}
                      </span>
                    </div>

                    <select
                      aria-label={`기준점 ${idx + 1} 거점 선택`}
                      value={a.markerId}
                      onChange={(e) => handleSelectMarker(idx, e.target.value)}
                    >
                      <option value="">-- 거점 목록에서 빠른 선택 (또는 아래 X,Y 입력) --</option>
                      {markerOptions.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>

                    <div className="calibrator-xy-row">
                      <label className="tiny muted">X</label>
                      <input
                        type="number"
                        min={1}
                        max={1500}
                        placeholder="예: 46"
                        value={a.wx}
                        onChange={(e) =>
                          setAnchors((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, markerId: '', wx: e.target.value } : row,
                            ),
                          )
                        }
                      />
                      <label className="tiny muted">Y</label>
                      <input
                        type="number"
                        min={1}
                        max={1500}
                        placeholder="예: 49"
                        value={a.wy}
                        onChange={(e) =>
                          setAnchors((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, markerId: '', wy: e.target.value } : row,
                            ),
                          )
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="calibrator-status-box">
              {!imgEl ? (
                <span className="tiny muted">1단계: 왼쪽 영역에 게임 스크린샷을 먼저 올려주세요.</span>
              ) : calibration.readyCount < calibration.minNeeded ? (
                <span className="tiny muted">
                  진행: <strong>{calibration.readyCount}/{calibration.minNeeded}</strong>개 완료 ·{' '}
                  {calibration.minNeeded}개 이상 픽셀 클릭 + 좌표를 입력하면 미리보기 격자가 나타납니다.
                </span>
              ) : !calibration.solved?.ok ? (
                <span className="tiny status-bad">
                  {calibration.solved?.error || '기준점 정합 계산 실패'}
                </span>
              ) : !calibration.bounds?.ok ? (
                <span className="tiny status-bad">
                  {calibration.bounds?.error || '변환 영역 계산 실패'}
                </span>
              ) : fitMode === 'projective' && calibration.bounds?.severePinch ? (
                <span className="tiny" style={{ color: '#fbbf24' }}>
                  주의: 원근 비율 쏠림이 커서 사진 모서리가 구겨질 수 있습니다. 위의{' '}
                  <strong>평행 정합(구겨짐 없음)</strong> 모드로 바꾸거나 4점을 사각형 넓게 찍어보세요.
                </span>
              ) : (
                <span className="tiny status-ok row gap-xs">
                  <CheckCircle2 size={14} />
                  <span>
                    {fitMode === 'affine'
                      ? `평행 정합 완료 (최대 오차 ${calibration.solved.maxError.toFixed(1)}칸 · 구겨짐 없음)`
                      : '원근 정합 완료! 왼쪽 스샷 위의 하늘색 격자·마커가 건물과 맞는지 확인 후 적용하세요.'}
                  </span>
                </span>
              )}
              {bakeError && <div className="tiny status-bad">{bakeError}</div>}
            </div>

            <button
              type="button"
              className="primary-btn full-width"
              disabled={
                baking || !imgEl || !calibration.solved?.ok || !calibration.bounds?.ok
              }
              onClick={handleBakeAndApply}
            >
              {baking ? '1:1 텍스처 굽는 중...' : '1:1 격자에 펴서 배경으로 얹기'}
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
