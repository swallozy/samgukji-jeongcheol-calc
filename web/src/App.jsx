import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Calculator,
  CalendarRange,
  Check,
  Link2,
  Lock,
  Moon,
  RotateCcw,
  Route,
  Shield,
  Sun,
} from 'lucide-react';
import {
  alignToTickGrid,
  buildRateSchedule,
  calculateSingleSiege,
  calculateStockAtTime,
  calculateTargetReach,
  computeAutoEtaSchedule,
  DEFAULT_ROAD_TIMING,
  findEarliestAffordableTime,
  LEVEL_BRACKET_PENALTIES,
  resolveLiveAnchorStock,
  SEASON_META,
  SIEGE_TARGET_PRESETS,
  simulateTimeline,
  W2_VERIFIED_MARKERS,
} from '@jeongcheol/core';
import { StatusPanel } from './components/StatusPanel.jsx';
import { IronworksPlanner } from './components/IronworksPlanner.jsx';
import { QuickCalculator } from './components/QuickCalculator.jsx';
import { TimelinePlanner } from './components/TimelinePlanner.jsx';
import { ShareSummaryCard } from './components/ShareSummaryCard.jsx';
import { ReferenceModal } from './components/ReferenceModal.jsx';
import { SeasonMapPlanner } from './components/SeasonMapPlanner.jsx';
import { PresetsHistoryPanel } from './components/PresetsHistoryPanel.jsx';
import { decodeShareState, encodeShareState } from './utils/shareLink.js';
import {
  BUILTIN_PRESETS,
  clearRecoverableDraft,
  extractPresetSnapshot,
  loadConsumptionHistory,
  loadRecoverableDraft,
  loadTheme,
  loadUserPresets,
  materializePresetState,
  saveConsumptionHistory,
  saveDraftState,
  saveTheme,
  saveUserPresets,
} from './utils/storage.js';

const STORAGE_KEY = 'samgukji-w2-jeongcheol-calc:v4';
const LEGACY_V3_KEY = 'samgukji-w2-jeongcheol-calc:v3';

function createDefaultRules() {
  return {
    presets: SIEGE_TARGET_PRESETS.map((item) => ({ ...item })),
    brackets: LEVEL_BRACKET_PENALTIES.map((item) => ({ ...item })),
    connectionRuleActive: true,
    allianceHasNoCities: false,
  };
}

function createInitialState(nowMs = Date.now()) {
  const roundedNow = Math.floor(nowMs / 60000) * 60000;
  return {
    allianceName: '우리 동맹',
    routeName: '오늘 공성 루트 A',
    activeTab: 'single',
    anchorStock: 1500,
    anchorTimeMs: roundedNow,
    autoSyncEnabled: true,
    tickIntervalMinutes: 5,
    baseHourlyRate: SEASON_META.defaultHourlyRate,
    cap: SEASON_META.defaultCap,
    targetGoalAmount: 6000,
    targetCheckTimeMs: roundedNow + 24 * 3600000,
    boosts: [],
    rules: createDefaultRules(),
    singleTarget: {
      presetId: 'city-11',
      name: '',
      customBaseCost: '',
      extraCost: 0,
      isConnected: true,
      isEnemyZone: false,
      distanceCount: 1,
      customUnitPenalty: '',
    },
    singleTargetTimeMs: roundedNow + 3 * 3600000,
    events: [
      {
        id: 'sample-1',
        presetId: 'city-8',
        name: '1차 8렙 공성지',
        customBaseCost: '',
        extraCost: 0,
        isConnected: true,
        isEnemyZone: false,
        distanceCount: 1,
        customUnitPenalty: '',
        scheduledAt: roundedNow + 2 * 3600000,
      },
      {
        id: 'sample-2',
        presetId: 'gate-11',
        name: '2차 11렙 관문 돌파',
        customBaseCost: '',
        extraCost: 0,
        isConnected: true,
        isEnemyZone: false,
        distanceCount: 1,
        customUnitPenalty: '',
        scheduledAt: roundedNow + 8 * 3600000,
      },
    ],
    roadPlan: {
      start: { x: 235, y: 582 },
      waypoints: [],
      end: { x: 740, y: 745 },
      completedTiles: 0,
      moveSecondsPerTile: DEFAULT_ROAD_TIMING.moveSecondsPerTile,
      occupySecondsPerTile: DEFAULT_ROAD_TIMING.occupySecondsPerTile,
      pacingMode: 'sequential',
      customSecondsPerTile:
        DEFAULT_ROAD_TIMING.moveSecondsPerTile + DEFAULT_ROAD_TIMING.occupySecondsPerTile,
      nightPenaltyEnabled: true,
      autoTerrainAvoidance: true,
      useLiveDeparture: true,
      departureAtMs: roundedNow,
      lanes: 1,
    },
    mapMarkers: W2_VERIFIED_MARKERS.map((m) => ({ ...m })),
  };
}

function sanitizeTargetPreset(target, presets, fallbackId) {
  if (!target || typeof target !== 'object') return target;
  if (presets.some((p) => p.id === target.presetId)) return target;

  const matchedByLevel =
    target.customLevel !== undefined && target.customLevel !== null && target.customLevel !== ''
      ? presets.find((p) => Number(p.level) === Number(target.customLevel))
      : null;

  return {
    ...target,
    presetId: matchedByLevel?.id ?? fallbackId,
  };
}

function normalizeLoadedState(parsed, fresh) {
  const nowMs = fresh.anchorTimeMs;
  const singleTargetTimeMs =
    Number.isFinite(parsed.singleTargetTimeMs) && parsed.singleTargetTimeMs >= nowMs
      ? parsed.singleTargetTimeMs
      : fresh.singleTargetTimeMs;
  const targetCheckTimeMs =
    Number.isFinite(parsed.targetCheckTimeMs) && parsed.targetCheckTimeMs >= nowMs
      ? parsed.targetCheckTimeMs
      : fresh.targetCheckTimeMs;

  const cleanedPresets = Array.isArray(parsed.rules?.presets)
    ? parsed.rules.presets.filter((p) => p && p.id !== 'custom')
    : null;
  const cleanedBrackets =
    Array.isArray(parsed.rules?.brackets) && parsed.rules.brackets.length > 0
      ? parsed.rules.brackets
      : fresh.rules.brackets;
  const normalizedRules = parsed.rules
    ? {
        ...fresh.rules,
        ...parsed.rules,
        connectionRuleActive: true,
        allianceHasNoCities: false,
        presets: cleanedPresets && cleanedPresets.length > 0 ? cleanedPresets : fresh.rules.presets,
        brackets: cleanedBrackets,
      }
    : fresh.rules;
  const fallbackPresetId =
    normalizedRules.presets.find((p) => p.id === 'city-11')?.id ??
    normalizedRules.presets[0]?.id ??
    'city-11';

  const normalizedEvents = Array.isArray(parsed.events)
    ? parsed.events
        .slice(0, 60)
        .map((ev) => sanitizeTargetPreset(ev, normalizedRules.presets, fallbackPresetId))
        .map((ev) =>
          ev && Number.isFinite(Number(ev.scheduledAt))
            ? ev
            : { ...ev, scheduledAt: nowMs + 2 * 3600000 }
        )
    : fresh.events;

  const normalizedSingleTarget = parsed.singleTarget
    ? sanitizeTargetPreset(
        { ...fresh.singleTarget, ...parsed.singleTarget },
        normalizedRules.presets,
        fallbackPresetId
      )
    : fresh.singleTarget;

  const safeCap = Number.isFinite(Number(parsed.cap))
    ? Math.min(100000, Math.max(1, Number(parsed.cap)))
    : fresh.cap;

  const rawStock = Number.isFinite(Number(parsed.anchorStock))
    ? Number(parsed.anchorStock)
    : Number.isFinite(Number(parsed.currentStock))
    ? Number(parsed.currentStock)
    : fresh.anchorStock;

  return {
    ...fresh,
    ...parsed,
    allianceName:
      typeof parsed.allianceName === 'string'
        ? parsed.allianceName.slice(0, 40)
        : fresh.allianceName,
    routeName:
      typeof parsed.routeName === 'string' ? parsed.routeName.slice(0, 60) : fresh.routeName,
    activeTab: ['single', 'timeline', 'map', 'presets'].includes(parsed.activeTab)
      ? parsed.activeTab
      : fresh.activeTab,
    baseHourlyRate: Number.isFinite(Number(parsed.baseHourlyRate))
      ? Math.min(SEASON_META.maxHourlyRate, Math.max(0, Number(parsed.baseHourlyRate)))
      : fresh.baseHourlyRate,
    cap: safeCap,
    targetGoalAmount: Number.isFinite(Number(parsed.targetGoalAmount))
      ? Math.min(safeCap, Math.max(1, Number(parsed.targetGoalAmount)))
      : fresh.targetGoalAmount,
    boosts: Array.isArray(parsed.boosts) ? parsed.boosts.slice(0, 30) : fresh.boosts,
    events: normalizedEvents,
    singleTarget: normalizedSingleTarget,
    anchorStock: Math.min(safeCap, Math.max(0, rawStock)),
    anchorTimeMs: Number.isFinite(Number(parsed.anchorTimeMs))
      ? Number(parsed.anchorTimeMs)
      : nowMs,
    autoSyncEnabled: parsed.autoSyncEnabled !== undefined ? Boolean(parsed.autoSyncEnabled) : true,
    tickIntervalMinutes:
      parsed.tickIntervalMinutes !== undefined && Number.isFinite(Number(parsed.tickIntervalMinutes))
        ? Math.min(60, Math.max(1, Number(parsed.tickIntervalMinutes)))
        : 5,
    singleTargetTimeMs,
    targetCheckTimeMs,
    rules: normalizedRules,
    roadPlan: parsed.roadPlan
      ? {
          ...fresh.roadPlan,
          ...parsed.roadPlan,
          lanes: 1,
          nightPenaltyEnabled: true,
          start: parsed.roadPlan.start
            ? { ...fresh.roadPlan.start, ...parsed.roadPlan.start }
            : fresh.roadPlan.start,
          end: parsed.roadPlan.end
            ? { ...fresh.roadPlan.end, ...parsed.roadPlan.end }
            : fresh.roadPlan.end,
          waypoints: Array.isArray(parsed.roadPlan.waypoints)
            ? parsed.roadPlan.waypoints.slice(0, 30)
            : fresh.roadPlan.waypoints,
        }
      : fresh.roadPlan,
    mapMarkers: (() => {
      if (!Array.isArray(parsed.mapMarkers)) return fresh.mapMarkers;
      const hasOnlyLegacyDefaults =
        parsed.mapMarkers.length <= 5 &&
        !parsed.mapMarkers.some((m) => m?.id === 'mk-wuling-wuyang') &&
        parsed.mapMarkers.every((m) => String(m?.id || '').startsWith('mk-'));
      if (!hasOnlyLegacyDefaults) return parsed.mapMarkers.slice(0, 200);
      const byId = new Map(parsed.mapMarkers.map((m) => [m.id, m]));
      return W2_VERIFIED_MARKERS.map((def) => {
        const prev = byId.get(def.id);
        return prev ? { ...def, owned: Boolean(prev.owned) } : { ...def };
      });
    })(),
  };
}

function loadInitialContext() {
  const fresh = createInitialState();

  try {
    const shareParam = new URLSearchParams(window.location.search).get('s');
    if (shareParam) {
      const decoded = decodeShareState(shareParam);
      if (decoded) {
        return {
          state: normalizeLoadedState(decoded, fresh),
          openedFromShare: true,
          recoverableDraft: null,
        };
      }
    }
  } catch {
    // Ignore malformed query string
  }

  // 공용 초기 홈 화면: 새로고침 시 항상 기본값으로 시작하고, 직전 미저장 작업만 1클릭 복구 후보로 보관
  return {
    state: fresh,
    openedFromShare: false,
    recoverableDraft: loadRecoverableDraft(),
  };
}

export function App() {
  const [initialContext] = useState(loadInitialContext);
  const [state, setState] = useState(initialContext.state);
  const [theme, setTheme] = useState(loadTheme);
  const [userPresets, setUserPresets] = useState(loadUserPresets);
  const [consumptionHistory, setConsumptionHistory] = useState(loadConsumptionHistory);
  const [showShareBanner, setShowShareBanner] = useState(initialContext.openedFromShare);
  const [recoverableDraft, setRecoverableDraft] = useState(initialContext.recoverableDraft);
  const [refOpen, setRefOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [savedSharePreset, setSavedSharePreset] = useState(false);
  const [liveNowMs, setLiveNowMs] = useState(() => Date.now());
  const hasUserModifiedRef = useRef(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'light' ? '#f4f6f9' : '#09090b');
    }
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveUserPresets(userPresets);
  }, [userPresets]);

  useEffect(() => {
    saveConsumptionHistory(consumptionHistory);
  }, [consumptionHistory]);

  // 1초마다 카운트다운 및 정산 시점 확인, 탭 복귀 시 즉시 동기화
  useEffect(() => {
    if (!state.autoSyncEnabled) return undefined;

    const tick = () => setLiveNowMs(Date.now());
    const timer = setInterval(tick, 1000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [state.autoSyncEnabled]);

  useEffect(() => {
    // 공유 링크 열람 중에는 사용자의 기존 미저장 초안을 덮어쓰지 않음
    if (initialContext.openedFromShare || !hasUserModifiedRef.current) return;
    saveDraftState(state);
  }, [state, initialContext.openedFromShare]);

  const liveAnchor = useMemo(
    () =>
      resolveLiveAnchorStock({
        anchorStock: state.anchorStock,
        anchorTimeMs: state.anchorTimeMs,
        nowMs: state.autoSyncEnabled ? liveNowMs : state.anchorTimeMs,
        baseHourlyRate: state.baseHourlyRate,
        cap: state.cap,
        boosts: state.boosts,
        tickIntervalMinutes: SEASON_META.tickIntervalMinutes,
        alignToClockGrid: true,
        gridOffsetMs: SEASON_META.tickGridOffsetMs,
      }),
    [
      state.anchorStock,
      state.anchorTimeMs,
      state.autoSyncEnabled,
      liveNowMs,
      state.baseHourlyRate,
      state.cap,
      state.boosts,
    ]
  );

  // 하위 시뮬레이션/PNG 카드는 분 단위로만 재계산해 1초 카운트다운 중 불필요한 캔버스 재렌더 방지
  const minuteSyncedNowMs = Math.floor(liveNowMs / 60000) * 60000;
  const effectiveBaseTimeMs = state.autoSyncEnabled ? minuteSyncedNowMs : state.anchorTimeMs;
  const effectiveTickBaseMs = state.autoSyncEnabled ? liveAnchor.evalTimeMs : state.anchorTimeMs;
  const effectiveExactStock = state.autoSyncEnabled
    ? liveAnchor.exactStock
    : Math.min(state.cap, Math.max(0, Number(state.anchorStock) || 0));
  const effectiveCurrentStock = state.autoSyncEnabled
    ? liveAnchor.currentStock
    : Math.min(state.cap, Math.floor(state.anchorStock));

  const updateState = (patch) => {
    hasUserModifiedRef.current = true;
    setState((prev) => ({ ...prev, ...patch }));
  };

  // 생산량/상한/제철소 변경 시 과거 누적분을 현재 시각 스냅샷으로 확정해 소급 왜곡 방지
  const updateWithSnapshot = (buildPatch) => {
    hasUserModifiedRef.current = true;
    const now = Date.now();
    setLiveNowMs(now);
    setState((prev) => {
      if (!prev.autoSyncEnabled) {
        return { ...prev, ...buildPatch(prev) };
      }
      const snapshot = resolveLiveAnchorStock({
        anchorStock: prev.anchorStock,
        anchorTimeMs: prev.anchorTimeMs,
        nowMs: now,
        baseHourlyRate: prev.baseHourlyRate,
        cap: prev.cap,
        boosts: prev.boosts,
        tickIntervalMinutes: SEASON_META.tickIntervalMinutes,
        alignToClockGrid: true,
        gridOffsetMs: SEASON_META.tickGridOffsetMs,
      });
      return {
        ...prev,
        anchorStock: snapshot.exactStock,
        anchorTimeMs: snapshot.evalTimeMs,
        ...buildPatch(prev),
      };
    });
  };

  const updateRulesPatch = (patch) =>
    setState((prev) => ({ ...prev, rules: { ...prev.rules, ...patch } }));

  const rateSchedule = useMemo(
    () => buildRateSchedule(state.boosts, effectiveTickBaseMs),
    [state.boosts, effectiveTickBaseMs]
  );

  const rawStartRate = Math.max(0, state.baseHourlyRate + rateSchedule.immediateBoost);
  const effectiveStartRate = Math.min(SEASON_META.maxHourlyRate, rawStartRate);

  const timeToCap = useMemo(
    () =>
      findEarliestAffordableTime({
        startMs: effectiveTickBaseMs,
        waitBaseMs: effectiveBaseTimeMs,
        initialStock: effectiveExactStock,
        initialRate: effectiveStartRate,
        initialRawRate: rawStartRate,
        maxHourlyRate: SEASON_META.maxHourlyRate,
        cap: state.cap,
        requiredCost: state.cap,
        scheduledChanges: rateSchedule.scheduledChanges,
        tickIntervalMinutes: SEASON_META.tickIntervalMinutes,
        gridOffsetMs: SEASON_META.tickGridOffsetMs,
      }),
    [
      effectiveTickBaseMs,
      effectiveBaseTimeMs,
      effectiveExactStock,
      effectiveStartRate,
      rawStartRate,
      state.cap,
      rateSchedule,
    ]
  );

  const targetReach = useMemo(
    () =>
      calculateTargetReach({
        currentStock: effectiveExactStock,
        baseHourlyRate: state.baseHourlyRate,
        cap: state.cap,
        baseTime: effectiveBaseTimeMs,
        tickBaseTime: effectiveTickBaseMs,
        targetAmount: state.targetGoalAmount ?? 6000,
        boosts: state.boosts,
        tickIntervalMinutes: SEASON_META.tickIntervalMinutes,
        gridOffsetMs: SEASON_META.tickGridOffsetMs,
      }),
    [
      effectiveExactStock,
      state.baseHourlyRate,
      state.cap,
      effectiveBaseTimeMs,
      effectiveTickBaseMs,
      state.targetGoalAmount,
      state.boosts,
    ]
  );

  const safeTargetCheckTimeMs = Math.max(
    effectiveBaseTimeMs,
    state.targetCheckTimeMs ?? effectiveBaseTimeMs + 24 * 3600000
  );

  const stockAtTime = useMemo(
    () =>
      calculateStockAtTime({
        currentStock: effectiveExactStock,
        baseHourlyRate: state.baseHourlyRate,
        cap: state.cap,
        baseTime: effectiveBaseTimeMs,
        tickBaseTime: effectiveTickBaseMs,
        targetTime: safeTargetCheckTimeMs,
        boosts: state.boosts,
        tickIntervalMinutes: SEASON_META.tickIntervalMinutes,
        gridOffsetMs: SEASON_META.tickGridOffsetMs,
      }),
    [
      effectiveExactStock,
      state.baseHourlyRate,
      state.cap,
      effectiveBaseTimeMs,
      effectiveTickBaseMs,
      safeTargetCheckTimeMs,
      state.boosts,
    ]
  );

  const safeSingleTargetTimeMs = Math.max(effectiveBaseTimeMs, state.singleTargetTimeMs);

  const singleResult = useMemo(
    () =>
      calculateSingleSiege({
        currentStock: effectiveExactStock,
        baseHourlyRate: state.baseHourlyRate,
        cap: state.cap,
        baseTime: effectiveBaseTimeMs,
        tickBaseTime: effectiveTickBaseMs,
        targetTime: safeSingleTargetTimeMs,
        target: state.singleTarget,
        boosts: state.boosts,
        rules: state.rules,
        tickIntervalMinutes: SEASON_META.tickIntervalMinutes,
        gridOffsetMs: SEASON_META.tickGridOffsetMs,
      }),
    [
      effectiveExactStock,
      state.baseHourlyRate,
      state.cap,
      effectiveBaseTimeMs,
      effectiveTickBaseMs,
      safeSingleTargetTimeMs,
      state.singleTarget,
      state.boosts,
      state.rules,
    ]
  );

  const simulation = useMemo(
    () =>
      simulateTimeline({
        currentStock: effectiveExactStock,
        baseHourlyRate: state.baseHourlyRate,
        cap: state.cap,
        baseTime: effectiveBaseTimeMs,
        tickBaseTime: effectiveTickBaseMs,
        events: state.events,
        boosts: state.boosts,
        rules: state.rules,
        tickIntervalMinutes: SEASON_META.tickIntervalMinutes,
        gridOffsetMs: SEASON_META.tickGridOffsetMs,
      }),
    [
      effectiveExactStock,
      state.baseHourlyRate,
      state.cap,
      effectiveBaseTimeMs,
      effectiveTickBaseMs,
      state.events,
      state.boosts,
      state.rules,
    ]
  );

  const handleCurrentStockChange = (nextStock) => {
    const now = Date.now();
    setLiveNowMs(now);
    updateState({
      anchorStock: nextStock,
      anchorTimeMs: state.autoSyncEnabled
        ? alignToTickGrid(now, SEASON_META.tickIntervalMinutes * 60000, SEASON_META.tickGridOffsetMs)
        : state.anchorTimeMs,
    });
  };

  const handleBaseTimeChange = (nextMs) => {
    updateState({
      autoSyncEnabled: false,
      anchorStock: effectiveCurrentStock,
      anchorTimeMs: nextMs,
    });
  };

  const handleToggleAutoSync = (enabled) => {
    const now = Date.now();
    setLiveNowMs(now);
    if (enabled) {
      updateState({
        autoSyncEnabled: true,
        anchorStock: effectiveCurrentStock,
        anchorTimeMs: alignToTickGrid(
          now,
          SEASON_META.tickIntervalMinutes * 60000,
          SEASON_META.tickGridOffsetMs
        ),
      });
    } else {
      updateState({
        autoSyncEnabled: false,
        anchorStock: liveAnchor.exactStock,
        anchorTimeMs: now,
      });
    }
  };

  const handleAddBoost = (boost) => {
    updateWithSnapshot((prev) => ({
      boosts: [
        ...prev.boosts,
        { ...boost, id: `boost-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
      ],
    }));
  };

  const handleUpdateBoost = (id, patch) => {
    updateWithSnapshot((prev) => ({
      boosts: prev.boosts.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };

  const handleRemoveBoost = (id) => {
    updateWithSnapshot((prev) => ({
      boosts: prev.boosts.filter((item) => item.id !== id),
    }));
  };

  const handleAddEvent = (ev) => {
    updateState({
      activeTab: 'timeline',
      events: [
        ...state.events,
        { ...ev, id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
      ],
    });
  };

  const handleUpdateEvent = (id, patch) => {
    updateState({
      events: state.events.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });
  };

  const handleMoveEvent = (id, direction) => {
    const orderedIds = simulation.steps.map((s) => s.id);
    const idx = orderedIds.indexOf(id);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= orderedIds.length) return;

    const eventMap = new Map(state.events.map((ev) => [ev.id, ev]));
    const reordered = orderedIds.map((itemId) => ({ ...eventMap.get(itemId) }));
    const aTime = reordered[idx].scheduledAt;
    const bTime = reordered[targetIdx].scheduledAt;

    reordered[idx].scheduledAt = bTime;
    reordered[targetIdx].scheduledAt = aTime;
    [reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]];

    updateState({ events: reordered });
  };

  const handleRemoveEvent = (id) => {
    updateState({
      events: state.events.filter((item) => item.id !== id),
    });
  };

  const handleAutoScheduleEta = () => {
    const orderedEvents = simulation.steps
      .map((s) => state.events.find((ev) => ev.id === s.id))
      .filter(Boolean);

    const { events: scheduledEvents } = computeAutoEtaSchedule({
      currentStock: effectiveExactStock,
      baseHourlyRate: state.baseHourlyRate,
      cap: state.cap,
      baseTime: effectiveBaseTimeMs,
      tickBaseTime: effectiveTickBaseMs,
      events: orderedEvents,
      boosts: state.boosts,
      rules: state.rules,
      tickIntervalMinutes: SEASON_META.tickIntervalMinutes,
      gridOffsetMs: SEASON_META.tickGridOffsetMs,
    });

    updateState({ events: scheduledEvents });
  };

  const handleLoadSample = () => {
    const base = effectiveBaseTimeMs;
    updateState({
      routeName: 'W2 남군 공성 루트',
      events: [
        {
          id: `sample-${Date.now()}-1`,
          presetId: 'city-8',
          name: '1차 8렙 공성지',
          customBaseCost: '',
          extraCost: 0,
          isConnected: true,
          isEnemyZone: false,
          distanceCount: 1,
          customUnitPenalty: '',
          scheduledAt: base + 2 * 3600000,
        },
        {
          id: `sample-${Date.now()}-2`,
          presetId: 'gate-11',
          name: '2차 11렙 관문',
          customBaseCost: '',
          extraCost: 0,
          isConnected: true,
          isEnemyZone: false,
          distanceCount: 1,
          customUnitPenalty: '',
          scheduledAt: base + 10 * 3600000,
        },
        {
          id: `sample-${Date.now()}-3`,
          presetId: 'city-16',
          name: '3차 16렙 무연결 적진',
          customBaseCost: '',
          extraCost: 0,
          isConnected: false,
          isEnemyZone: true,
          distanceCount: 1,
          customUnitPenalty: '',
          scheduledAt: base + 75 * 3600000,
        },
      ],
    });
  };

  const handleCopyShareLink = async () => {
    const encoded = encodeShareState(state);
    const url = `${window.location.origin}${window.location.pathname}?s=${encoded}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleResetAll = () => {
    const now = Date.now();
    hasUserModifiedRef.current = false;
    clearRecoverableDraft();
    setRecoverableDraft(null);
    setLiveNowMs(now);
    setShowShareBanner(false);
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    setState(createInitialState(now));
  };

  const handleSortEventsByTime = () => {
    updateState({
      events: [...state.events].sort((a, b) => Number(a.scheduledAt) - Number(b.scheduledAt)),
    });
  };

  const handleRecordConsumption = ({
    targetLabel,
    totalCost,
    note = '',
    deductFromStock = true,
    source = '단건 공성',
  }) => {
    const now = Date.now();
    const cost = Math.max(0, Math.floor(Number(totalCost) || 0));
    const stockBefore = effectiveCurrentStock;
    const stockAfter = deductFromStock ? Math.max(0, stockBefore - cost) : stockBefore;

    const entry = {
      id: `hist-${now}-${Math.random().toString(36).slice(2, 6)}`,
      executedAtMs: now,
      allianceName: state.allianceName || '우리 동맹',
      targetLabel: targetLabel || '공성 주둔지',
      totalCost: cost,
      stockBefore,
      stockAfter,
      note,
      source,
    };
    setConsumptionHistory((prev) => [entry, ...prev].slice(0, 200));

    if (deductFromStock) {
      hasUserModifiedRef.current = true;
      setLiveNowMs(now);
      setState((prev) => ({
        ...prev,
        anchorStock: stockAfter,
        anchorTimeMs: prev.autoSyncEnabled
          ? alignToTickGrid(now, SEASON_META.tickIntervalMinutes * 60000, SEASON_META.tickGridOffsetMs)
          : now,
      }));
    }
  };

  const handleRecordStepConsumption = (step) => {
    handleRecordConsumption({
      targetLabel: step.cost.presetLabel,
      totalCost: step.cost.totalCost,
      note: step.cost.isConnected
        ? step.cost.isEnemyZone
          ? '관로 연결 · 타 진영 +50%'
          : '관로 연결'
        : `관로 미연결 ${step.cost.distanceCount}칸${step.cost.isEnemyZone ? ' · 타 진영 +50%' : ''}`,
      deductFromStock: true,
      source: '연쇄 일정',
    });
    updateState({
      events: state.events.filter((ev) => ev.id !== step.id),
    });
  };

  const handleSaveCurrentAsPreset = (name) => {
    const created = {
      id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: String(name || '저장된 세팅').slice(0, 60),
      builtin: false,
      savedAtMs: Date.now(),
      snapshot: extractPresetSnapshot(state),
    };
    setUserPresets((prev) => [created, ...prev].slice(0, 50));
  };

  const handleApplyPreset = (preset) => {
    const now = Date.now();
    hasUserModifiedRef.current = true;
    setLiveNowMs(now);
    setShowShareBanner(false);
    setRecoverableDraft(null);
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    const materialized = materializePresetState(preset, createInitialState(now), now);
    setState(normalizeLoadedState({ ...materialized, activeTab: 'single' }, createInitialState(now)));
  };

  const handleCopyPresetLink = async (preset) => {
    const now = Date.now();
    const materialized = materializePresetState(preset, createInitialState(now), now);
    const encoded = encodeShareState(materialized);
    const url = `${window.location.origin}${window.location.pathname}?s=${encoded}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
  };

  const handleImportPresetsJson = (parsed) => {
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.presets)) {
      return { ok: false, error: 'presets 배열을 포함한 올바른 백업 JSON이 아닙니다.' };
    }
    const validPresets = parsed.presets
      .filter((p) => p && typeof p.name === 'string' && p.snapshot && !p.builtin)
      .slice(0, 30)
      .map((p, idx) => ({
        ...p,
        id: `imported-${Date.now()}-${idx}`,
        builtin: false,
        savedAtMs: Number(p.savedAtMs) || Date.now(),
      }));
    if (validPresets.length === 0) {
      return { ok: false, error: '가져올 사용자 프리셋 항목이 없습니다.' };
    }
    setUserPresets((prev) => [...validPresets, ...prev].slice(0, 50));
    if (Array.isArray(parsed.history)) {
      const validHistory = parsed.history
        .filter((h) => h && typeof h.targetLabel === 'string' && Number.isFinite(Number(h.totalCost)))
        .slice(0, 100);
      if (validHistory.length > 0) {
        setConsumptionHistory((prev) => [...validHistory, ...prev].slice(0, 200));
      }
    }
    return { ok: true };
  };

  const handleRestoreDraft = () => {
    if (!recoverableDraft?.state) return;
    const now = Date.now();
    hasUserModifiedRef.current = true;
    setLiveNowMs(now);
    setState(normalizeLoadedState(recoverableDraft.state, createInitialState(now)));
    setRecoverableDraft(null);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="season-badges">
            <span className="badge badge-gold">
              <Shield size={12} /> {SEASON_META.name}
            </span>
            <span className="badge badge-muted">동맹 공성 주둔지 정철 계산기</span>
          </div>
          <h1 className="brand-title">삼국지: 천하결전 정철 계산기</h1>
        </div>

        <div className="topbar-actions">
          <label className="alliance-input-wrap" title="공지 요약에 표시될 동맹 이름">
            <span>동맹명</span>
            <input
              type="text"
              value={state.allianceName}
              onChange={(e) => updateState({ allianceName: e.target.value })}
              placeholder="우리 동맹"
            />
          </label>
          <button type="button" className="btn btn-gold" onClick={handleCopyShareLink}>
            {copiedLink ? <Check size={15} /> : <Link2 size={15} />}
            {copiedLink ? '공유 링크 복사됨!' : '상태 링크 복사'}
          </button>
          <button type="button" className="btn" onClick={() => setRefOpen(true)}>
            <BookOpen size={15} />
            W2 기준표 · 편집
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            title={theme === 'dark' ? '화이트(라이트) 모드로 전환' : '다크 모드로 전환'}
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            {theme === 'dark' ? '라이트' : '다크'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleResetAll}>
            <RotateCcw size={15} />
            초기화
          </button>
        </div>
      </header>

      {showShareBanner && (
        <div className="shared-banner">
          <span>
            🔗 <strong>공유된 화면 세팅</strong>을 보고 있습니다. 기존에 저장된 프리셋과 소모 이력은 안전하게 분리되어 유지됩니다.
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <button
              type="button"
              className="btn btn-gold btn-sm"
              onClick={() => {
                handleSaveCurrentAsPreset(`${state.allianceName || '공유'} · ${state.routeName || '세팅'}`);
                setSavedSharePreset(true);
                setTimeout(() => setSavedSharePreset(false), 1800);
              }}
            >
              {savedSharePreset ? <Check size={14} /> : <Bookmark size={14} />}
              {savedSharePreset ? '프리셋에 저장됨!' : '내 프리셋으로 저장'}
            </button>
            <button type="button" className="btn btn-sm" onClick={handleResetAll}>
              공용 기본 홈으로
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setShowShareBanner(false);
                window.history.replaceState({}, '', window.location.pathname);
              }}
            >
              계속 보기
            </button>
          </div>
        </div>
      )}

      {!showShareBanner && recoverableDraft && (
        <div className="shared-banner">
          <span>
            💾 직전 브라우저 세션에서 수정하던 미저장 작업이 있습니다. (현재는 공용 기본값으로 시작됨)
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <button type="button" className="btn btn-gold btn-sm" onClick={handleRestoreDraft}>
              직전 작업 불러오기
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                clearRecoverableDraft();
                setRecoverableDraft(null);
              }}
            >
              무시하고 지우기
            </button>
          </div>
        </div>
      )}

      <div className="stack">
        <StatusPanel
          allianceName={state.allianceName}
          baseTimeMs={effectiveBaseTimeMs}
          anchorTimeMs={state.anchorTimeMs}
          anchorStock={state.anchorStock}
          autoSyncEnabled={state.autoSyncEnabled}
          onToggleAutoSync={handleToggleAutoSync}
          liveAnchor={liveAnchor}
          accumulatedGain={state.autoSyncEnabled ? liveAnchor.accumulatedGain : 0}
          onBaseTimeChange={handleBaseTimeChange}
          currentStock={effectiveCurrentStock}
          onCurrentStockChange={handleCurrentStockChange}
          baseHourlyRate={state.baseHourlyRate}
          onBaseHourlyRateChange={(baseHourlyRate) =>
            updateWithSnapshot(() => ({
              baseHourlyRate: Math.min(
                SEASON_META.maxHourlyRate,
                Math.max(0, Number(baseHourlyRate) || 0)
              ),
            }))
          }
          effectiveStartRate={effectiveStartRate}
          rawStartRate={rawStartRate}
          maxHourlyRate={SEASON_META.maxHourlyRate}
          cap={state.cap}
          onCapChange={(cap) => updateWithSnapshot(() => ({ cap }))}
          timeToCap={timeToCap}
          targetGoalAmount={state.targetGoalAmount ?? 6000}
          onTargetGoalAmountChange={(targetGoalAmount) => updateState({ targetGoalAmount })}
          targetReach={targetReach}
          targetCheckTimeMs={safeTargetCheckTimeMs}
          onTargetCheckTimeChange={(targetCheckTimeMs) =>
            updateState({ targetCheckTimeMs: Math.max(effectiveBaseTimeMs, targetCheckTimeMs) })
          }
          stockAtTime={stockAtTime}
        />

        <IronworksPlanner
          boosts={state.boosts}
          baseTimeMs={effectiveBaseTimeMs}
          baseHourlyRate={state.baseHourlyRate}
          effectiveStartRate={effectiveStartRate}
          rawStartRate={rawStartRate}
          maxHourlyRate={SEASON_META.maxHourlyRate}
          onAddBoost={handleAddBoost}
          onUpdateBoost={handleUpdateBoost}
          onRemoveBoost={handleRemoveBoost}
        />
      </div>

      <div
        style={{
          marginTop: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div className="tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={state.activeTab === 'single'}
            className={`tab-btn ${state.activeTab === 'single' ? 'active' : ''}`}
            onClick={() => updateState({ activeTab: 'single' })}
          >
            <Calculator size={16} />
            단건 공성 계산
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={state.activeTab === 'timeline'}
            className={`tab-btn ${state.activeTab === 'timeline' ? 'active' : ''}`}
            onClick={() => updateState({ activeTab: 'timeline' })}
          >
            <CalendarRange size={16} />
            연쇄 공성 타임라인 ({simulation.steps.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={state.activeTab === 'map'}
            className={`tab-btn ${state.activeTab === 'map' ? 'active' : ''}`}
            onClick={() => updateState({ activeTab: 'map' })}
          >
            <Route size={16} />
            길작 · 도착 시간 계산
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={state.activeTab === 'presets'}
            className={`tab-btn ${state.activeTab === 'presets' ? 'active' : ''}`}
            onClick={() => updateState({ activeTab: 'presets' })}
          >
            <Bookmark size={16} />
            이력 · 프리셋 ({consumptionHistory.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-disabled="true"
            disabled
            className="tab-btn"
            title="W2 시즌 지도는 전체 지형·거점 데이터 정비 후 열릴 예정입니다 (현재 미개발 잠금)"
            style={{ opacity: 0.55, cursor: 'not-allowed' }}
          >
            <Lock size={14} />
            W2 시즌 지도
            <span className="badge badge-muted" style={{ fontSize: '10.5px', padding: '1px 6px' }}>
              미개발
            </span>
          </button>
        </div>
      </div>

      {state.activeTab === 'map' ? (
        <div style={{ marginTop: '16px' }}>
          <SeasonMapPlanner
            mapLocked
            theme={theme}
            allianceName={state.allianceName}
            baseTimeMs={effectiveBaseTimeMs}
            roadPlan={state.roadPlan}
            onRoadPlanChange={(roadPlan) => updateState({ roadPlan })}
            mapMarkers={state.mapMarkers}
            onMapMarkersChange={(mapMarkers) => updateState({ mapMarkers })}
            singleResult={singleResult}
            onApplyArrivalToSingleSiege={(arrivalMs) =>
              updateState({
                activeTab: 'single',
                singleTargetTimeMs: Math.max(
                  effectiveBaseTimeMs,
                  Math.ceil(arrivalMs / 60000) * 60000
                ),
              })
            }
            onApplyMarkerToSiege={({ presetId, name }) =>
              updateState({
                activeTab: 'single',
                singleTarget: {
                  ...state.singleTarget,
                  presetId,
                  name,
                  customBaseCost: '',
                },
              })
            }
          />
        </div>
      ) : state.activeTab === 'presets' ? (
        <div style={{ marginTop: '16px' }}>
          <PresetsHistoryPanel
            currentState={state}
            builtinPresets={BUILTIN_PRESETS}
            userPresets={userPresets}
            onSaveCurrentAsPreset={handleSaveCurrentAsPreset}
            onApplyPreset={handleApplyPreset}
            onDeletePreset={(id) =>
              setUserPresets((prev) => prev.filter((item) => item.id !== id))
            }
            onCopyPresetLink={handleCopyPresetLink}
            onImportPresetsJson={handleImportPresetsJson}
            history={consumptionHistory}
            onAddManualHistory={handleRecordConsumption}
            onRemoveHistoryItem={(id) =>
              setConsumptionHistory((prev) => prev.filter((item) => item.id !== id))
            }
            onClearHistory={() => setConsumptionHistory([])}
          />
        </div>
      ) : (
        <main className="workspace-grid">
          <div>
            {state.activeTab === 'single' ? (
              <QuickCalculator
                baseTimeMs={effectiveBaseTimeMs}
                cap={state.cap}
                rules={state.rules}
                target={state.singleTarget}
                onTargetChange={(singleTarget) => updateState({ singleTarget })}
                targetTimeMs={safeSingleTargetTimeMs}
                onTargetTimeChange={(singleTargetTimeMs) =>
                  updateState({ singleTargetTimeMs: Math.max(effectiveBaseTimeMs, singleTargetTimeMs) })
                }
                result={singleResult}
                onAddToTimeline={handleAddEvent}
                onRecordConsumption={handleRecordConsumption}
              />
            ) : (
              <TimelinePlanner
                baseTimeMs={effectiveBaseTimeMs}
                routeName={state.routeName}
                onRouteNameChange={(routeName) => updateState({ routeName })}
                events={state.events}
                simulation={simulation}
                rules={state.rules}
                onAddEvent={handleAddEvent}
                onUpdateEvent={handleUpdateEvent}
                onMoveEvent={handleMoveEvent}
                onRemoveEvent={handleRemoveEvent}
                onAutoScheduleEta={handleAutoScheduleEta}
                onSortEventsByTime={handleSortEventsByTime}
                onRecordStepConsumption={handleRecordStepConsumption}
                onLoadSample={handleLoadSample}
                onClearAll={() => updateState({ events: [] })}
              />
            )}
          </div>

          <ShareSummaryCard
            theme={theme}
            activeTab={state.activeTab}
            allianceName={state.allianceName}
            routeName={state.routeName}
            baseTimeMs={effectiveBaseTimeMs}
            currentStock={effectiveCurrentStock}
            cap={state.cap}
            singleResult={singleResult}
            simulation={simulation}
          />
        </main>
      )}

      <ReferenceModal
        open={refOpen}
        onClose={() => setRefOpen(false)}
        rules={state.rules}
        onUpdateRules={(rules) => updateState({ rules })}
        onResetRules={() => updateState({ rules: createDefaultRules() })}
      />
    </div>
  );
}

export default App;
