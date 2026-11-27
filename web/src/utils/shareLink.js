/**
 * DB 없이 URL 쿼리 파라미터(?s=...)로 동맹 계산기 상태와 앵커 시각을 공유하기 위한 인코더/디코더
 */
import {
  DEFAULT_ROAD_TIMING,
  LEVEL_BRACKET_PENALTIES,
  SEASON_META,
  SIEGE_TARGET_PRESETS,
  W2_VERIFIED_MARKERS,
} from '@jeongcheol/core';

function markersMatchDefault(markers) {
  if (!Array.isArray(markers) || markers.length !== W2_VERIFIED_MARKERS.length) return false;
  return markers.every((m, idx) => {
    const def = W2_VERIFIED_MARKERS[idx];
    return (
      m &&
      m.name === def.name &&
      m.type === def.type &&
      (m.level ?? null) === (def.level ?? null) &&
      Number(m.x) === Number(def.x) &&
      Number(m.y) === Number(def.y) &&
      !m.owned
    );
  });
}

function presetsMatchDefault(presets) {
  if (!Array.isArray(presets) || presets.length !== SIEGE_TARGET_PRESETS.length) return false;
  return presets.every((p, idx) => {
    const def = SIEGE_TARGET_PRESETS[idx];
    return (
      p &&
      p.id === def.id &&
      p.label === def.label &&
      p.category === def.category &&
      (p.level ?? null) === (def.level ?? null) &&
      Number(p.baseCost) === Number(def.baseCost)
    );
  });
}

function bracketsMatchDefault(brackets) {
  if (!Array.isArray(brackets) || brackets.length !== LEVEL_BRACKET_PENALTIES.length) return false;
  return brackets.every((b, idx) => {
    const def = LEVEL_BRACKET_PENALTIES[idx];
    return (
      b &&
      b.id === def.id &&
      Number(b.minLevel) === Number(def.minLevel) &&
      Number(b.maxLevel) === Number(def.maxLevel) &&
      Number(b.penalty) === Number(def.penalty)
    );
  });
}

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeShareState(state) {
  const compactRules = {
    connectionRuleActive: state.rules?.connectionRuleActive ?? true,
    allianceHasNoCities: state.rules?.allianceHasNoCities ?? false,
  };
  if (state.rules?.presets && !presetsMatchDefault(state.rules.presets)) {
    compactRules.presets = state.rules.presets;
  }
  if (state.rules?.brackets && !bracketsMatchDefault(state.rules.brackets)) {
    compactRules.brackets = state.rules.brackets;
  }

  const compact = {
    v: 1,
    an: state.allianceName,
    rn: state.routeName,
    tab: state.activeTab,
    as: state.anchorStock,
    at: state.anchorTimeMs,
    sync: state.autoSyncEnabled,
    hr: state.baseHourlyRate,
    cap: state.cap,
    tg: state.targetGoalAmount,
    tc: state.targetCheckTimeMs,
    b: state.boosts,
    r: compactRules,
    st: state.singleTarget,
    stt: state.singleTargetTimeMs,
    ev: state.events,
  };
  if (state.roadPlan) {
    compact.rp = {
      s: [state.roadPlan.start?.x ?? 235, state.roadPlan.start?.y ?? 582],
      e: [state.roadPlan.end?.x ?? 740, state.roadPlan.end?.y ?? 745],
      w: Array.isArray(state.roadPlan.waypoints)
        ? state.roadPlan.waypoints.map((pt) => [pt.x, pt.y])
        : [],
      c: state.roadPlan.completedTiles || 0,
      m: state.roadPlan.moveSecondsPerTile ?? DEFAULT_ROAD_TIMING.moveSecondsPerTile,
      o: state.roadPlan.occupySecondsPerTile ?? DEFAULT_ROAD_TIMING.occupySecondsPerTile,
      pm: state.roadPlan.pacingMode || 'sequential',
      cs: state.roadPlan.customSecondsPerTile ?? 188,
      l: state.roadPlan.lanes || 1,
      np: state.roadPlan.nightPenaltyEnabled !== false,
      ata: state.roadPlan.autoTerrainAvoidance !== false,
      uld: state.roadPlan.useLiveDeparture !== false,
      da: state.roadPlan.departureAtMs ?? null,
    };
  }
  if (Array.isArray(state.mapMarkers) && !markersMatchDefault(state.mapMarkers)) {
    compact.mm = state.mapMarkers.map((mk) => ({
      n: mk.name,
      t: mk.type,
      lv: mk.level ?? null,
      x: mk.x,
      y: mk.y,
      ow: mk.owned ? 1 : 0,
      nt: mk.note || '',
    }));
  }
  if (
    state.tickIntervalMinutes !== undefined &&
    state.tickIntervalMinutes !== (SEASON_META.tickIntervalMinutes ?? 5)
  ) {
    compact.ti = state.tickIntervalMinutes;
  }
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  return toBase64Url(bytes);
}

export function decodeShareState(encoded) {
  if (!encoded || typeof encoded !== 'string') return null;
  try {
    const bytes = fromBase64Url(encoded.trim());
    const json = new TextDecoder().decode(bytes);
    const data = JSON.parse(json);
    if (!data || data.v !== 1) return null;

    const roadPlan =
      data.rp && typeof data.rp === 'object'
        ? {
            start: Array.isArray(data.rp.s)
              ? { x: Number(data.rp.s[0]), y: Number(data.rp.s[1]) }
              : undefined,
            end: Array.isArray(data.rp.e)
              ? { x: Number(data.rp.e[0]), y: Number(data.rp.e[1]) }
              : undefined,
            waypoints: Array.isArray(data.rp.w)
              ? data.rp.w.map((pt) => ({ x: Number(pt[0]), y: Number(pt[1]) }))
              : undefined,
            completedTiles: data.rp.c,
            moveSecondsPerTile: data.rp.m,
            occupySecondsPerTile: data.rp.o,
            pacingMode: data.rp.pm,
            customSecondsPerTile: data.rp.cs,
            lanes: data.rp.l,
            nightPenaltyEnabled: data.rp.np !== undefined ? Boolean(data.rp.np) : true,
            autoTerrainAvoidance: data.rp.ata !== undefined ? Boolean(data.rp.ata) : true,
            useLiveDeparture: data.rp.uld !== undefined ? Boolean(data.rp.uld) : true,
            departureAtMs: data.rp.da ?? undefined,
          }
        : undefined;

    const mapMarkers = Array.isArray(data.mm)
      ? data.mm.map((m, idx) => ({
          id: `mk-shared-${idx}`,
          name: m.n || `거점 ${idx + 1}`,
          type: m.t || 'city',
          level: m.lv ?? null,
          x: Number(m.x) || 740,
          y: Number(m.y) || 745,
          owned: Boolean(m.ow),
          note: m.nt || '',
          verified: false,
        }))
      : undefined;

    return {
      allianceName: data.an,
      routeName: data.rn,
      activeTab: data.tab,
      anchorStock: data.as,
      anchorTimeMs: data.at,
      autoSyncEnabled: data.sync,
      tickIntervalMinutes: data.ti,
      baseHourlyRate: data.hr,
      cap: data.cap,
      targetGoalAmount: data.tg,
      targetCheckTimeMs: data.tc,
      boosts: Array.isArray(data.b) ? data.b : undefined,
      rules: data.r,
      singleTarget: data.st,
      singleTargetTimeMs: data.stt,
      events: Array.isArray(data.ev) ? data.ev : undefined,
      roadPlan,
      mapMarkers,
    };
  } catch {
    return null;
  }
}
