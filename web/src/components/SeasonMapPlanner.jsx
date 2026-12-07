import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Download,
  Flag,
  Layers,
  Lock,
  Map as MapIcon,
  MapPin,
  MapPinPlus,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Route,
  Search,
  Swords,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildRouteTileTicks,
  calculateRoadRoute,
  clampMapCoord,
  DEFAULT_ROAD_TIMING,
  findNearestW2Region,
  formatDateTimeKST,
  formatRoadDuration,
  getW2TerrainGrid,
  imagePixelToWorld,
  MAP_MARKER_TYPES,
  parseMapMarkersText,
  ROAD_PACING_MODES,
  SEASON_META,
  SIEGE_TARGET_PRESETS,
  W2_MAP_META,
  W2_MOUNTAIN_RIDGES,
  W2_REGIONS,
  W2_RIVERS,
  W2_TERRAIN_CELL_TILES,
  W2_TERRAIN_GRID_SIZE,
  W2_TERRAIN_ZONES,
  W2_TRUNK_ROADS,
  W2_VERIFIED_MARKERS,
  worldToImagePixel,
} from '@jeongcheol/core';
import { DateTimePicker } from './DateTimePicker.jsx';
import { renderRoadCardPng } from '../utils/exportCard.js';

const TOOL_MODES = [
  { id: 'end', label: '목표 찍기', color: '#f5c66b' },
  { id: 'start', label: '출발 찍기', color: '#34d399' },
  { id: 'waypoint', label: '우회 경유점', color: '#38bdf8' },
  { id: 'add-marker', label: '거점 기입 (+)', color: '#a78bfa' },
];

const CORNER_BADGES = [
  { label: '북 (1, 1500)', x: 1, y: 1500, anchor: 'middle', dx: 0, dy: -4 },
  { label: '남 (1500, 1)', x: 1500, y: 1, anchor: 'middle', dx: 0, dy: 12 },
  { label: '서 (1, 1)', x: 1, y: 1, anchor: 'start', dx: -20, dy: -14 },
  { label: '동 (1500, 1500)', x: 1500, y: 1500, anchor: 'end', dx: 20, dy: -14 },
];

const ZONE_FILL_BY_GROUP = {
  north: 'rgba(132, 92, 62, 0.14)',
  south: 'rgba(52, 114, 96, 0.15)',
  front: 'rgba(65, 118, 86, 0.17)',
  core: 'rgba(176, 134, 52, 0.16)',
};

function pointsToSvgStr(pts) {
  return pts
    .map(([x, y]) => {
      const p = worldToImagePixel(x, y);
      return `${p.px.toFixed(1)},${p.py.toFixed(1)}`;
    })
    .join(' ');
}

function pointsToPathD(pts) {
  return pts
    .map(([x, y], i) => {
      const p = worldToImagePixel(x, y);
      return `${i === 0 ? 'M' : 'L'} ${p.px.toFixed(1)} ${p.py.toFixed(1)}`;
    })
    .join(' ');
}

function resolveMatchingPresetId(marker) {
  if (!marker) return null;
  if (marker.presetId && SIEGE_TARGET_PRESETS.some((p) => p.id === marker.presetId)) {
    return marker.presetId;
  }
  const lvl = Number(marker.level);
  if (!Number.isFinite(lvl)) return null;
  if (marker.type === 'gate') {
    const g = SIEGE_TARGET_PRESETS.find((p) => p.category === '관문' && p.level === lvl);
    if (g) return g.id;
  }
  const c = SIEGE_TARGET_PRESETS.find((p) => p.level === lvl);
  return c?.id ?? null;
}

function isValidCoordVal(v) {
  if (v === '' || v === null || v === undefined) return false;
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 && n <= 1500;
}

function CoordNumberInput({ value, onCommit, ariaLabel, placeholder = '' }) {
  const safeStr = value === '' || value === null || value === undefined ? '' : String(value);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(safeStr);

  useEffect(() => {
    if (!editing) {
      setDraft(safeStr);
    }
  }, [safeStr, editing]);

  return (
    <input
      type="number"
      min="1"
      max="1500"
      placeholder={placeholder}
      aria-label={ariaLabel}
      className="input num"
      value={editing ? draft : safeStr}
      onFocus={(e) => {
        setEditing(true);
        setDraft(safeStr);
        e.target.select();
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '') {
          onCommit('');
          return;
        }
        const n = Number(raw);
        if (Number.isFinite(n) && n >= 1 && n <= 1500) {
          onCommit(Math.round(n));
        }
      }}
      onBlur={() => {
        setEditing(false);
        if (draft.trim() === '') {
          setDraft('');
          if (safeStr !== '') onCommit('');
          return;
        }
        const fallback = isValidCoordVal(value) ? Number(value) : 1;
        const next = clampMapCoord(draft, fallback);
        setDraft(String(next));
        if (next !== value) onCommit(next);
      }}
    />
  );
}

export function SeasonMapPlanner({
  mapLocked = true,
  theme = 'dark',
  allianceName,
  baseTimeMs,
  roadPlan,
  onRoadPlanChange,
  mapMarkers,
  onMapMarkersChange,
  singleResult,
  onApplyMarkerToSiege,
  onApplyArrivalToSingleSiege,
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

  const [previewMapOpen, setPreviewMapOpen] = useState(false);
  const isMapLocked = mapLocked && !previewMapOpen;
  const [toolMode, setToolMode] = useState('end');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showGrid, setShowGrid] = useState(true);
  const [showTerrainRef, setShowTerrainRef] = useState(true);
  const [showVectorOverlay, setShowVectorOverlay] = useState(false);
  const [showObstacleMask, setShowObstacleMask] = useState(false);
  const [visibleTypes, setVisibleTypes] = useState({
    city: true,
    gate: true,
    keypoint: true,
    pass: true,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMarkerId, setSelectedMarkerId] = useState(
    () => mapMarkers[0]?.id ?? null
  );
  const [hoverInfo, setHoverInfo] = useState(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  // 신규 거점 기입 / 일괄 가져오기 상태
  const [showMarkerPanel, setShowMarkerPanel] = useState(false);
  const [showBatchImport, setShowBatchImport] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [draftMarker, setDraftMarker] = useState({
    name: '',
    type: 'city',
    level: '11',
    x: 740,
    y: 745,
    note: '',
  });
  const [waypointDraft, setWaypointDraft] = useState({ x: '', y: '' });

  const patchPlan = (next) => onRoadPlanChange({ ...roadPlan, ...next });

  const clampPan = (nextX, nextY, targetZoom) => {
    const vp = viewportRef.current;
    if (!vp || targetZoom <= 1) return { x: 0, y: 0 };
    const maxOffsetX = (vp.clientWidth * (targetZoom - 1)) / 2 + 45;
    const maxOffsetY = (vp.clientHeight * (targetZoom - 1)) / 2 + 45;
    return {
      x: Math.max(-maxOffsetX, Math.min(maxOffsetX, nextX)),
      y: Math.max(-maxOffsetY, Math.min(maxOffsetY, nextY)),
    };
  };

  const applyZoom = (nextZoom, centerWorld = null) => {
    const clamped = Math.max(1, Math.min(4, Number(nextZoom.toFixed(2))));
    setZoom(clamped);
    if (centerWorld && vpWidthOk(viewportRef.current) && clamped > 1) {
      const vp = viewportRef.current;
      const px = worldToImagePixel(centerWorld.x, centerWorld.y);
      const offsetX = (0.5 - px.normX) * vp.clientWidth * (clamped - 1);
      const offsetY = (0.5 - px.normY) * vp.clientHeight * (clamped - 1);
      setPan(clampPan(offsetX, offsetY, clamped));
    } else {
      setPan((prev) => clampPan(prev.x, prev.y, clamped));
    }
  };

  function vpWidthOk(vp) {
    return Boolean(vp && vp.clientWidth > 0 && vp.clientHeight > 0);
  }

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

  const effectiveDepartureMs =
    roadPlan.useLiveDeparture !== false
      ? baseTimeMs
      : Math.max(baseTimeMs, roadPlan.departureAtMs ?? baseTimeMs);

  const hasValidEndpoints =
    isValidCoordVal(roadPlan.start?.x) &&
    isValidCoordVal(roadPlan.start?.y) &&
    isValidCoordVal(roadPlan.end?.x) &&
    isValidCoordVal(roadPlan.end?.y);

  const route = useMemo(
    () =>
      calculateRoadRoute({
        start: hasValidEndpoints ? roadPlan.start : { x: 1, y: 1 },
        waypoints: hasValidEndpoints ? roadPlan.waypoints : [],
        end: hasValidEndpoints ? roadPlan.end : { x: 1, y: 1 },
        completedTiles: roadPlan.completedTiles,
        moveSecondsPerTile: roadPlan.moveSecondsPerTile,
        occupySecondsPerTile: roadPlan.occupySecondsPerTile,
        pacingMode: roadPlan.pacingMode,
        customSecondsPerTile: roadPlan.customSecondsPerTile,
        nightPenaltyEnabled: true,
        avoidTerrain: !isMapLocked && roadPlan.autoTerrainAvoidance !== false,
        markers: mapMarkers,
        lanes: 1,
        baseTime: effectiveDepartureMs,
        targetReadyTime: singleResult?.targetTimeMs ?? null,
      }),
    [roadPlan, effectiveDepartureMs, singleResult?.targetTimeMs, mapMarkers, isMapLocked]
  );

  const obstacleOverlayPoints = useMemo(() => {
    if (!showObstacleMask) return [];
    const grid = getW2TerrainGrid();
    const pts = [];
    for (let gy = 0; gy < W2_TERRAIN_GRID_SIZE; gy += 1) {
      for (let gx = 0; gx < W2_TERRAIN_GRID_SIZE; gx += 1) {
        const val = grid[gy * W2_TERRAIN_GRID_SIZE + gx];
        if (val === 0) continue;
        const wx = gx * W2_TERRAIN_CELL_TILES + Math.floor(W2_TERRAIN_CELL_TILES / 2);
        const wy = gy * W2_TERRAIN_CELL_TILES + Math.floor(W2_TERRAIN_CELL_TILES / 2);
        const p = worldToImagePixel(wx, wy);
        pts.push({ key: `${gx}-${gy}`, px: p.px, py: p.py, kind: val });
      }
    }
    return pts;
  }, [showObstacleMask]);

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
    } else if (toolMode === 'add-marker') {
      setShowMarkerPanel(true);
      setDraftMarker((prev) => ({ ...prev, x: pt.x, y: pt.y }));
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

  const handleAddMarker = (e) => {
    e.preventDefault();
    const x = clampMapCoord(draftMarker.x, 740);
    const y = clampMapCoord(draftMarker.y, 745);
    const lvlNum =
      draftMarker.type === 'city' || draftMarker.type === 'gate'
        ? Math.min(20, Math.max(1, Number(draftMarker.level) || 11))
        : null;
    const presetId =
      draftMarker.type === 'gate' && lvlNum === 11
        ? 'gate-11'
        : draftMarker.type === 'city' && lvlNum
        ? `city-${lvlNum}`
        : null;

    const created = {
      id: `mk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: draftMarker.name.trim() || `새 ${MAP_MARKER_TYPES.find((t) => t.id === draftMarker.type)?.label || '거점'}`,
      type: draftMarker.type,
      level: lvlNum,
      presetId,
      region: findNearestW2Region(x, y).name,
      x,
      y,
      owned: false,
      note: draftMarker.note.trim(),
      verified: false,
    };

    onMapMarkersChange([...mapMarkers, created]);
    setSelectedMarkerId(created.id);
    setDraftMarker((prev) => ({ ...prev, name: '', note: '' }));
  };

  const handleBatchImport = () => {
    const imported = parseMapMarkersText(batchText);
    if (imported.length === 0) return;
    onMapMarkersChange([...mapMarkers, ...imported]);
    setSelectedMarkerId(imported[0].id);
    setBatchText('');
    setShowBatchImport(false);
  };

  const pixelPoints = useMemo(
    () => route.points.map((pt) => worldToImagePixel(pt.x, pt.y)),
    [route.points]
  );

  const polylineStr = pixelPoints.map((p) => `${p.px.toFixed(1)},${p.py.toFixed(1)}`).join(' ');

  // 화면 픽셀 거리와 줌 배율에 맞춰 눈금 배지가 서로 겹치지 않도록 10/20/25/50/100/200 간격 자동 조절
  const routeTickDots = useMemo(() => {
    if (pixelPoints.length < 2 || route.rawTotalTiles <= 0) return [];
    let totalPxLen = 0;
    for (let i = 0; i < pixelPoints.length - 1; i += 1) {
      totalPxLen += Math.hypot(
        pixelPoints[i + 1].px - pixelPoints[i].px,
        pixelPoints[i + 1].py - pixelPoints[i].py
      );
    }
    const maxReadableTicks = Math.max(2, Math.floor((totalPxLen * zoom) / 34));
    const candidates = [10, 20, 25, 50, 100, 200, 300];
    const step =
      candidates.find((s) => Math.floor((route.rawTotalTiles - 1) / s) <= maxReadableTicks) ?? 300;
    return buildRouteTileTicks(route.points, step).map((tk) => ({
      ...tk,
      ...worldToImagePixel(tk.x, tk.y),
    }));
  }, [pixelPoints, route.points, route.rawTotalTiles, zoom]);

  const terrainZonePolygons = useMemo(
    () =>
      W2_TERRAIN_ZONES.map((z) => ({
        ...z,
        svgPoints: pointsToSvgStr(z.points),
        labelPx: worldToImagePixel(z.labelX, z.labelY),
      })),
    []
  );

  const riverPaths = useMemo(
    () => W2_RIVERS.map((r) => ({ ...r, d: pointsToPathD(r.points) })),
    []
  );

  const ridgePaths = useMemo(
    () => W2_MOUNTAIN_RIDGES.map((r) => ({ ...r, d: pointsToPathD(r.points) })),
    []
  );

  const trunkPaths = useMemo(
    () => W2_TRUNK_ROADS.map((pts, idx) => ({ id: `road-${idx}`, d: pointsToPathD(pts) })),
    []
  );

  const outerDiamondPoints = useMemo(
    () => pointsToSvgStr([[1, 1500], [1500, 1500], [1500, 1], [1, 1]]),
    []
  );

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

  const filteredMarkers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mapMarkers.filter((mk) => {
      if (!visibleTypes[mk.type]) return false;
      if (!q) return true;
      return (
        mk.name.toLowerCase().includes(q) ||
        (mk.region || '').toLowerCase().includes(q) ||
        `${mk.x},${mk.y}`.includes(q)
      );
    });
  }, [mapMarkers, visibleTypes, searchQuery]);

  const matchingRegions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return W2_REGIONS.filter(
      (r) => r.name.toLowerCase().includes(q) || r.stage.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const selectedMarker = useMemo(
    () => mapMarkers.find((m) => m.id === selectedMarkerId) ?? null,
    [mapMarkers, selectedMarkerId]
  );

  const roadSummaryText = useMemo(() => {
    const pathText = route.points.map((p) => `(${p.x},${p.y})`).join(' → ');
    const lines = [
      `📌 [${SEASON_META.name}] ${allianceName || '동맹'} 길작 타일 브리핑`,
      '',
      `🗺️ 경로: ${route.startRegion.name} 부근 → ${route.endRegion.name} 부근`,
      `📍 좌표: ${pathText}`,
    ];
    if (route.segments.length > 1) {
      lines.push(
        `   • 구간별: ${route.segments
          .map((seg, i) => `${i + 1}구간 ${seg.tiles}타일`)
          .join(' + ')}`
      );
    }
    lines.push(
      `🧱 남은 길작: ${route.remainingTiles.toLocaleString()}타일 (총 ${route.rawTotalTiles.toLocaleString()}칸 중 완료 ${route.completedTiles.toLocaleString()}칸${
        route.detourTiles > 0 ? ` · 우회 +${route.detourTiles}칸 포함` : ''
      })`,
      '',
      `⏱️ 출발 시각: ${formatDateTimeKST(route.baseTimeMs)}`,
      `🏁 도착 예상: ${formatDateTimeKST(route.estimatedFinishMs)} (${formatRoadDuration(route.totalDurationMs)} 소요)`,
      `   • 속도 기준: 주간 ${route.secondsPerTile}초/칸${
        route.nightPenaltyEnabled ? ` · 야간(02~09시) ${route.nightSecondsPerTile}초/칸` : ''
      }`
    );
    if (route.hasTargetComparison) {
      lines.push('');
      lines.push(
        route.canFinishBeforeTarget
          ? `✅ 일정 비교: 목표 시각(${formatDateTimeKST(route.targetReadyTimeMs)}) 전 도착 가능 (${formatRoadDuration(route.marginMs)} 여유)`
          : `⚠️ 일정 비교: 목표 시각(${formatDateTimeKST(route.targetReadyTimeMs)})보다 ${formatRoadDuration(Math.abs(route.marginMs))} 늦음 (선출발/조정 필요)`
      );
    }
    return lines.join('\n');
  }, [route, allianceName]);

  const handleDownloadRoadCard = async () => {
    const { dataUrl } = await renderRoadCardPng({
      theme,
      allianceName,
      route,
    });
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${(allianceName || '길작').replace(/[\\/:*?"<>|]/g, '_')}_길작브리핑.png`;
    link.click();
  };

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

  const mapSection = isMapLocked ? null : (
    <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <MapIcon size={18} color="#e5a93c" />
              W2 남군의 봉화 · 전략 지도
              <span className="badge badge-gold num">
                {mapLocked ? '구현 예시 미리보기 · 1~1,500' : '핀 제거 지형 · 1~1,500'}
              </span>
            </h2>
            <p className="card-subtitle">
              인게임 실측 좌표(예: 무양 46,49)가 반영된 거점·관문·부두를 지도에서 클릭해 출발지·경유지·목표지·정철 계산기로 바로 연결합니다.
            </p>
          </div>
          {mapLocked && previewMapOpen && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setPreviewMapOpen(false)}
            >
              예시 닫기
            </button>
          )}
        </div>

        {/* 검색 & 레이어 필터 */}
        <div className="map-search-row">
          <div className="map-search-box">
            <Search size={14} color="#94a3b8" />
            <input
              type="text"
              placeholder="성지 · 관문 · 요충지 · 권역 검색..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="chip-row">
            {MAP_MARKER_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`chip ${visibleTypes[t.id] ? 'active' : ''}`}
                onClick={() =>
                  setVisibleTypes((prev) => ({ ...prev, [t.id]: !prev[t.id] }))
                }
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: 7,
                    height: 7,
                    borderRadius: 999,
                    background: t.color,
                    marginRight: 5,
                  }}
                />
                {t.label}
              </button>
            ))}
            <button
              type="button"
              className={`chip ${showGrid ? 'active' : ''}`}
              onClick={() => setShowGrid((prev) => !prev)}
            >
              300격자
            </button>
            <button
              type="button"
              className={`chip ${showTerrainRef ? 'active' : ''}`}
              title="핀·동맹색 제거 W2 지형 지도 배경 켜기/끄기"
              onClick={() => setShowTerrainRef((prev) => !prev)}
            >
              <Layers size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              지형 지도
            </button>
            <button
              type="button"
              className={`chip ${showObstacleMask ? 'active' : ''}`}
              title="A* 우회 계산에 쓰이는 산맥·강 장애물 마스크 보기"
              onClick={() => setShowObstacleMask((prev) => !prev)}
            >
              산·강 마스크
            </button>
            {showTerrainRef && (
              <button
                type="button"
                className={`chip ${showVectorOverlay ? 'active' : ''}`}
                title="벡터 권역·간선선 겹쳐 보기"
                onClick={() => setShowVectorOverlay((prev) => !prev)}
              >
                벡터 보조
              </button>
            )}
          </div>
        </div>

        {/* 검색 즉시 결과 드롭다운 */}
        {searchQuery.trim() !== '' && (
          <div className="map-search-results">
            {matchingRegions.map((reg) => (
              <button
                key={`sr-reg-${reg.id}`}
                type="button"
                className="chip"
                onClick={() => {
                  applyZoom(Math.max(1.8, zoom), { x: reg.x, y: reg.y });
                }}
              >
                권역: {reg.name} ({reg.x},{reg.y})
              </button>
            ))}
            {filteredMarkers.map((mk) => (
              <button
                key={`sr-mk-${mk.id}`}
                type="button"
                className="chip active"
                onClick={() => {
                  setSelectedMarkerId(mk.id);
                  applyZoom(Math.max(2, zoom), { x: mk.x, y: mk.y });
                }}
              >
                {mk.level ? `${mk.level}렙 ` : ''}
                {mk.name} ({mk.x},{mk.y})
              </button>
            ))}
            {matchingRegions.length === 0 && filteredMarkers.length === 0 && (
              <span className="muted-note">검색된 거점·권역이 없습니다. [거점 기입 (+)]로 추가해 보세요.</span>
            )}
          </div>
        )}

        {/* 클릭 도구 & 줌 바 */}
        <div className="map-toolbar">
          <div className="chip-row">
            {TOOL_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                className={`chip ${toolMode === mode.id ? 'active' : ''}`}
                onClick={() => {
                  setToolMode(mode.id);
                  if (mode.id === 'add-marker') setShowMarkerPanel(true);
                }}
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

        {/* SVG 백지 전략 지도 */}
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
              aria-label="W2 남군의 봉화 백지 전략 지도"
            >
              <defs>
                <clipPath id="w2-diamond-clip">
                  <polygon points={outerDiamondPoints} />
                </clipPath>
                <linearGradient id="w2-blank-bg" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#12211c" />
                  <stop offset="50%" stopColor="#162820" />
                  <stop offset="100%" stopColor="#111d1b" />
                </linearGradient>
              </defs>

              {/* 마름모 월드 배경 (순수 백지 전술판) */}
              <polygon
                points={outerDiamondPoints}
                fill="url(#w2-blank-bg)"
                stroke="rgba(229, 169, 60, 0.55)"
                strokeWidth={1.6 / zoom}
              />

              {/* 핀·동맹색 제거 W2 지형 지도 레이어 (기본 ON) */}
              {showTerrainRef && (
                <image
                  href={W2_MAP_META.imagePath}
                  x="0"
                  y="0"
                  width={W2_MAP_META.imageWidth}
                  height={W2_MAP_META.imageHeight}
                  opacity="0.94"
                  clipPath="url(#w2-diamond-clip)"
                />
              )}

              {/* 클리핑된 지형/격자/마스크 레이어 */}
              <g clipPath="url(#w2-diamond-clip)">
                {/* 순수 벡터 모드이거나 벡터 보조 ON일 때 권역·도로·산·강 벡터 표시 */}
                {(!showTerrainRef || showVectorOverlay) && (
                  <>
                    {terrainZonePolygons.map((z) => (
                      <polygon
                        key={z.id}
                        points={z.svgPoints}
                        fill={ZONE_FILL_BY_GROUP[z.group] || 'rgba(56, 98, 76, 0.14)'}
                        stroke="rgba(203, 213, 225, 0.22)"
                        strokeWidth={0.9 / Math.sqrt(zoom)}
                        strokeDasharray="4 3"
                      />
                    ))}

                    {trunkPaths.map((road) => (
                      <path
                        key={road.id}
                        d={road.d}
                        fill="none"
                        stroke="rgba(214, 198, 165, 0.24)"
                        strokeWidth={2 / Math.sqrt(zoom)}
                        strokeDasharray="2 2"
                      />
                    ))}

                    {ridgePaths.map((ridge) => (
                      <path
                        key={ridge.id}
                        d={ridge.d}
                        fill="none"
                        stroke="rgba(120, 113, 108, 0.55)"
                        strokeWidth={5.5 / Math.sqrt(zoom)}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ))}

                    {riverPaths.map((river) => (
                      <g key={river.id}>
                        <path
                          d={river.d}
                          fill="none"
                          stroke="rgba(14, 116, 144, 0.45)"
                          strokeWidth={(river.width + 2.2) / Math.sqrt(zoom)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path
                          d={river.d}
                          fill="none"
                          stroke="#38bdf8"
                          strokeWidth={river.width / Math.sqrt(zoom)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity="0.72"
                        />
                      </g>
                    ))}

                    {terrainZonePolygons.map((z) => (
                      <text
                        key={`lbl-${z.id}`}
                        x={z.labelPx.px}
                        y={z.labelPx.py}
                        fill="rgba(226, 232, 240, 0.68)"
                        fontSize={11 / Math.sqrt(zoom)}
                        fontWeight="800"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        pointerEvents="none"
                      >
                        {z.name}
                      </text>
                    ))}
                  </>
                )}

                {/* 300타일 좌표 격자 */}
                {showGrid &&
                  gridLines.map((line) => (
                    <line
                      key={line.id}
                      x1={line.x1}
                      y1={line.y1}
                      x2={line.x2}
                      y2={line.y2}
                      stroke="rgba(251, 211, 125, 0.18)"
                      strokeWidth={0.75 / zoom}
                      strokeDasharray="2 3"
                    />
                  ))}

                {/* A* 산맥·강 장애물 추출 마스크 시각화 */}
                {showObstacleMask &&
                  obstacleOverlayPoints.map((pt) => (
                    <circle
                      key={`obs-${pt.key}`}
                      cx={pt.px}
                      cy={pt.py}
                      r={1.15 / Math.sqrt(zoom)}
                      fill={pt.kind === 2 ? 'rgba(56, 189, 248, 0.78)' : 'rgba(248, 113, 113, 0.78)'}
                      pointerEvents="none"
                    />
                  ))}
              </g>

              {/* 4개 끝점 좌표 표시 */}
              {showGrid &&
                CORNER_BADGES.map((corner) => {
                  const p = worldToImagePixel(corner.x, corner.y);
                  return (
                    <text
                      key={corner.label}
                      x={p.px + (corner.dx || 0)}
                      y={p.py + (corner.dy || 0)}
                      fill="#94a3b8"
                      fontSize={9 / Math.sqrt(zoom)}
                      fontWeight="700"
                      textAnchor={corner.anchor}
                      pointerEvents="none"
                    >
                      {corner.label}
                    </text>
                  );
                })}

              {/* 등록된 성지·관문·요충지·부두 마커 */}
              {filteredMarkers.map((mk) => {
                const p = worldToImagePixel(mk.x, mk.y);
                const meta = MAP_MARKER_TYPES.find((t) => t.id === mk.type) ?? MAP_MARKER_TYPES[0];
                const isSelected = mk.id === selectedMarkerId;
                const inv = 1 / Math.sqrt(zoom);
                const size = (isSelected ? 6.6 : zoom >= 1.5 ? 5.2 : 4.2) * inv;
                const showMarkerLabel =
                  isSelected ||
                  zoom >= 1.45 ||
                  mk.type === 'gate' ||
                  (mk.type === 'city' && Number(mk.level) >= 15);
                return (
                  <g
                    key={mk.id}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      setSelectedMarkerId(mk.id);
                    }}
                  >
                    {/* 우리 동맹 점령 링 또는 선택 하이라이트 */}
                    {(mk.owned || isSelected) && (
                      <circle
                        cx={p.px}
                        cy={p.py}
                        r={size + 3.2 * inv}
                        fill="none"
                        stroke={mk.owned ? '#34d399' : '#ffffff'}
                        strokeWidth={1.4 * inv}
                        strokeDasharray={mk.owned ? undefined : '2 2'}
                      />
                    )}

                    {/* 유형별 도형: 성지(마름모) / 관문(사각) / 요충지(육각-원) / 부두·산길(원) */}
                    {mk.type === 'city' ? (
                      <polygon
                        points={`${p.px},${p.py - size} ${p.px + size},${p.py} ${p.px},${p.py + size} ${p.px - size},${p.py}`}
                        fill="#1e1b18"
                        stroke={meta.color}
                        strokeWidth={1.6 * inv}
                      />
                    ) : mk.type === 'gate' ? (
                      <rect
                        x={p.px - size * 0.85}
                        y={p.py - size * 0.85}
                        width={size * 1.7}
                        height={size * 1.7}
                        rx={2 * inv}
                        fill="#1e1633"
                        stroke={meta.color}
                        strokeWidth={1.6 * inv}
                      />
                    ) : (
                      <circle
                        cx={p.px}
                        cy={p.py}
                        r={size * 0.9}
                        fill="#0f1e28"
                        stroke={meta.color}
                        strokeWidth={1.6 * inv}
                      />
                    )}

                    <text
                      x={p.px}
                      y={p.py + 0.5 * inv}
                      fill={meta.color}
                      fontSize={(zoom >= 1.5 || isSelected ? 7.0 : 5.8) * inv}
                      fontWeight="900"
                      textAnchor="middle"
                      dominantBaseline="middle"
                    >
                      {mk.level ? String(mk.level) : meta.short}
                    </text>

                    {/* 마커 이름표 (100% 전체 보기에서는 주요 거점·관문·선택 마커만 표시해 겹침 방지) */}
                    {showMarkerLabel && (
                      <text
                        x={p.px}
                        y={p.py + size + 7 * inv}
                        fill={isSelected ? '#ffffff' : '#e2e8f0'}
                        fontSize={7.6 * inv}
                        fontWeight={isSelected ? '800' : '700'}
                        textAnchor="middle"
                        paintOrder="stroke"
                        stroke="#090d14"
                        strokeWidth={2.4 * inv}
                      >
                        {mk.name}
                      </text>
                    )}
                    <title>{`${mk.name} (${mk.x}, ${mk.y}) · ${meta.label}${
                      mk.level ? ` ${mk.level}렙` : ''
                    }`}</title>
                  </g>
                );
              })}

              {/* 길작 경로 선 및 10칸 단위 눈금 마커 */}
              {pixelPoints.length >= 2 && (
                <g pointerEvents="none">
                  <polyline
                    points={polylineStr}
                    fill="none"
                    stroke="#090d14"
                    strokeWidth={4.2 / zoom}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.75"
                  />
                  <polyline
                    points={polylineStr}
                    fill="none"
                    stroke="#fbd37d"
                    strokeWidth={2 / zoom}
                    strokeDasharray={`${4.5 / zoom} ${3 / zoom}`}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* 10칸 간격 경로 눈금 */}
                  {routeTickDots.map((tk) => {
                    const inv = 1 / Math.sqrt(zoom);
                    const label = String(tk.tileIndex);
                    const rw = Math.max(15, label.length * 5.2 + 5) * inv;
                    const rh = 11 * inv;
                    return (
                      <g key={`rtk-${tk.tileIndex}`}>
                        <rect
                          x={tk.px - rw / 2}
                          y={tk.py - rh / 2}
                          width={rw}
                          height={rh}
                          rx={rh / 2}
                          fill="#111827"
                          stroke="#e5a93c"
                          strokeWidth={0.9 * inv}
                        />
                        <text
                          x={tk.px}
                          y={tk.py + 0.5 * inv}
                          fill="#fde68a"
                          fontSize={7.2 * inv}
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

              {/* 자동 산·강 우회 꺾임점 (A*) */}
              {route.autoDetourWaypoints?.map((wp, idx) => {
                const p = worldToImagePixel(wp.x, wp.y);
                const inv = 1 / Math.sqrt(zoom);
                return (
                  <g key={`auto-wp-${idx}`} pointerEvents="none">
                    <circle
                      cx={p.px}
                      cy={p.py}
                      r={2.8 * inv}
                      fill="#090d14"
                      stroke="#fbbf24"
                      strokeWidth={1.3 * inv}
                    />
                  </g>
                );
              })}

              {/* 수동 우회 경유점 마커 */}
              {route.waypoints.map((wp, idx) => {
                const p = worldToImagePixel(wp.x, wp.y);
                const inv = 1 / Math.sqrt(zoom);
                return (
                  <g key={`wp-${idx}`} pointerEvents="none">
                    <circle
                      cx={p.px}
                      cy={p.py}
                      r={6.2 * inv}
                      fill="#0c192c"
                      stroke="#38bdf8"
                      strokeWidth={1.8 * inv}
                    />
                    <text
                      x={p.px}
                      y={p.py + 0.5 * inv}
                      fill="#7dd3fc"
                      fontSize={8 * inv}
                      fontWeight="800"
                      textAnchor="middle"
                      dominantBaseline="middle"
                    >
                      {idx + 1}
                    </text>
                  </g>
                );
              })}

              {/* 출발 마커 */}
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
                    fontSize={8.8 / Math.sqrt(zoom)}
                    fontWeight="800"
                    textAnchor="middle"
                    dominantBaseline="middle"
                  >
                    출
                  </text>
                </g>
              )}

              {/* 목표 마커 */}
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
                    fontSize={9 / Math.sqrt(zoom)}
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
              거점 마커 클릭 또는 지도 위 클릭 | 출발 ({route.start.x},{route.start.y}) → 목표 ({route.end.x},{route.end.y})
            </span>
          )}
        </div>

        {/* 선택된 거점 상세 / 액션 카드 */}
        {selectedMarker && (
          <div className="marker-detail-card">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px' }}>
                <strong style={{ fontSize: '14.5px', color: '#f8fafc' }}>{selectedMarker.name}</strong>
                <span className="badge badge-gold num">
                  {MAP_MARKER_TYPES.find((t) => t.id === selectedMarker.type)?.label || '거점'}
                  {selectedMarker.level ? ` Lv.${selectedMarker.level}` : ''}
                </span>
                <span className="badge badge-muted num">
                  ({selectedMarker.x}, {selectedMarker.y}) · {selectedMarker.region || findNearestW2Region(selectedMarker.x, selectedMarker.y).name}
                </span>
                {selectedMarker.owned && (
                  <span className="badge badge-emerald">우리 동맹 점령</span>
                )}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => patchPlan({ start: { x: selectedMarker.x, y: selectedMarker.y } })}
                >
                  출발로 설정
                </button>
                <button
                  type="button"
                  className="btn btn-gold btn-sm"
                  onClick={() => patchPlan({ end: { x: selectedMarker.x, y: selectedMarker.y } })}
                >
                  목표로 설정
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${selectedMarker.owned ? 'active' : ''}`}
                  onClick={() =>
                    onMapMarkersChange(
                      mapMarkers.map((m) =>
                        m.id === selectedMarker.id ? { ...m, owned: !m.owned } : m
                      )
                    )
                  }
                >
                  <Flag size={13} />
                  {selectedMarker.owned ? '점령 해제' : '아군 점령 표시'}
                </button>
                {onApplyMarkerToSiege && resolveMatchingPresetId(selectedMarker) && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      onApplyMarkerToSiege({
                        presetId: resolveMatchingPresetId(selectedMarker),
                        name: selectedMarker.name,
                      })
                    }
                  >
                    <Swords size={13} color="#e5a93c" />
                    정철 계산기 적용
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-danger-ghost btn-sm"
                  title="거점 삭제"
                  onClick={() => {
                    onMapMarkersChange(mapMarkers.filter((m) => m.id !== selectedMarker.id));
                    setSelectedMarkerId(null);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
            {selectedMarker.note && (
              <div className="muted-note" style={{ marginTop: 4 }}>
                {selectedMarker.note}
              </div>
            )}
          </div>
        )}

        {/* 거점 직접 기입 & 일괄 등록 드로어 */}
        <div className="collapsible-bar" style={{ marginTop: '12px' }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '9px 12px',
              gap: '8px',
            }}
          >
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowMarkerPanel((prev) => !prev)}
            >
              <MapPinPlus size={14} color="#a78bfa" />
              지도에 성지·관문·요충지 직접 기입 ({mapMarkers.length}개 등록됨)
            </button>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setShowMarkerPanel(true);
                  setShowBatchImport((prev) => !prev);
                }}
              >
                <Upload size={13} /> 일괄 붙여넣기
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onMapMarkersChange(W2_VERIFIED_MARKERS.map((m) => ({ ...m })))}
              >
                기본 거점 복원
              </button>
            </div>
          </div>

          {showMarkerPanel && (
            <div className="collapsible-body">
              <form onSubmit={handleAddMarker} className="marker-add-form">
                <div className="form-grid-3" style={{ marginTop: '10px' }}>
                  <div className="field">
                    <label>거점 이름</label>
                    <input
                      type="text"
                      className="input"
                      placeholder="예: 이릉 / 파안산 / 남군 관문"
                      value={draftMarker.name}
                      onChange={(e) => setDraftMarker((p) => ({ ...p, name: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label>유형</label>
                    <select
                      className="select"
                      value={draftMarker.type}
                      onChange={(e) => setDraftMarker((p) => ({ ...p, type: e.target.value }))}
                    >
                      {MAP_MARKER_TYPES.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>레벨 (성지·관문)</label>
                    <input
                      type="number"
                      min="1"
                      max="20"
                      className="input num"
                      disabled={draftMarker.type !== 'city' && draftMarker.type !== 'gate'}
                      value={draftMarker.level}
                      onChange={(e) => setDraftMarker((p) => ({ ...p, level: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="form-grid-3" style={{ marginTop: '8px' }}>
                  <div className="field">
                    <label>X 좌표</label>
                    <input
                      type="number"
                      min="1"
                      max="1500"
                      className="input num"
                      value={draftMarker.x}
                      onChange={(e) => setDraftMarker((p) => ({ ...p, x: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label>Y 좌표</label>
                    <input
                      type="number"
                      min="1"
                      max="1500"
                      className="input num"
                      value={draftMarker.y}
                      onChange={(e) => setDraftMarker((p) => ({ ...p, y: e.target.value }))}
                    />
                  </div>
                  <div className="field" style={{ justifyContent: 'flex-end' }}>
                    <button type="submit" className="btn btn-gold" style={{ width: '100%' }}>
                      <Plus size={14} /> 지도에 거점 등록
                    </button>
                  </div>
                </div>
              </form>

              {showBatchImport && (
                <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' }}>
                  <label className="muted-note" style={{ display: 'block', marginBottom: 6 }}>
                    한 줄에 하나씩 입력: <code>이름, 성지/관문/요충지/부두, 레벨, X, Y</code>
                  </label>
                  <textarea
                    rows={4}
                    className="input"
                    style={{ fontFamily: 'monospace', fontSize: '12.5px' }}
                    placeholder={'이릉, 성지, 5, 245, 655\n파안산, 성지, 11, 140, 820\n강하 부두, 부두, , 310, 620'}
                    value={batchText}
                    onChange={(e) => setBatchText(e.target.value)}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setShowBatchImport(false)}
                    >
                      닫기
                    </button>
                    <button
                      type="button"
                      className="btn btn-gold btn-sm"
                      disabled={!batchText.trim()}
                      onClick={handleBatchImport}
                    >
                      일괄 추가하기
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
  );

  const roadCalculatorCard = (
    <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Route size={18} color="var(--icon-gold)" />
              {isMapLocked ? '길작 도착 예상 시간 계산기' : '길작 타일 · 완료 시각 계산기'}
              <span className="badge badge-muted num" style={{ fontSize: '11px' }}>
                <Moon size={11} color="var(--accent-sky)" /> 02~09시 야간 ×3 자동
              </span>
            </h2>
            <p className="card-subtitle">
              주간(이동 {roadPlan.moveSecondsPerTile}초+점령{' '}
              {Math.round(roadPlan.occupySecondsPerTile / 60)}분) 및 야간(02:00~09:00 점령 3배)을 자동 반영해 도착 시각을 계산합니다.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', flexShrink: 0 }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ whiteSpace: 'nowrap' }}
              disabled={!hasValidEndpoints}
              onClick={handleDownloadRoadCard}
            >
              <Download size={14} /> PNG 저장
            </button>
            <button
              type="button"
              className="btn btn-gold btn-sm"
              style={{ whiteSpace: 'nowrap' }}
              disabled={!hasValidEndpoints}
              onClick={handleCopyRoadNotice}
            >
              {copiedNotice ? <Check size={14} /> : <Copy size={14} />}
              {copiedNotice ? '복사됨!' : '길작 브리핑 복사'}
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* 출발 / 목표 좌표 */}
          <div className="road-endpoint-box">
            <div className="road-endpoint-row">
              <div className="field" style={{ flex: 1 }}>
                <label>
                  <span style={{ color: 'var(--accent-emerald)' }}>출발 좌표 (시작 지점)</span>
                  <span className="muted-note">
                    {isValidCoordVal(roadPlan.start?.x) && isValidCoordVal(roadPlan.start?.y)
                      ? `${route.startRegion.name} 부근`
                      : '좌표 미입력'}
                  </span>
                </label>
                <div className="input-row">
                  <CoordNumberInput
                    ariaLabel="출발 X좌표"
                    placeholder="X"
                    value={roadPlan.start?.x ?? ''}
                    onCommit={(x) => patchPlan({ start: { ...roadPlan.start, x } })}
                  />
                  <span className="muted-note">,</span>
                  <CoordNumberInput
                    ariaLabel="출발 Y좌표"
                    placeholder="Y"
                    value={roadPlan.start?.y ?? ''}
                    onCommit={(y) => patchPlan({ start: { ...roadPlan.start, y } })}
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
                  <span style={{ color: 'var(--accent-gold-text)' }}>도착 좌표 (목표 지점)</span>
                  <span className="muted-note">
                    {isValidCoordVal(roadPlan.end?.x) && isValidCoordVal(roadPlan.end?.y)
                      ? `${route.endRegion.name} 부근`
                      : '좌표 미입력'}
                  </span>
                </label>
                <div className="input-row">
                  <CoordNumberInput
                    ariaLabel="목표 X좌표"
                    placeholder="X"
                    value={roadPlan.end?.x ?? ''}
                    onCommit={(x) => patchPlan({ end: { ...roadPlan.end, x } })}
                  />
                  <span className="muted-note">,</span>
                  <CoordNumberInput
                    ariaLabel="목표 Y좌표"
                    placeholder="Y"
                    value={roadPlan.end?.y ?? ''}
                    onCommit={(y) => patchPlan({ end: { ...roadPlan.end, y } })}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 출발 날짜·시각 & 길작 진행 방식 */}
          <div className="form-grid-2">
            <div className="field">
              <label>
                <span>길작 출발 시각</span>
                <button
                  type="button"
                  className={`chip ${roadPlan.useLiveDeparture !== false ? 'active' : ''}`}
                  onClick={() =>
                    patchPlan({
                      useLiveDeparture: true,
                      departureAtMs: baseTimeMs,
                    })
                  }
                >
                  지금으로
                </button>
              </label>
              <DateTimePicker
                variant="popover"
                showNudge={false}
                minTimeMs={baseTimeMs}
                valueMs={effectiveDepartureMs}
                onChange={(ms) =>
                  patchPlan({
                    useLiveDeparture: false,
                    departureAtMs: ms,
                  })
                }
              />
            </div>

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
          </div>

          {/* 경로 탐색 (지도 활성 시 산·강 자동 우회 vs 직선) */}
          {!isMapLocked && (
            <div className="field">
              <label>
                <span>경로 탐색 방식 (산맥 · 강 우회)</span>
                {route.avoidTerrain && route.autoDetourWaypoints?.length > 0 && (
                  <span className="badge badge-gold num">
                    자동 우회 {route.autoDetourWaypoints.length}지점
                  </span>
                )}
              </label>
              <div className="toggle-group">
                <button
                  type="button"
                  className={`toggle-option ${roadPlan.autoTerrainAvoidance !== false ? 'active' : ''}`}
                  onClick={() => patchPlan({ autoTerrainAvoidance: true })}
                >
                  산·강 자동 우회 (A*)
                </button>
                <button
                  type="button"
                  className={`toggle-option ${roadPlan.autoTerrainAvoidance === false ? 'active-danger' : ''}`}
                  onClick={() => patchPlan({ autoTerrainAvoidance: false })}
                >
                  직선 + 수동 경유점만
                </button>
              </div>
            </div>
          )}

          {/* 우회 경유점 목록 (선택 입력) */}
          <div className="field">
            <label>
              <span>우회 경유 좌표 ({route.waypoints.length}개 · 선택)</span>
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
            {isMapLocked && (
              <div className="input-row" style={{ marginBottom: route.waypoints.length > 0 ? 6 : 0 }}>
                <input
                  type="number"
                  min="1"
                  max="1500"
                  placeholder="경유 X"
                  aria-label="경유 X좌표"
                  className="input num"
                  value={waypointDraft.x}
                  onChange={(e) => setWaypointDraft((p) => ({ ...p, x: e.target.value }))}
                />
                <span className="muted-note">,</span>
                <input
                  type="number"
                  min="1"
                  max="1500"
                  placeholder="경유 Y"
                  aria-label="경유 Y좌표"
                  className="input num"
                  value={waypointDraft.y}
                  onChange={(e) => setWaypointDraft((p) => ({ ...p, y: e.target.value }))}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ whiteSpace: 'nowrap' }}
                  disabled={!waypointDraft.x.trim() || !waypointDraft.y.trim()}
                  onClick={() => {
                    const nx = clampMapCoord(waypointDraft.x, roadPlan.start.x);
                    const ny = clampMapCoord(waypointDraft.y, roadPlan.start.y);
                    patchPlan({ waypoints: [...(roadPlan.waypoints || []), { x: nx, y: ny }] });
                    setWaypointDraft({ x: '', y: '' });
                  }}
                >
                  <Plus size={14} /> 경유점 추가
                </button>
              </div>
            )}
            {route.waypoints.length === 0 ? (
              <div className="muted-note">
                {isMapLocked
                  ? '산·강을 돌아가야 할 때만 꺾이는 좌표를 추가하세요. 비워두면 출발→도착 8방향 최단 거리로 계산됩니다.'
                  : route.avoidTerrain
                    ? route.autoDetourWaypoints?.length > 0
                      ? route.detourTiles > 0
                        ? `추출된 산맥·강·부두 기준으로 자동 우회 중입니다 (직선 ${route.directTiles}타일 → 우회 ${route.rawTotalTiles}타일). 특정 길목을 꼭 지나려면 [우회 경유점]을 추가하세요.`
                        : `추출된 산맥·강·부두 회피 경로가 자동 적용되었습니다 (대각선 우회로 최단 ${route.rawTotalTiles}타일과 동일). 특정 길목을 꼭 지나려면 [우회 경유점]을 추가하세요.`
                      : '현재 구간은 산맥·강 우회 없이 최단 연결됩니다. 필요 시 지도에서 [우회 경유점]으로 경로를 직접 유도할 수 있습니다.'
                    : '강·산을 돌아가는 경로라면 지도에서 [우회 경유점]을 선택해 꺾이는 지점을 클릭하세요.'}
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
            {route.segments.length > 1 && (
              <div className="chip-row" style={{ marginTop: '4px' }}>
                {route.segments.map((seg, idx) => (
                  <span key={`seg-${idx}`} className="badge badge-muted num">
                    {idx + 1}구간 ({seg.from.x},{seg.from.y}→{seg.to.x},{seg.to.y}): {seg.tiles}타일
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* 길작 속도 · 차감 설정 */}
          {roadPlan.pacingMode === 'custom' ? (
            <div className="form-grid-2">
              <div className="field">
                <label>직접 시간 (초/칸)</label>
                <input
                  type="number"
                  min="0"
                  className="input num"
                  value={roadPlan.customSecondsPerTile}
                  onChange={(e) =>
                    patchPlan({ customSecondsPerTile: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </div>

              <div className="field">
                <label>이미 판 타일 수 (차감)</label>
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
          ) : (
            <div className="form-grid-3">
              <div className="field">
                <label>1칸 이동 (초)</label>
                <input
                  type="number"
                  min="0"
                  className="input num"
                  disabled={roadPlan.pacingMode === 'relay'}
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
                  disabled={roadPlan.pacingMode === 'march_only'}
                  value={roadPlan.occupySecondsPerTile}
                  onChange={(e) =>
                    patchPlan({ occupySecondsPerTile: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </div>

              <div className="field">
                <label>이미 판 타일 수 (차감)</label>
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
          )}

          {/* 핵심 KPI 결과 */}
          <div className="kpi-grid num">
            <div className="kpi-box">
              <div className="kpi-label">남은 길작 타일</div>
              <div className="kpi-value" style={{ color: 'var(--accent-gold-text)' }}>
                {hasValidEndpoints ? `${route.remainingTiles.toLocaleString()}타일` : '-'}
              </div>
              <div className="muted-note" style={{ fontSize: '11.5px', marginTop: 2 }}>
                {!hasValidEndpoints
                  ? '출발·도착 좌표 입력'
                  : `총 ${route.rawTotalTiles.toLocaleString()}칸${
                      route.detourTiles > 0 ? ` (우회 +${route.detourTiles})` : ' (직선)'
                    }`}
              </div>
            </div>

            <div className="kpi-box">
              <div className="kpi-label">예상 소요 시간</div>
              <div className="kpi-value" style={{ fontSize: '16px', color: 'var(--accent-emerald)' }}>
                {hasValidEndpoints ? formatRoadDuration(route.totalDurationMs) : '-'}
              </div>
              <div className="muted-note" style={{ fontSize: '11.5px', marginTop: 2 }}>
                {!hasValidEndpoints
                  ? '좌표 입력 후 계산'
                  : route.crossesNightWindow
                  ? `주간 ${Math.round(route.normalTiles)}칸(${route.secondsPerTile}초) · 야간 ${Math.round(route.nightTiles)}칸(${route.nightSecondsPerTile}초)`
                  : `주간 ${route.secondsPerTile}초/칸 기준`}
              </div>
            </div>

            <div className="kpi-box">
              <div className="kpi-label">도착 예상 시각</div>
              <div className="kpi-value" style={{ fontSize: '15px' }}>
                {hasValidEndpoints ? formatDateTimeKST(route.estimatedFinishMs) : '-'}
              </div>
              <div className="muted-note" style={{ fontSize: '11.5px', marginTop: 2 }}>
                {!hasValidEndpoints
                  ? '출발·도착 좌표 필요'
                  : route.crossesNightWindow
                  ? '02:00~09:00 야간 3배 구간 포함'
                  : route.nightPenaltyEnabled
                    ? '주간 구간 완료 (야간 미경유)'
                    : '이동 전용 (야간 점령 패널티 없음)'}
              </div>
            </div>
          </div>

          {/* 단건 정철 계산기 목표 시각과의 비교 및 연동 */}
          {hasValidEndpoints && route.hasTargetComparison && (
            <div className={`alert-line num ${route.canFinishBeforeTarget ? 'info' : 'warn'}`}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                {route.canFinishBeforeTarget ? (
                  <CheckCircle2 size={16} color="var(--accent-emerald)" />
                ) : (
                  <AlertTriangle size={16} color="var(--accent-amber)" />
                )}
                <span>
                  {route.canFinishBeforeTarget ? (
                    <>
                      단건 계산 예정 시각(<strong>{formatDateTimeKST(route.targetReadyTimeMs)}</strong>)보다{' '}
                      <strong>{formatRoadDuration(route.marginMs)} 여유</strong> 있게 길작 도착 예상
                    </>
                  ) : (
                    <>
                      단건 계산 예정 시각(<strong>{formatDateTimeKST(route.targetReadyTimeMs)}</strong>)보다{' '}
                      <strong>{formatRoadDuration(Math.abs(route.marginMs))} 늦음</strong> (선출발/맞길작 조정 필요)
                    </>
                  )}
                </span>
              </span>
              {onApplyArrivalToSingleSiege && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onApplyArrivalToSingleSiege(route.estimatedFinishMs)}
                >
                  도착 시각으로 단건 계산 맞추기
                </button>
              )}
            </div>
          )}
        </div>
      </section>
  );

  if (isMapLocked) {
    return (
      <div className="workspace-grid" style={{ marginTop: 0 }}>
        <div>{roadCalculatorCard}</div>

        <aside className="stack">
          <section className="card card-locked">
            <div className="card-header" style={{ marginBottom: '10px' }}>
              <div>
                <h2 className="card-title">
                  <Lock size={17} color="var(--text-muted)" />
                  W2 시즌 지도
                  <span className="badge badge-muted">미개발 · 일시 잠금</span>
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const wuyang = mapMarkers.find(
                    (m) => m.id === 'mk-wuling-wuyang' || m.name === '무양'
                  );
                  setPreviewMapOpen(true);
                  if (wuyang) {
                    setSelectedMarkerId(wuyang.id);
                  }
                }}
              >
                <MapIcon size={14} className="icon-gold" />
                구현 예시 열기 (실측: 무양 46,49)
              </button>
            </div>
            <p className="muted-note" style={{ lineHeight: 1.65 }}>
              전 시즌 성지·관문·부두·지형 데이터 정비가 완료될 때까지 시각적 지도 화면은 잠시 잠금
              처리되었습니다. 위 <strong>[구현 예시 열기]</strong>를 누르면 방금 주신 실측 좌표(무양 46,49 등)가 지도 위에서 어떻게 동작하는지 미리 보실 수 있습니다.
            </p>
          </section>

          <section className="card">
            <div className="card-header" style={{ marginBottom: '10px' }}>
              <h2 className="card-title" style={{ fontSize: '15px' }}>
                <Compass size={16} color="var(--icon-gold)" />
                W2 좌표 · 길작 계산 기준
              </h2>
            </div>
            <div className="stack" style={{ gap: '8px', fontSize: '13px', color: 'var(--text-secondary)' }}>
              <div>
                • <strong>거리 계산</strong>: 8방향 대각선 이동 포함 최단 타일(
                <code>max(|ΔX|, |ΔY|)</code>)
              </div>
              <div>
                • <strong>주간 기본 속도</strong>: 이동 <code>8초</code> + 점령{' '}
                <code>3분(180초)</code> = <strong>188초/칸</strong>
              </div>
              <div>
                • <strong>야간 패널티 (02:00~09:00 KST)</strong>: 점령 시간{' '}
                <strong>×3배 (9분)</strong> 구간별 자동 합산
              </div>
              <div>
                • <strong>W2 좌표 범위</strong>: <code>1 ~ 1,500</code> (서{' '}
                <code>1,1</code> / 북 <code>1,1500</code> / 동 <code>1500,1500</code> / 남{' '}
                <code>1500,1</code>)
              </div>
            </div>
          </section>
        </aside>
      </div>
    );
  }

  return (
    <div className="map-planner-grid">
      {mapSection}
      {roadCalculatorCard}
    </div>
  );
}
