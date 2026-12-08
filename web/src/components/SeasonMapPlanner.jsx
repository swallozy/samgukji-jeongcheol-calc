import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Camera,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Download,
  Eye,
  EyeOff,
  Flag,
  Layers,
  Lock,
  Map as MapIcon,
  MapPin,
  MapPinPlus,
  Minus,
  Moon,
  PenTool,
  Plus,
  RotateCcw,
  Route,
  Search,
  Swords,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  calculateRoadRoute,
  clampMapCoord,
  DEFAULT_ROAD_TIMING,
  findNearestW2Region,
  formatDateTimeKST,
  formatRoadDuration,
  MAP_MARKER_TYPES,
  parseMapMarkersText,
  ROAD_PACING_MODES,
  SEASON_META,
  SIEGE_TARGET_PRESETS,
  W2_REGIONS,
  W2_VERIFIED_MARKERS,
} from '@jeongcheol/core';
import { DateTimePicker } from './DateTimePicker.jsx';
import { HomographyCalibratorModal } from './HomographyCalibratorModal.jsx';
import { TacticalMapCanvas } from './TacticalMapCanvas.jsx';
import { renderRoadCardPng } from '../utils/exportCard.js';
import {
  deleteWarpedOverlayFromDb,
  listWarpedOverlaysFromDb,
  saveWarpedOverlayToDb,
} from '../utils/mapOverlayDb.js';
import { loadImageFromSrc } from '../utils/warpBake.js';

const CUSTOM_VECTORS_KEY = 'jeongcheol_w2_custom_vectors_v1';

function loadCustomVectors() {
  try {
    const raw = window.localStorage.getItem(CUSTOM_VECTORS_KEY);
    if (!raw) return { rivers: [], ridges: [], roads: [] };
    const parsed = JSON.parse(raw);
    return {
      rivers: Array.isArray(parsed?.rivers) ? parsed.rivers : [],
      ridges: Array.isArray(parsed?.ridges) ? parsed.ridges : [],
      roads: Array.isArray(parsed?.roads) ? parsed.roads : [],
    };
  } catch {
    return { rivers: [], ridges: [], roads: [] };
  }
}

const TOOL_MODES = [
  { id: 'end', label: '목표 찍기', color: '#f5c66b' },
  { id: 'start', label: '출발 찍기', color: '#34d399' },
  { id: 'waypoint', label: '우회 경유점', color: '#38bdf8' },
  { id: 'add-marker', label: '거점 기입 (+)', color: '#a78bfa' },
  { id: 'trace', label: '선 따기 (강·산·길)', color: '#7dd3fc' },
];

const MAP_CAMERA_PRESETS = [
  { id: 'w2-all', label: '전체 W2', cx: 750, cy: 750, pxPerTile: 0.45 },
  { id: 'wuling-all', label: '무릉 전체', cx: 215, cy: 165, pxPerTile: 2.2 },
  { id: 'wuyang-detail', label: '무양 지형 (3장 재현)', cx: 76, cy: 62, pxPerTile: 4.4 },
  { id: 'wuling-1to1', label: '무릉 1:1 (천릉성)', cx: 145, cy: 94, pxPerTile: 14 },
  { id: 'ferry-1to1', label: '부두 1:1 (무양↔진양)', cx: 120, cy: 26, pxPerTile: 9.5 },
  { id: 'taoyuan-1to1', label: '도원 나루터 1:1', cx: 332, cy: 190, pxPerTile: 16 },
];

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
  const [previewMapOpen, setPreviewMapOpen] = useState(false);
  const isMapLocked = mapLocked && !previewMapOpen;
  const [toolMode, setToolMode] = useState('end');
  const [camera, setCamera] = useState({ cx: 215, cy: 165, pxPerTile: 2.2 });
  const [jumpCoordText, setJumpCoordText] = useState('');
  const [showGrid, setShowGrid] = useState(true);
  const [showTerrainRef, setShowTerrainRef] = useState(false);
  const [showVectorOverlay, setShowVectorOverlay] = useState(true);
  const [showBuiltinVectors, setShowBuiltinVectors] = useState(true);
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

  // 4점 호모그래피 스샷 보정 레이어 & 직접 선 따기 벡터 상태
  const [calibratorOpen, setCalibratorOpen] = useState(false);
  const [warpedOverlays, setWarpedOverlays] = useState([]);
  const [showOverlayPanel, setShowOverlayPanel] = useState(false);
  const [customVectors, setCustomVectors] = useState(loadCustomVectors);
  const [traceDraft, setTraceDraft] = useState({ kind: 'river', points: [] });
  const [traceCopied, setTraceCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listWarpedOverlaysFromDb().then(async (rows) => {
      if (cancelled) return;
      const hydrated = [];
      for (const row of rows) {
        try {
          const image = await loadImageFromSrc(row.dataUrl);
          hydrated.push({ ...row, image });
        } catch {
          // ignore broken image rows
        }
      }
      if (!cancelled && hydrated.length > 0) {
        setWarpedOverlays(hydrated);
        setShowBuiltinVectors(false);
        return;
      }
      // IndexedDB에 사용자 보정본이 없으면 기본 내장 무릉 33장 참고 레이어를 비표시(필요 시 토글)로 등록
      // 기본 화면은 천하방주 스타일 2x2 추출 타일·벡터 지도로 깔끔하게 표시
      try {
        const base = import.meta.env.BASE_URL || '/';
        const builtinSrc = `${base}maps/w2-wuling-stitched.png`;
        const image = await loadImageFromSrc(builtinSrc);
        if (!cancelled) {
          setWarpedOverlays([
            {
              id: 'builtin-wuling-33',
              name: '무릉 1:1 실사 참고 (33장)',
              dataUrl: builtinSrc,
              image,
              minU: -14,
              maxU: 642.1538461538461,
              minV: -440,
              maxV: 525,
              centerX: 165,
              centerY: 185,
              spanU: 656,
              spanV: 965,
              visible: false,
              opacity: 0.72,
              createdAt: 0,
            },
          ]);
          setShowBuiltinVectors(true);
        }
      } catch {
        // ignore if static asset missing
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_VECTORS_KEY, JSON.stringify(customVectors));
    } catch {
      // ignore quota failure
    }
  }, [customVectors]);

  // 신규 거점 기입 / 일괄 가져오기 상태
  const [showMarkerPanel, setShowMarkerPanel] = useState(false);
  const [showBatchImport, setShowBatchImport] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [draftMarker, setDraftMarker] = useState({
    name: '',
    type: 'city',
    level: '11',
    x: 145,
    y: 94,
    note: '',
  });
  const [waypointDraft, setWaypointDraft] = useState({ x: '', y: '' });

  const patchPlan = (next) => onRoadPlanChange({ ...roadPlan, ...next });

  const handleJumpCoord = (e) => {
    e.preventDefault();
    const m = jumpCoordText.match(/(\d+)\s*[,\s]\s*(\d+)/);
    if (!m) return;
    const x = clampMapCoord(Number(m[1]), camera.cx);
    const y = clampMapCoord(Number(m[2]), camera.cy);
    setCamera((prev) => ({
      cx: x,
      cy: y,
      pxPerTile: Math.max(prev.pxPerTile, 14),
    }));
  };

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

  const applyCoordinatePick = (pt) => {
    if (toolMode === 'trace') {
      setTraceDraft((prev) => ({
        ...prev,
        points: [...prev.points, [pt.x, pt.y]],
      }));
    } else if (toolMode === 'start') {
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

  const handleApplyOverlayRecord = async (record) => {
    setWarpedOverlays((prev) => [...prev, record]);
    setShowOverlayPanel(true);
    setShowBuiltinVectors(false);
    const { image: _img, ...persistable } = record;
    await saveWarpedOverlayToDb(persistable);
    const maxSpan = Math.max(record.spanU || 180, record.spanV || 180);
    const fitPx = Math.max(2.2, Math.min(12, 620 / maxSpan));
    setCamera({ cx: record.centerX, cy: record.centerY, pxPerTile: fitPx });
  };

  const handleToggleOverlayVisible = async (id) => {
    let updatedRow = null;
    setWarpedOverlays((prev) =>
      prev.map((ov) => {
        if (ov.id !== id) return ov;
        updatedRow = { ...ov, visible: !ov.visible };
        return updatedRow;
      }),
    );
    if (updatedRow) {
      const { image: _img, ...persistable } = updatedRow;
      await saveWarpedOverlayToDb(persistable);
    }
  };

  const handleOverlayOpacity = async (id, opacity) => {
    let updatedRow = null;
    setWarpedOverlays((prev) =>
      prev.map((ov) => {
        if (ov.id !== id) return ov;
        updatedRow = { ...ov, opacity };
        return updatedRow;
      }),
    );
    if (updatedRow) {
      const { image: _img, ...persistable } = updatedRow;
      await saveWarpedOverlayToDb(persistable);
    }
  };

  const handleDeleteOverlay = async (id) => {
    setWarpedOverlays((prev) => prev.filter((ov) => ov.id !== id));
    await deleteWarpedOverlayFromDb(id);
  };

  const handleCommitTrace = () => {
    if (traceDraft.points.length < 2) return;
    const id = `custom-${traceDraft.kind}-${Date.now()}`;
    setCustomVectors((prev) => {
      if (traceDraft.kind === 'river') {
        return { ...prev, rivers: [...prev.rivers, { id, width: 2.5, points: traceDraft.points }] };
      }
      if (traceDraft.kind === 'ridge') {
        return { ...prev, ridges: [...prev.ridges, { id, points: traceDraft.points }] };
      }
      return { ...prev, roads: [...prev.roads, { id, points: traceDraft.points }] };
    });
    setTraceDraft((prev) => ({ ...prev, points: [] }));
  };

  const handleCopyCustomVectors = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(customVectors, null, 2));
      setTraceCopied(true);
      setTimeout(() => setTraceCopied(false), 1800);
    } catch {
      // ignore clipboard errors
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
              타일 격자
            </button>
            <button
              type="button"
              className={`chip ${showTerrainRef ? 'active' : ''}`}
              title="저배율 배경 지형 사진 참고 레이어 켜기/끄기"
              onClick={() => setShowTerrainRef((prev) => !prev)}
            >
              <Layers size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              지형 사진
            </button>
            <button
              type="button"
              className={`chip ${showVectorOverlay ? 'active' : ''}`}
              title="권역 경계선 표시"
              onClick={() => setShowVectorOverlay((prev) => !prev)}
            >
              권역 경계
            </button>
            <button
              type="button"
              className={`chip ${showBuiltinVectors ? 'active' : ''}`}
              title="임시 참고용 강줄기·산맥·흙길 선 켜기/끄기"
              onClick={() => setShowBuiltinVectors((prev) => !prev)}
            >
              참고 지형선
            </button>
            <button
              type="button"
              className="chip chip-calibrator"
              title="인게임 스샷에 기준점 4개를 찍어 1:1 격자 바닥에 정확히 펴서 얹기"
              onClick={() => setCalibratorOpen(true)}
            >
              <Camera size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              스샷 4점 보정
            </button>
            {warpedOverlays.length > 0 && (
              <button
                type="button"
                className={`chip ${showOverlayPanel ? 'active' : ''}`}
                onClick={() => setShowOverlayPanel((prev) => !prev)}
              >
                보정 스샷 ({warpedOverlays.length})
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
                  setCamera((prev) => ({
                    cx: reg.x,
                    cy: reg.y,
                    pxPerTile: Math.max(prev.pxPerTile, 2.2),
                  }));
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
                  setCamera((prev) => ({
                    cx: mk.x,
                    cy: mk.y,
                    pxPerTile: Math.max(prev.pxPerTile, 14),
                  }));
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

        {/* 빠른 시점(1:1 확대) · 좌표 이동 · 클릭 도구 · 줌 */}
        <div className="map-toolbar">
          <div className="chip-row">
            {MAP_CAMERA_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`chip ${
                  Math.abs(camera.cx - preset.cx) < 12 &&
                  Math.abs(camera.cy - preset.cy) < 12 &&
                  Math.abs(camera.pxPerTile - preset.pxPerTile) < 1.5
                    ? 'active'
                    : ''
                }`}
                onClick={() =>
                  setCamera({ cx: preset.cx, cy: preset.cy, pxPerTile: preset.pxPerTile })
                }
              >
                {preset.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleJumpCoord} style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
            <input
              type="text"
              className="input num"
              style={{ width: '108px', padding: '5px 8px', fontSize: '12px' }}
              placeholder="예: 145, 94"
              value={jumpCoordText}
              onChange={(e) => setJumpCoordText(e.target.value)}
            />
            <button type="submit" className="btn btn-sm" style={{ padding: '5px 9px' }}>
              좌표 이동
            </button>
          </form>
        </div>

        <div className="map-toolbar" style={{ marginTop: '-4px' }}>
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
              title="축소 (마우스 휠 지원)"
              disabled={camera.pxPerTile <= 0.45}
              onClick={() =>
                setCamera((prev) => ({
                  ...prev,
                  pxPerTile: Math.max(0.42, prev.pxPerTile / 1.4),
                }))
              }
            >
              <Minus size={13} />
            </button>
            <span className="muted-note num" style={{ minWidth: '72px', textAlign: 'center' }}>
              {camera.pxPerTile >= 10 ? '1:1 · ' : ''}
              {camera.pxPerTile.toFixed(1)}px/칸
            </span>
            <button
              type="button"
              className="dtp-nudge"
              title="확대 (마우스 휠 지원)"
              disabled={camera.pxPerTile >= 25}
              onClick={() =>
                setCamera((prev) => ({
                  ...prev,
                  pxPerTile: Math.min(26, prev.pxPerTile * 1.4),
                }))
              }
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              title="무릉 전체 보기"
              onClick={() => setCamera({ cx: 215, cy: 165, pxPerTile: 2.2 })}
            >
              <RotateCcw size={13} />
            </button>
          </div>
        </div>

        {/* 선 따기 (강 / 산맥 / 흙길) 보조 바 */}
        {toolMode === 'trace' && (
          <div className="trace-toolbar">
            <div className="chip-row">
              <span className="tiny muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <PenTool size={12} /> 지형선 직접 따기:
              </span>
              {[
                { id: 'river', label: '강줄기' },
                { id: 'ridge', label: '산맥 능선' },
                { id: 'road', label: '모래 흙길' },
              ].map((kind) => (
                <button
                  key={kind.id}
                  type="button"
                  className={`chip ${traceDraft.kind === kind.id ? 'active' : ''}`}
                  onClick={() => setTraceDraft((prev) => ({ ...prev, kind: kind.id }))}
                >
                  {kind.label}
                </button>
              ))}
            </div>
            <div className="chip-row">
              <span className="tiny muted num">찍은 점 {traceDraft.points.length}개</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={traceDraft.points.length === 0}
                onClick={() =>
                  setTraceDraft((prev) => ({ ...prev, points: prev.points.slice(0, -1) }))
                }
              >
                <Undo2 size={12} /> 점 되돌리기
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={traceDraft.points.length < 2}
                onClick={handleCommitTrace}
              >
                선 저장
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={traceDraft.points.length === 0}
                onClick={() => setTraceDraft((prev) => ({ ...prev, points: [] }))}
              >
                취소
              </button>
              {(customVectors.rivers.length > 0 ||
                customVectors.ridges.length > 0 ||
                customVectors.roads.length > 0) && (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleCopyCustomVectors}
                  >
                    {traceCopied ? <Check size={12} /> : <Copy size={12} />}
                    {traceCopied ? 'JSON 복사됨' : '좌표 JSON 복사'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-sm"
                    onClick={() => setCustomVectors({ rivers: [], ridges: [], roads: [] })}
                  >
                    따온 선 전체 삭제
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* 4점 보정된 1:1 스샷 레이어 관리 바 */}
        {showOverlayPanel && warpedOverlays.length > 0 && (
          <div className="overlay-manager-panel">
            {warpedOverlays.map((ov) => (
              <div key={ov.id} className="overlay-layer-row">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => handleToggleOverlayVisible(ov.id)}
                  title={ov.visible ? '숨기기' : '표시'}
                >
                  {ov.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                </button>
                <strong className="tiny" style={{ minWidth: 110 }}>
                  {ov.name}
                </strong>
                <label className="tiny muted">투명도</label>
                <input
                  type="range"
                  min={15}
                  max={100}
                  value={Math.round((ov.opacity ?? 0.78) * 100)}
                  onChange={(e) => handleOverlayOpacity(ov.id, Number(e.target.value) / 100)}
                />
                <span className="tiny muted num" style={{ width: 34 }}>
                  {Math.round((ov.opacity ?? 0.78) * 100)}%
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setCamera((prev) => ({
                      cx: ov.centerX,
                      cy: ov.centerY,
                      pxPerTile: Math.max(prev.pxPerTile, 4.5),
                    }))
                  }
                >
                  위치 이동
                </button>
                <button
                  type="button"
                  className="btn btn-danger-ghost btn-sm"
                  onClick={() => handleDeleteOverlay(ov.id)}
                  title="삭제"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* 2x Retina 고해상도 HTML5 Canvas 전술 지도 */}
        <TacticalMapCanvas
          camera={camera}
          onCameraChange={setCamera}
          markers={filteredMarkers}
          selectedMarkerId={selectedMarkerId}
          onSelectMarker={(mk) => setSelectedMarkerId(mk.id)}
          route={{ ...route, hasRoute: hasValidEndpoints }}
          toolMode={toolMode}
          showGrid={showGrid}
          showTerrainRef={showTerrainRef}
          showVectorOverlay={showVectorOverlay}
          showBuiltinVectors={showBuiltinVectors}
          warpedOverlays={warpedOverlays}
          customVectors={customVectors}
          traceDraft={toolMode === 'trace' ? traceDraft : null}
          onCanvasClickWorld={applyCoordinatePick}
          onHoverWorld={setHoverInfo}
        />

        {/* 지도 하단 실시간 좌표 + 지형 HUD */}
        <div className="map-hud num">
          <Compass size={13} color="#e5a93c" />
          {hoverInfo && hoverInfo.inBounds ? (
            <span>
              커서: <strong>({hoverInfo.x}, {hoverInfo.y})</strong> · {hoverInfo.region.name}
              {hoverInfo.terrain && (
                <>
                  {' '}·{' '}
                  <strong
                    style={{
                      color:
                        hoverInfo.terrain.code === 'mountain'
                          ? '#d6b48a'
                          : hoverInfo.terrain.code === 'river'
                          ? '#67e8f9'
                          : hoverInfo.terrain.code === 'city' || hoverInfo.terrain.code === 'pass'
                          ? '#f5c66b'
                          : '#6ee7b7',
                    }}
                  >
                    {hoverInfo.terrain.label}
                  </strong>
                </>
              )}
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
                <strong style={{ fontSize: '14.5px', color: 'var(--text-primary)' }}>{selectedMarker.name}</strong>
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
                  setCamera({ cx: 215, cy: 165, pxPerTile: 2.2 });
                  if (wuyang) {
                    setSelectedMarkerId(wuyang.id);
                  }
                }}
              >
                <MapIcon size={14} className="icon-gold" />
                구현 예시 열기 (무릉 1:1 고해상도 줌)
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
    <div className="map-planner-wide">
      {mapSection}
      {roadCalculatorCard}
      <HomographyCalibratorModal
        open={calibratorOpen}
        markers={mapMarkers}
        onClose={() => setCalibratorOpen(false)}
        onApplyOverlay={handleApplyOverlayRecord}
      />
    </div>
  );
}
