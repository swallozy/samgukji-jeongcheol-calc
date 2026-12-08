/**
 * DB 없이 URL 쿼리 파라미터(?s=...)로 동맹 계산기 상태와 앵커 시각을 공유하기 위한 인코더/디코더
 * - v2('z.' 접두사): 동기식 LZW 압축 + Base64Url로 공유 URL 길이 축소
 * - v1(무접두사): 기존 공유 링크 하위 호환 디코딩 지원
 */
import {
  LEVEL_BRACKET_PENALTIES,
  SEASON_META,
  SIEGE_TARGET_PRESETS,
} from '@jeongcheol/core';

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

/**
 * 바이트 배열용 동기식 LZW 압축 (12비트 코드 패킹 -> Base64Url)
 */
function lzwCompressBytes(inputBytes) {
  const dict = new Map();
  for (let i = 0; i < 256; i += 1) {
    dict.set(String.fromCharCode(i), i);
  }
  let nextCode = 256;
  let w = '';
  const codes = [];

  for (let i = 0; i < inputBytes.length; i += 1) {
    const ch = String.fromCharCode(inputBytes[i]);
    const wc = w + ch;
    if (dict.has(wc)) {
      w = wc;
    } else {
      codes.push(dict.get(w));
      if (nextCode < 4096) {
        dict.set(wc, nextCode);
        nextCode += 1;
      }
      w = ch;
    }
  }
  if (w !== '') codes.push(dict.get(w));

  const packed = [];
  for (let i = 0; i < codes.length; i += 2) {
    const a = codes[i];
    if (i + 1 < codes.length) {
      const b = codes[i + 1];
      packed.push((a >> 4) & 0xff, ((a & 0x0f) << 4) | ((b >> 8) & 0x0f), b & 0xff);
    } else {
      packed.push((a >> 4) & 0xff, (a & 0x0f) << 4);
    }
  }
  return new Uint8Array(packed);
}

function lzwDecompressBytes(packedBytes) {
  const codes = [];
  for (let i = 0; i < packedBytes.length; i += 3) {
    if (i + 2 < packedBytes.length) {
      const b0 = packedBytes[i];
      const b1 = packedBytes[i + 1];
      const b2 = packedBytes[i + 2];
      codes.push((b0 << 4) | (b1 >> 4));
      codes.push(((b1 & 0x0f) << 8) | b2);
    } else if (i + 1 < packedBytes.length) {
      const b0 = packedBytes[i];
      const b1 = packedBytes[i + 1];
      codes.push((b0 << 4) | (b1 >> 4));
    }
  }
  if (codes.length === 0) return new Uint8Array(0);

  const dict = new Array(4096);
  for (let i = 0; i < 256; i += 1) {
    dict[i] = [i];
  }
  let nextCode = 256;
  let w = dict[codes[0]].slice();
  const out = [...w];

  for (let i = 1; i < codes.length; i += 1) {
    const k = codes[i];
    let entry;
    if (dict[k]) {
      entry = dict[k];
    } else if (k === nextCode) {
      entry = [...w, w[0]];
    } else {
      throw new Error('Invalid compressed share payload');
    }
    for (let j = 0; j < entry.length; j += 1) {
      out.push(entry[j]);
    }
    if (nextCode < 4096) {
      dict[nextCode] = [...w, entry[0]];
      nextCode += 1;
    }
    w = entry;
  }
  return new Uint8Array(out);
}

function clampFinite(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeTarget(target) {
  if (!target || typeof target !== 'object') return undefined;
  return {
    id: typeof target.id === 'string' ? target.id.slice(0, 64) : undefined,
    presetId: typeof target.presetId === 'string' ? target.presetId.slice(0, 48) : 'city-11',
    name: typeof target.name === 'string' ? target.name.slice(0, 60) : '',
    customBaseCost:
      target.customBaseCost === '' || target.customBaseCost == null
        ? ''
        : Math.max(0, Math.min(1000000, Number(target.customBaseCost) || 0)),
    extraCost: clampFinite(target.extraCost, 0, 1000000, 0),
    isConnected: target.isConnected !== false,
    isEnemyZone: target.isEnemyZone === true,
    distanceCount: Math.floor(clampFinite(target.distanceCount, 1, 50, 1)),
    customUnitPenalty:
      target.customUnitPenalty === '' || target.customUnitPenalty == null
        ? ''
        : Math.max(0, Math.min(1000000, Number(target.customUnitPenalty) || 0)),
    scheduledAt: Number.isFinite(Number(target.scheduledAt)) ? Number(target.scheduledAt) : undefined,
  };
}

export function encodeShareState(state) {
  const compactRules = {
    connectionRuleActive: true,
    allianceHasNoCities: false,
  };
  if (state.rules?.presets && !presetsMatchDefault(state.rules.presets)) {
    compactRules.presets = state.rules.presets;
  }
  if (state.rules?.brackets && !bracketsMatchDefault(state.rules.brackets)) {
    compactRules.brackets = state.rules.brackets;
  }

  const compact = {
    v: 1,
    an: String(state.allianceName || '').slice(0, 40),
    rn: String(state.routeName || '').slice(0, 60),
    tab: state.activeTab,
    as: state.anchorStock,
    at: state.anchorTimeMs,
    sync: state.autoSyncEnabled,
    hr: state.baseHourlyRate,
    cap: state.cap,
    tg: state.targetGoalAmount,
    tc: state.targetCheckTimeMs,
    b: Array.isArray(state.boosts) ? state.boosts.slice(0, 30) : [],
    r: compactRules,
    st: state.singleTarget,
    stt: state.singleTargetTimeMs,
    ev: Array.isArray(state.events) ? state.events.slice(0, 60) : [],
  };
  if (
    state.tickIntervalMinutes !== undefined &&
    state.tickIntervalMinutes !== (SEASON_META.tickIntervalMinutes ?? 5)
  ) {
    compact.ti = state.tickIntervalMinutes;
  }

  const rawBytes = new TextEncoder().encode(JSON.stringify(compact));
  const compressedBytes = lzwCompressBytes(rawBytes);
  if (compressedBytes.length + 2 < rawBytes.length) {
    return `z.${toBase64Url(compressedBytes)}`;
  }
  return toBase64Url(rawBytes);
}

export function decodeShareState(encoded) {
  if (!encoded || typeof encoded !== 'string' || encoded.length > 32000) return null;
  try {
    const trimmed = encoded.trim();
    const bytes = trimmed.startsWith('z.')
      ? lzwDecompressBytes(fromBase64Url(trimmed.slice(2)))
      : fromBase64Url(trimmed);
    const json = new TextDecoder().decode(bytes);
    const data = JSON.parse(json);
    if (!data || data.v !== 1) return null;

    const safeTab = ['single', 'timeline', 'presets'].includes(data.tab) ? data.tab : 'single';

    const sanitizedEvents = Array.isArray(data.ev)
      ? data.ev.slice(0, 60).map(sanitizeTarget).filter(Boolean)
      : undefined;

    return {
      allianceName: typeof data.an === 'string' ? data.an.slice(0, 40) : undefined,
      routeName: typeof data.rn === 'string' ? data.rn.slice(0, 60) : undefined,
      activeTab: safeTab,
      anchorStock: Number.isFinite(Number(data.as)) ? clampFinite(data.as, 0, 100000, 0) : undefined,
      anchorTimeMs: Number.isFinite(Number(data.at)) ? Number(data.at) : undefined,
      autoSyncEnabled: data.sync !== undefined ? Boolean(data.sync) : undefined,
      tickIntervalMinutes:
        data.ti !== undefined ? clampFinite(data.ti, 1, 60, SEASON_META.tickIntervalMinutes) : undefined,
      baseHourlyRate: Number.isFinite(Number(data.hr))
        ? clampFinite(data.hr, 0, SEASON_META.maxHourlyRate, SEASON_META.defaultHourlyRate)
        : undefined,
      cap: Number.isFinite(Number(data.cap)) ? clampFinite(data.cap, 1, 100000, SEASON_META.defaultCap) : undefined,
      targetGoalAmount: Number.isFinite(Number(data.tg)) ? clampFinite(data.tg, 0, 100000, 0) : undefined,
      targetCheckTimeMs: Number.isFinite(Number(data.tc)) ? Number(data.tc) : undefined,
      boosts: Array.isArray(data.b) ? data.b.slice(0, 30) : undefined,
      rules: data.r && typeof data.r === 'object' ? data.r : undefined,
      singleTarget: sanitizeTarget(data.st),
      singleTargetTimeMs: Number.isFinite(Number(data.stt)) ? Number(data.stt) : undefined,
      events: sanitizedEvents,
    };
  } catch {
    return null;
  }
}
