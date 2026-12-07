import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeShareState, encodeShareState } from '../src/utils/shareLink.js';

test('encodeShareState compresses payload with z. prefix and decodes safely with bounds', () => {
  const state = {
    allianceName: '테스트동맹',
    routeName: '3존 야간 공성 루트',
    activeTab: 'timeline',
    anchorStock: 2400,
    anchorTimeMs: 1796600000000,
    autoSyncEnabled: true,
    baseHourlyRate: 160,
    cap: 10000,
    targetGoalAmount: 6000,
    targetCheckTimeMs: 1796686400000,
    boosts: [],
    singleTarget: {
      presetId: 'city-11',
      name: '유양',
      customBaseCost: '',
      extraCost: 0,
      isConnected: false,
      isEnemyZone: true,
      distanceCount: 2,
      customUnitPenalty: '',
    },
    singleTargetTimeMs: 1796610800000,
    events: [
      {
        id: 'ev-1',
        presetId: 'city-8',
        name: '1차',
        isConnected: true,
        isEnemyZone: false,
        distanceCount: 1,
        scheduledAt: 1796607200000,
      },
      {
        id: 'ev-2',
        presetId: 'gate-11',
        name: '2차',
        isConnected: false,
        isEnemyZone: true,
        distanceCount: 2,
        scheduledAt: 1796628800000,
      },
    ],
    roadPlan: {
      start: { x: 235, y: 582 },
      end: { x: 740, y: 745 },
      waypoints: [{ x: 400, y: 650 }],
      completedTiles: 10,
      moveSecondsPerTile: 8,
      occupySecondsPerTile: 180,
      pacingMode: 'sequential',
      customSecondsPerTile: 188,
      lanes: 1,
      nightPenaltyEnabled: true,
      autoTerrainAvoidance: true,
      useLiveDeparture: true,
    },
  };

  const encoded = encodeShareState(state);
  assert.ok(encoded.startsWith('z.'));

  const decoded = decodeShareState(encoded);
  assert.equal(decoded.allianceName, '테스트동맹');
  assert.equal(decoded.activeTab, 'timeline');
  assert.equal(decoded.baseHourlyRate, 160);
  assert.equal(decoded.events.length, 2);
  assert.equal(decoded.roadPlan.waypoints[0].x, 400);

  // Oversized / malformed payload rejection
  assert.equal(decodeShareState('invalid-garbage'), null);
  assert.equal(decodeShareState('z.invalid!'), null);
  assert.equal(decodeShareState('a'.repeat(40000)), null);
});

test('decodeShareState clamps out-of-bounds coordinates and production rates', () => {
  const rawPayload = Buffer.from(
    JSON.stringify({
      v: 1,
      tab: 'invalid_tab',
      hr: 999,
      cap: -50,
      rp: { s: [-10, 9999], e: [1500, 1] },
    })
  ).toString('base64url');

  const decoded = decodeShareState(rawPayload);
  assert.equal(decoded.activeTab, 'single');
  assert.equal(decoded.baseHourlyRate, 160);
  assert.equal(decoded.cap, 1);
  assert.equal(decoded.roadPlan.start.x, 1);
  assert.equal(decoded.roadPlan.start.y, 1500);
});
