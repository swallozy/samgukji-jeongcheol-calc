import { DEFAULT_ROAD_TIMING, SEASON_META } from '@jeongcheol/core';

export const THEME_STORAGE_KEY = 'samgukji-w2-calc:theme:v1';
export const PRESETS_STORAGE_KEY = 'samgukji-w2-calc:presets:v1';
export const HISTORY_STORAGE_KEY = 'samgukji-w2-calc:history:v1';
export const DRAFT_STORAGE_KEY = 'samgukji-w2-calc:draft:v1';
export const LEGACY_V4_KEY = 'samgukji-w2-jeongcheol-calc:v4';
export const LEGACY_V3_KEY = 'samgukji-w2-jeongcheol-calc:v3';

export const BUILTIN_PRESETS = [
  {
    id: 'builtin-early-w2',
    name: 'W2 초반 세팅 (상한 3,000 · 기본 112/h)',
    builtin: true,
    note: '시즌 초기 보유 상한 3,000, 기본 생산량 112/시간 기준',
    snapshot: {
      allianceName: '우리 동맹',
      routeName: '초반 6·8렙 확보 루트',
      baseHourlyRate: 112,
      cap: 3000,
      anchorStock: 1000,
      boosts: [],
      singleTarget: {
        presetId: 'city-6',
        name: '',
        customBaseCost: '',
        extraCost: 0,
        isConnected: true,
        isEnemyZone: false,
        distanceCount: 1,
        customUnitPenalty: '',
      },
      events: [
        {
          id: 'tpl-early-1',
          presetId: 'city-6',
          name: '1차 6렙 성지',
          customBaseCost: '',
          extraCost: 0,
          isConnected: true,
          isEnemyZone: false,
          distanceCount: 1,
          customUnitPenalty: '',
          offsetHours: 2,
        },
        {
          id: 'tpl-early-2',
          presetId: 'city-8',
          name: '2차 8렙 성지',
          customBaseCost: '',
          extraCost: 0,
          isConnected: true,
          isEnemyZone: false,
          distanceCount: 1,
          customUnitPenalty: '',
          offsetHours: 8,
        },
      ],
    },
  },
  {
    id: 'builtin-mid-w2',
    name: 'W2 중반 풀생산 (상한 10,000 · 160/h)',
    builtin: true,
    note: '제철소 합산 최대 160/시간 및 상한 10,000 기준 공성 세팅',
    snapshot: {
      allianceName: '우리 동맹',
      routeName: '11렙 관문 + 15렙 거점',
      baseHourlyRate: SEASON_META.maxHourlyRate,
      cap: SEASON_META.defaultCap,
      anchorStock: 2500,
      boosts: [],
      singleTarget: {
        presetId: 'gate-11',
        name: '',
        customBaseCost: '',
        extraCost: 0,
        isConnected: true,
        isEnemyZone: false,
        distanceCount: 1,
        customUnitPenalty: '',
      },
      events: [
        {
          id: 'tpl-mid-1',
          presetId: 'gate-11',
          name: '1차 11렙 관문',
          customBaseCost: '',
          extraCost: 0,
          isConnected: true,
          isEnemyZone: false,
          distanceCount: 1,
          customUnitPenalty: '',
          offsetHours: 2,
        },
        {
          id: 'tpl-mid-2',
          presetId: 'city-15',
          name: '2차 15렙 성지',
          customBaseCost: '',
          extraCost: 0,
          isConnected: true,
          isEnemyZone: false,
          distanceCount: 1,
          customUnitPenalty: '',
          offsetHours: 14,
        },
      ],
    },
  },
];

function safeReadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeWriteJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadTheme() {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function saveTheme(theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme === 'light' ? 'light' : 'dark');
  } catch {
    // Ignore storage error
  }
}

export function loadUserPresets() {
  const list = safeReadJson(PRESETS_STORAGE_KEY, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item === 'object' && typeof item.id === 'string' && item.snapshot)
    .slice(0, 50);
}

export function saveUserPresets(presets) {
  safeWriteJson(PRESETS_STORAGE_KEY, Array.isArray(presets) ? presets.slice(0, 50) : []);
}

export function loadConsumptionHistory() {
  const list = safeReadJson(HISTORY_STORAGE_KEY, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item === 'object' && typeof item.id === 'string')
    .slice(0, 200);
}

export function saveConsumptionHistory(history) {
  safeWriteJson(HISTORY_STORAGE_KEY, Array.isArray(history) ? history.slice(0, 200) : []);
}

export function loadRecoverableDraft() {
  const draft = safeReadJson(DRAFT_STORAGE_KEY, null);
  if (draft && typeof draft === 'object' && draft.state) {
    return draft;
  }
  // 이전 버전(v4/v3)에 저장돼 있던 작업도 1회 복구 후보로 제공
  const legacy = safeReadJson(LEGACY_V4_KEY, null) || safeReadJson(LEGACY_V3_KEY, null);
  if (legacy && typeof legacy === 'object') {
    return {
      savedAtMs: Number(legacy.anchorTimeMs) || Date.now(),
      state: legacy,
      isLegacy: true,
    };
  }
  return null;
}

export function saveDraftState(state) {
  safeWriteJson(DRAFT_STORAGE_KEY, {
    savedAtMs: Date.now(),
    state,
  });
}

export function clearRecoverableDraft() {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    localStorage.removeItem(LEGACY_V4_KEY);
    localStorage.removeItem(LEGACY_V3_KEY);
  } catch {
    // Ignore
  }
}

/**
 * 현재 화면 상태(또는 프리셋 스냅샷)를 프리셋 저장용 경량 객체로 추출합니다.
 */
export function extractPresetSnapshot(state) {
  return {
    allianceName: String(state.allianceName || '우리 동맹').slice(0, 40),
    routeName: String(state.routeName || '오늘 공성 루트 A').slice(0, 60),
    baseHourlyRate: Number(state.baseHourlyRate) || SEASON_META.defaultHourlyRate,
    cap: Number(state.cap) || SEASON_META.defaultCap,
    anchorStock: Number(state.anchorStock) || 0,
    targetGoalAmount: Number(state.targetGoalAmount) || 6000,
    boosts: Array.isArray(state.boosts) ? state.boosts.slice(0, 30) : [],
    singleTarget: state.singleTarget ? { ...state.singleTarget } : undefined,
    events: Array.isArray(state.events) ? state.events.slice(0, 60) : [],
    roadPlan: state.roadPlan
      ? {
          start: { ...state.roadPlan.start },
          end: { ...state.roadPlan.end },
          waypoints: Array.isArray(state.roadPlan.waypoints)
            ? state.roadPlan.waypoints.slice(0, 30)
            : [],
          completedTiles: Number(state.roadPlan.completedTiles) || 0,
          moveSecondsPerTile:
            Number(state.roadPlan.moveSecondsPerTile) || DEFAULT_ROAD_TIMING.moveSecondsPerTile,
          occupySecondsPerTile:
            Number(state.roadPlan.occupySecondsPerTile) || DEFAULT_ROAD_TIMING.occupySecondsPerTile,
          pacingMode: state.roadPlan.pacingMode || 'sequential',
          customSecondsPerTile: Number(state.roadPlan.customSecondsPerTile) || 188,
          useLiveDeparture: state.roadPlan.useLiveDeparture !== false,
        }
      : undefined,
  };
}

/**
 * 프리셋(내장 템플릿 포함)을 현재 시각 기준 상태 객체로 변환합니다.
 */
export function materializePresetState(preset, freshState, nowMs = Date.now()) {
  const snap = preset?.snapshot || {};
  const roundedNow = Math.floor(nowMs / 60000) * 60000;
  const resolvedEvents = Array.isArray(snap.events)
    ? snap.events.map((ev, idx) => {
        const scheduledAt = Number.isFinite(Number(ev.scheduledAt))
          ? Math.max(roundedNow, Number(ev.scheduledAt))
          : roundedNow + (Number(ev.offsetHours) || (idx + 1) * 3) * 3600000;
        const { offsetHours, ...rest } = ev;
        return {
          ...rest,
          id: ev.id || `preset-ev-${Date.now()}-${idx}`,
          scheduledAt,
        };
      })
    : freshState.events;

  return {
    ...freshState,
    ...snap,
    anchorTimeMs: roundedNow,
    singleTargetTimeMs: roundedNow + 3 * 3600000,
    targetCheckTimeMs: roundedNow + 24 * 3600000,
    events: resolvedEvents,
    roadPlan: snap.roadPlan
      ? {
          ...freshState.roadPlan,
          ...snap.roadPlan,
          departureAtMs: roundedNow,
          lanes: 1,
          nightPenaltyEnabled: true,
        }
      : freshState.roadPlan,
  };
}
