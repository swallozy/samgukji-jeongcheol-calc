import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Route,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import {
  calculateRoadRoute,
  clampMapCoord,
  DEFAULT_ROAD_TIMING,
  findNearestW2Region,
  formatDateTimeKST,
  formatRoadDuration,
  imagePixelToWorld,
  ROAD_PACING_MODES,
  SEASON_META,
  W2_MAP_META,
  W2_REGIONS,
  worldToImagePixel,
} from '@jeongcheol/core';

const TOOL_MODES = [
  { id: 'end', label: '목표 찍기', color: '#f5c66b' },
  { id: 'start', label: '출발 찍기', color: '#34d399' },
  { id: 'waypoint', label: '우회 경유점 추가', color: '#38bdf8' },
];

const CORNER_BADGES = [
  { label: '북 (1, 1500)', x: 1, y: 1500, anchor: 'middle', dx: 0, dy: -4 },
  { label: '남 (1500, 1)', x: 1500, y: 1, anchor: 'middle', dx: 0, dy: 12 },
  { label: '서 (1, 1)', x: 1, y: 1, anchor: 'start', dx: -20, dy: -14 },
  { label: '동 (1500, 1500)', x: 1500, y: 1500, anchor: 'end', dx: 20, dy: -14 },
];

export function SeasonMapPlanner({
  allianceName,
  baseTimeMs,
  roadPlan,
  onRoadPlanChange,
  singleResult,
}) {
  const viewportRef = useRef(null);
  const svgRef = useRef(null);
  const dragRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origPanX: 0,
    origPanY: 0,
  });

  const [toolMode, setToolMode] = useState('end');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showGrid, setShowGrid] = useState(true);
  const [showRegions, setShowRegions] = useState(true);
  const [hoverInfo, setHoverInfo] = useState(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const patchPlan = (next) => onRoadPlanChange({ ...roadPlan, ...next });

  const clampPan = (nextX, nextY, targetZoom) => {
    const vp = viewportRef.current;
    if (!vp || targetZoom <= 1) return { x: 0, y: 0 };
    const maxOffsetX = (vp.clientWidth * (targetZoom - 1)) / 2 + 40;
    const maxOffsetY = (vp.clientHeight * (targetZoom - 1)) / 2 + 40;
    return {
      x: Math.max(-maxOffsetX, Math.min(maxOffsetX, nextX)),
      y: Math.max(-maxOffsetY, Math.min(maxOffsetY, nextY)),
    };
  };

  const applyZoom = (nextZoom) => {
    const clamped = Math.max(1, Math.min(4, Number(nextZoom.toFixed(2))));
    setZoom(clamped);
    setPan((prev) => clampPan(prev.x, prev.y, clamped));
  };

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.25 : -0.25;
      setZoom((prevZoom) => {
        const nextZoom = Math.max(1, Math.min(4, Number((prevZoom + delta).toFixed(2))));
        setPan((prevPan) => clampPan(prevPan.x, prevPan.y, nextZoom));
        return nextZoom;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const route = useMemo(
    () =>
      calculateRoadRoute({
        start: roadPlan.start,
        waypoints: roadPlan.waypoints,
        end: roadPlan.end,
        completedTiles: roadPlan.completedTiles,
        moveSecondsPerTile: roadPlan.moveSecondsPerTile,
        occupySecondsPerTile: roadPlan.occupySecondsPerTile,
        pacingMode: roadPlan.pacingMode,
        customSecondsPerTile: roadPlan.customSecondsPerTile,
        lanes: roadPlan.lanes,
        baseTime: baseTimeMs,
        targetReadyTime: singleResult?.targetTimeMs ?? null,
      }),
    [roadPlan, baseTimeMs, singleResult?.targetTimeMs]
  );

  const clientToWorld = (clientX, clientY) => {
    const svg = svgRef.current;
    if (!svg || typeof svg.getScreenCTM !== 'function') return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const local = pt.matrixTransform(ctm.inverse());
    const world = imagePixelToWorld(local.x, local.y);
    return {
      ...world,
      px: local.x,
      py: local.y,
      region: findNearestW2Region(world.x, world.y),
    };
  };

  const handlePointerDown = (e) => {
    if (e.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    };
  };

  const handlePointerMove = (e) => {
    const info = clientToWorld(e.clientX, e.clientY);
    if (info) setHoverInfo(info);

    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      dragRef.current.moved = true;
      if (zoom > 1) {
        setPan(clampPan(dragRef.current.origPanX + dx, dragRef.current.origPanY + dy, zoom));
      }
    }
  };

  const handlePointerUp = (e) => {
    if (!dragRef.current.active) return;
    const wasDrag = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasDrag) return;

    const picked = clientToWorld(e.clientX, e.clientY);
    if (!picked || !picked.inBounds) return;
    applyCoordinatePick({ x: picked.x, y: picked.y });
  };

  const applyCoordinatePick = (pt) => {
    if (toolMode === 'start') {
      patchPlan({ start: pt });
    } else if (toolMode === 'waypoint') {
      patchPlan({ waypoints: [...(roadPlan.waypoints || []), pt] });
    } else {
      patchPlan({ end: pt });
    }
  };

  const handleSwapEndpoints = () => {
    patchPlan({
      start: roadPlan.end,
      end: roadPlan.start,
      waypoints: [...(roadPlan.waypoints || [])].reverse(),
    });
  };

  const pixelPoints = useMemo(
    () => route.points.map((pt) => worldToImagePixel(pt.x, pt.y)),
    [route.points]
  );

  const polylineStr = pixelPoints.map((p) => `${p.px.toFixed(1)},${p.py.toFixed(1)}`).join(' ');

  const gridLines = useMemo(() => {
    const lines = [];
    for (const v of [300, 600, 900, 1200]) {
      const xStart = worldToImagePixel(v, 1);
      const xEnd = worldToImagePixel(v, 1500);
      lines.push({ id: `vx-${v}`, x1: xStart.px, y1: xStart.py, x2: xEnd.px, y2: xEnd.py });
      const yStart = worldToImagePixel(1, v);
      const yEnd = worldToImagePixel(1500, v);
      lines.push({ id: `vy-${v}`, x1: yStart.px, y1: yStart.py, x2: yEnd.px, y2: yEnd.py });
    }
    return lines;
  }, []);

  const roadSummaryText = useMemo(() => {
    const pathText = route.points.map((p) => `(${p.x},${p.y})`).join(' → ');
    const lines = [
      `[${SEASON_META.name}] ${allianceName || '동맹'} 길작 타일 브리핑`,
      `• 경로: ${route.startRegion.name} 부근 → ${route.endRegion.name} 부근`,
      `• 좌표: ${pathText}`,
      `• 남은 길작: ${route.remainingTiles.toLocaleString()}타일 (총 ${route.rawTotalTiles.toLocaleString()}칸 중 완료 ${route.completedTiles.toLocaleString()}칸${
        route.detourTiles > 0 ? ` · 우회 +${route.detourTiles}칸 포함` : ''
      })`,
      `• 예상 소요: ${formatRoadDuration(route.totalDurationMs)} (1칸 ${route.secondsPerTile}초 · ${route.lanes}개 방면)`,
      `• 도착 예정: ${formatDateTimeKST(route.estimatedFinishMs)}`,
    ];
    if (route.hasTargetComparison) {
      lines.push(
        route.canFinishBeforeTarget
          ? `• 공성 비교: 목표 시각(${formatDateTimeKST(route.targetReadyTimeMs)}) 전 도착 가능 (${formatRoadDuration(route.marginMs)} 여유)`
          : `• 공성 비교: 목표 시각보다 ${formatRoadDuration(Math.abs(route.marginMs))} 늦음 (선출발/인원 추가 필요)`
      );
    }
    return lines.join('\n');
  }, [route, allianceName]);

  const handleCopyRoadNotice = async () => {
    try {
      await navigator.clipboard.writeText(roadSummaryText);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = roadSummaryText;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 1800);
  };

  return (
    <div className="map-planner-grid">
      {/* 좌측: W2 남군의 봉화 인터랙티브 지도 */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <MapIcon size={18} color="#e5a93c" />
              W2 남군의 봉화 · 시즌 지도
              <span className="badge badge-gold num">1~1,500 마름모 격자</span>
            </h2>
            <p className="card-subtitle">
              지도 위를 클릭해 출발·목표·우회 경유 좌표를 찍으세요. 마우스를 올리면 추정 인게임 좌표가 표시됩니다.
            </p>
          </div>
        </div>

        {/* 지도 조작 툴바 */}
        <div className="map-toolbar">
          <div className="chip-row">
            {TOOL_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                className={`chip ${toolMode === mode.id ? 'active' : ''}`}
                onClick={() => setToolMode(mode.id)}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: mode.color,
                    marginRight: 6,
                  }}
                />
                {mode.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              className={`chip ${showGrid ? 'active' : ''}`}
              onClick={() => setShowGrid((prev) => !prev)}
            >
              300격자
            </button>
            <button
              type="button"
              className={`chip ${showRegions ? 'active' : ''}`}
              onClick={() => setShowRegions((prev) => !prev)}
            >
              권역 점
            </button>
            <div className="dtp-compact-bar">
              <button
                type="button"
                className="dtp-nudge"
                title="축소"
                disabled={zoom <= 1}
                onClick={() => applyZoom(zoom - 0.5)}
              >
                <Minus size={13} />
              </button>
              <span className="muted-note num" style={{ minWidth: 42, textAlign: 'center' }}>
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                className="dtp-nudge"
                title="확대"
                disabled={zoom >= 4}
                onClick={() => applyZoom(zoom + 0.5)}
              >
                <Plus size={13} />
              </button>
              {zoom > 1 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  title="보기 초기화"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                >
                  <RotateCcw size={13} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 인터랙티브 지도 캔버스 */}
        <div
          ref={viewportRef}
          className={`map-viewport ${zoom > 1 ? 'zoomed' : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            dragRef.current.active = false;
            setHoverInfo(null);
          }}
        >
          <div
            className="map-stage"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${W2_MAP_META.imageWidth} ${W2_MAP_META.imageHeight}`}
              className="map-svg"
              aria-label="W2 남군의 봉화 전략 지도"
            >
              <image
                href={W2_MAP_META.imagePath}
                x="0"
                y="0"
                width={W2_MAP_META.imageWidth}
                height={W2_MAP_META.imageHeight}
              />

              {/* 300타일 격자선 */}
              {showGrid && (
                <g opacity="0.34" pointerEvents="none">
                  {gridLines.map((line) => (
                    <line
                      key={line.id}
                      x1={line.x1}
                      y1={line.y1}
                      x2={line.x2}
                      y2={line.y2}
                      stroke="#fbd37d"
                      strokeWidth={0.8 / zoom}
                      strokeDasharray="3 3"
                    />
                  ))}
                  {CORNER_BADGES.map((corner) => {
                    const p = worldToImagePixel(corner.x, corner.y);
                    return (
                      <text
                        key={corner.label}
                        x={p.px + (corner.dx || 0)}
                        y={p.py + (corner.dy || 0)}
                        fill="#cbd5e1"
                        fontSize={9.5 / Math.sqrt(zoom)}
                        fontWeight="700"
                        textAnchor={corner.anchor}
                      >
                        {corner.label}
                      </text>
                    );
                  })}
                </g>
              )}

              {/* 권역 빠른 점 */}
              {showRegions &&
                W2_REGIONS.map((region) => {
                  const p = worldToImagePixel(region.x, region.y);
                  const rSize = 2.4 / Math.sqrt(zoom);
                  return (
                    <g key={region.id} className="map-region-node">
                      <circle
                        cx={p.px}
                        cy={p.py}
                        r={rSize}
                        fill="rgba(255,255,255,0.16)"
                        stroke="rgba(229,169,60,0.75)"
                        strokeWidth={0.9 / zoom}
                      />
                      <title>{`${region.name} (${region.x}, ${region.y}) · ${region.stage}`}</title>
                    </g>
                  );
                })}

              {/* 길작 경로 선 및 구간별 타일 수 배지 */}
              {pixelPoints.length >= 2 && (
                <g pointerEvents="none">
                  <polyline
                    points={polylineStr}
                    fill="none"
                    stroke="#090d14"
                    strokeWidth={4.2 / zoom}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.7"
                  />
                  <polyline
                    points={polylineStr}
                    fill="none"
                    stroke="#fbd37d"
                    strokeWidth={2.2 / zoom}
                    strokeDasharray={`${5 / zoom} ${3.5 / zoom}`}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {route.segments.map((seg, idx) => {
                    const a = pixelPoints[idx];
                    const b = pixelPoints[idx + 1];
                    const midX = (a.px + b.px) / 2;
                    const midY = (a.py + b.py) / 2;
                    const label = `${seg.tiles}칸`;
                    const invScale = 1 / Math.sqrt(zoom);
                    const pillW = Math.max(30, label.length * 6.5 + 10) * invScale;
                    const pillH = 15 * invScale;
                    return (
                      <g key={`seg-${seg.index}`}>
                        <rect
                          x={midX - pillW / 2}
                          y={midY - pillH / 2}
                          width={pillW}
                          height={pillH}
                          rx={pillH / 2}
                          fill="rgba(9, 13, 20, 0.88)"
                          stroke="#e5a93c"
                          strokeWidth={1 / zoom}
                        />
                        <text
                          x={midX}
                          y={midY + 0.5 * invScale}
                          fill="#fbd37d"
                          fontSize={9.5 * invScale}
                          fontWeight="800"
                          textAnchor="middle"
                          dominantBaseline="middle"
                        >
                          {label}
                        </text>
                      </g>
                    );
                  })}
                </g>
              )}

              {/* 경유점 마커 */}
              {pixelPoints.slice(1, -1).map((p, idx) => {
                const invScale = 1 / Math.sqrt(zoom);
                return (
                  <g key={`wp-${idx}`} pointerEvents="none">
                    <circle
                      cx={p.px}
                      cy={p.py}
                      r={6.5 * invScale}
                      fill="#0c192c"
                      stroke="#38bdf8"
                      strokeWidth={1.8 * invScale}
                    />
                    <text
                      x={p.px}
                      y={p.py + 0.5 * invScale}
                      fill="#7dd3fc"
                      fontSize={8.5 * invScale}
                      fontWeight="800"
                      textAnchor="middle"
                      dominantBaseline="middle"
                    >
                      {idx + 1}
                    </text>
                  </g>
                );
              })}

              {/* 출발 마커 (S) */}
              {pixelPoints[0] && (
                <g pointerEvents="none">
                  <circle
                    cx={pixelPoints[0].px}
                    cy={pixelPoints[0].py}
                    r={7.5 / Math.sqrt(zoom)}
                    fill="#064e3b"
                    stroke="#34d399"
                    strokeWidth={2 / Math.sqrt(zoom)}
                  />
                  <text
                    x={pixelPoints[0].px}
                    y={pixelPoints[0].py + 0.5 / Math.sqrt(zoom)}
                    fill="#ecfdf5"
                    fontSize={9 / Math.sqrt(zoom)}
                    fontWeight="800"
                    textAnchor="middle"
                    dominantBaseline="middle"
                  >
                    출
                  </text>
                </g>
              )}

              {/* 목표 마커 (G) */}
              {pixelPoints[pixelPoints.length - 1] && (
                <g pointerEvents="none">
                  <circle
                    cx={pixelPoints[pixelPoints.length - 1].px}
                    cy={pixelPoints[pixelPoints.length - 1].py}
                    r={8 / Math.sqrt(zoom)}
                    fill="#78350f"
                    stroke="#fbd37d"
                    strokeWidth={2.2 / Math.sqrt(zoom)}
                  />
                  <text
                    x={pixelPoints[pixelPoints.length - 1].px}
                    y={pixelPoints[pixelPoints.length - 1].py + 0.5 / Math.sqrt(zoom)}
                    fill="#fffbeb"
                    fontSize={9.5 / Math.sqrt(zoom)}
                    fontWeight="800"
                    textAnchor="middle"
                    dominantBaseline="middle"
                  >
                    목
                  </text>
                </g>
              )}
            </svg>
          </div>
        </div>

        {/* 지도 하단 실시간 좌표 HUD */}
        <div className="map-hud num">
          <Compass size={13} color="#e5a93c" />
          {hoverInfo && hoverInfo.inBounds ? (
            <span>
              커서: <strong>({hoverInfo.x}, {hoverInfo.y})</strong> · {hoverInfo.region.name} 부근
            </span>
          ) : (
            <span>
              마우스 휠·버튼으로 확대 후 클릭 | 출발 ({route.start.x},{route.start.y}) → 목표 ({route.end.x},{route.end.y})
            </span>
          )}
        </div>

        <div className="alert-line info" style={{ marginTop: '12px' }}>
          <span>
            ※ 길작 타일은 <strong>8방향(3×3 대각선 포함) 최단 거리</strong> 기준이며, 지도 위{' '}
            <strong>산·강·관문을 돌아가야 하는 구간</strong>은 <strong>[우회 경유점 추가]</strong>로 꺾이는 지점을 찍어 실제 경로에 맞춰 합산할 수 있습니다.
          </span>
        </div>
      </section>

      {/* 우측: 길작 남은 타일 & 완료 예상 시각 계산기 */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Route size={18} color="#e5a93c" />
              길작 타일 · 완료 시각 계산기
            </h2>
            <p className="card-subtitle">
              인게임 실측 기준(이동 {DEFAULT_ROAD_TIMING.moveSecondsPerTile}초 · 점령 3분)으로 남은 타일과 도착 시각을 산출합니다.
            </p>
          </div>
          <button type="button" className="btn btn-gold btn-sm" onClick={handleCopyRoadNotice}>
            {copiedNotice ? <Check size={14} /> : <Copy size={14} />}
            {copiedNotice ? '복사됨!' : '길작 브리핑 복사'}
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* 출발 / 목표 좌표 직접 입력 */}
          <div className="road-endpoint-box">
            <div className="road-endpoint-row">
              <div className="field" style={{ flex: 1 }}>
                <label>
                  <span style={{ color: '#6ee7b7' }}>출발 좌표 (동맹 영토 끝)</span>
                  <span className="muted-note">{route.startRegion.name} 부근</span>
                </label>
                <div className="input-row">
                  <input
                    type="number"
                    min="1"
                    max="1500"
                    aria-label="출발 X좌표"
                    className="input num"
                    value={roadPlan.start.x}
                    onChange={(e) =>
                      patchPlan({
                        start: { ...roadPlan.start, x: clampMapCoord(e.target.value, roadPlan.start.x) },
                      })
                    }
                  />
                  <span className="muted-note">,</span>
                  <input
                    type="number"
                    min="1"
                    max="1500"
                    aria-label="출발 Y좌표"
                    className="input num"
                    value={roadPlan.start.y}
                    onChange={(e) =>
                      patchPlan({
                        start: { ...roadPlan.start, y: clampMapCoord(e.target.value, roadPlan.start.y) },
                      })
                    }
                  />
                </div>
              </div>

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                title="출발/목표 맞바꾸기"
                style={{ alignSelf: 'flex-end', marginBottom: 2 }}
                onClick={handleSwapEndpoints}
              >
                <ArrowLeftRight size={14} />
              </button>

              <div className="field" style={{ flex: 1 }}>
                <label>
                  <span style={{ color: '#fbd37d' }}>목표 좌표 (성지 · 요충지)</span>
                  <span className="muted-note">{route.endRegion.name} 부근</span>
                </label>
                <div className="input-row">
                  <input
                    type="number"
                    min="1"
                    max="1500"
                    aria-label="목표 X좌표"
                    className="input num"
                    value={roadPlan.end.x}
                    onChange={(e) =>
                      patchPlan({
                        end: { ...roadPlan.end, x: clampMapCoord(e.target.value, roadPlan.end.x) },
                      })
                    }
                  />
                  <span className="muted-note">,</span>
                  <input
                    type="number"
                    min="1"
                    max="1500"
                    aria-label="목표 Y좌표"
                    className="input num"
                    value={roadPlan.end.y}
                    onChange={(e) =>
                      patchPlan({
                        end: { ...roadPlan.end, y: clampMapCoord(e.target.value, roadPlan.end.y) },
                      })
                    }
                  />
                </div>
              </div>
            </div>

            {/* 주요 권역 빠른 지정 */}
            <div className="field" style={{ marginTop: '10px' }}>
              <label>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <LocateFixed size={12} color="#e5a93c" /> 권역 기준점 빠르게 넣기 (현재 선택:{' '}
                  {TOOL_MODES.find((m) => m.id === toolMode)?.label})
                </span>
              </label>
              <div className="chip-row">
                {W2_REGIONS.map((reg) => (
                  <button
                    key={reg.id}
                    type="button"
                    className="chip"
                    onClick={() => applyCoordinatePick({ x: reg.x, y: reg.y })}
                  >
                    {reg.name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 우회 경유점 목록 */}
          <div className="field">
            <label>
              <span>산 · 강 우회 경유점 ({route.waypoints.length}개)</span>
              {route.waypoints.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '2px 8px', fontSize: '12px' }}
                  onClick={() => patchPlan({ waypoints: [] })}
                >
                  모두 지우기
                </button>
              )}
            </label>
            {route.waypoints.length === 0 ? (
              <div className="muted-note">
                직선으로 이어져 있습니다. 지도 위에서 [우회 경유점 추가] 선택 후 꺾이는 지점을 클릭하세요.
              </div>
            ) : (
              <div className="chip-row">
                {route.waypoints.map((wp, idx) => (
                  <span
                    key={`wp-chip-${idx}`}
                    className="badge badge-sky num"
                    style={{ gap: '6px' }}
                  >
                    <MapPin size={11} /> #{idx + 1} ({wp.x},{wp.y})
                    <button
                      type="button"
                      aria-label={`경유점 ${idx + 1} 삭제`}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'inherit',
                        cursor: 'pointer',
                        padding: 0,
                        display: 'inline-flex',
                      }}
                      onClick={() =>
                        patchPlan({
                          waypoints: roadPlan.waypoints.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      <Trash2 size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* 길작 진행 방식 & 속도 설정 */}
          <div className="form-grid-2">
            <div className="field">
              <label>길작 진행 방식</label>
              <select
                className="select"
                value={roadPlan.pacingMode}
                onChange={(e) => patchPlan({ pacingMode: e.target.value })}
              >
                {ROAD_PACING_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>이미 개척 완료한 타일 수 (차감)</label>
              <input
                type="number"
                min="0"
                max={route.rawTotalTiles}
                className="input num"
                value={roadPlan.completedTiles || ''}
                placeholder="0"
                onChange={(e) =>
                  patchPlan({
                    completedTiles:
                      e.target.value === '' ? 0 : Math.max(0, Math.floor(Number(e.target.value) || 0)),
                  })
                }
              />
            </div>
          </div>

          <div className="form-grid-3">
            <div className="field">
              <label>1칸 이동 (초)</label>
              <input
                type="number"
                min="0"
                className="input num"
                disabled={roadPlan.pacingMode === 'custom' || roadPlan.pacingMode === 'relay'}
                value={roadPlan.moveSecondsPerTile}
                onChange={(e) =>
                  patchPlan({ moveSecondsPerTile: Math.max(0, Number(e.target.value) || 0) })
                }
              />
            </div>

            <div className="field">
              <label>1칸 점령 (초 · 3분=180)</label>
              <input
                type="number"
                min="0"
                className="input num"
                disabled={roadPlan.pacingMode === 'custom' || roadPlan.pacingMode === 'march_only'}
                value={roadPlan.occupySecondsPerTile}
                onChange={(e) =>
                  patchPlan({ occupySecondsPerTile: Math.max(0, Number(e.target.value) || 0) })
                }
              />
            </div>

            <div className="field">
              <label>
                {roadPlan.pacingMode === 'custom' ? '직접 시간 (초/칸)' : '동시 진행 방면 (조)'}
              </label>
              {roadPlan.pacingMode === 'custom' ? (
                <input
                  type="number"
                  min="0"
                  className="input num"
                  value={roadPlan.customSecondsPerTile}
                  onChange={(e) =>
                    patchPlan({ customSecondsPerTile: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              ) : (
                <input
                  type="number"
                  min="1"
                  max="10"
                  className="input num"
                  value={roadPlan.lanes}
                  onChange={(e) =>
                    patchPlan({ lanes: Math.max(1, Math.floor(Number(e.target.value) || 1)) })
                  }
                />
              )}
            </div>
          </div>

          {/* 핵심 KPI 결과 */}
          <div className="kpi-grid num">
            <div className="kpi-box">
              <div className="kpi-label">남은 길작 타일</div>
              <div className="kpi-value" style={{ color: '#fbd37d' }}>
                {route.remainingTiles.toLocaleString()}타일
              </div>
              <div className="muted-note" style={{ fontSize: '11.5px', marginTop: 2 }}>
                총 {route.rawTotalTiles.toLocaleString()}칸
                {route.detourTiles > 0 ? ` (우회 +${route.detourTiles})` : ' (직선)'}
              </div>
            </div>

            <div className="kpi-box">
              <div className="kpi-label">예상 소요 시간</div>
              <div className="kpi-value" style={{ fontSize: '16.5px', color: 'var(--accent-emerald)' }}>
                {formatRoadDuration(route.totalDurationMs)}
              </div>
              <div className="muted-note" style={{ fontSize: '11.5px', marginTop: 2 }}>
                1칸당 {route.secondsPerTile}초 · {route.lanes}개 방면
              </div>
            </div>

            <div className="kpi-box">
              <div className="kpi-label">도착 예상 시각</div>
              <div className="kpi-value" style={{ fontSize: '15px' }}>
                {formatDateTimeKST(route.estimatedFinishMs)}
              </div>
              <div className="muted-note" style={{ fontSize: '11.5px', marginTop: 2 }}>
                4방향 기준 {route.manhattanTotalTiles.toLocaleString()}칸
              </div>
            </div>
          </div>

          {/* 단건 공성 계산기 목표 시각과의 비교 */}
          {route.hasTargetComparison && (
            <div className={`alert-line num ${route.canFinishBeforeTarget ? 'info' : 'warn'}`}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                {route.canFinishBeforeTarget ? (
                  <CheckCircle2 size={16} color="#34d399" />
                ) : (
                  <AlertTriangle size={16} color="#fbbf24" />
                )}
                <span>
                  {route.canFinishBeforeTarget ? (
                    <>
                      단건 공성 예정 시각(<strong>{formatDateTimeKST(route.targetReadyTimeMs)}</strong>)보다{' '}
                      <strong>{formatRoadDuration(route.marginMs)} 여유</strong> 있게 길작 도착 예상
                    </>
                  ) : (
                    <>
                      단건 공성 예정 시각(<strong>{formatDateTimeKST(route.targetReadyTimeMs)}</strong>)보다{' '}
                      <strong>{formatRoadDuration(Math.abs(route.marginMs))} 늦음</strong> (선출발/맞길작 조정 필요)
                    </>
                  )}
                </span>
              </span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
