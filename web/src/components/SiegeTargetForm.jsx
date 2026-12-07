import React from 'react';
import { ALLIANCE_ACTION_COSTS, calculateSiegeCost, findBracketPenalty } from '@jeongcheol/core';

/**
 * 단건 계산기와 타임라인 편집기에서 공용으로 사용하는 목표/관로/타진영 설정 폼
 */
export function SiegeTargetForm({ value, onChange, rules, isFirstNoCityStep = true }) {
  const presets = rules.presets.filter((p) => p.id !== 'custom');
  const effectiveRules = isFirstNoCityStep
    ? rules
    : { ...rules, allianceHasNoCities: false };

  const cost = calculateSiegeCost(value, effectiveRules);
  const selectedPreset = presets.find((p) => p.id === value.presetId) ?? null;
  const selectedAllianceAction =
    ALLIANCE_ACTION_COSTS.find((item) => item.id === value.presetId) ?? null;
  const hasSelection = Boolean(
    selectedPreset ||
      selectedAllianceAction ||
      (value.customBaseCost !== '' && value.customBaseCost != null)
  );
  const bracketInfo = findBracketPenalty(cost.level, rules.brackets);

  const patch = (next) => onChange({ ...value, ...next });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div className="form-grid-2">
        <div className="field">
          <label>정철 소모 항목 (대상 · 비책)</label>
          <select
            className="select"
            value={selectedPreset?.id || selectedAllianceAction?.id || ''}
            onChange={(e) => {
              patch({
                presetId: e.target.value,
                customBaseCost: '',
              });
            }}
          >
            <option value="">-- 소모 항목 선택 (동둔지 · 성지 보강(난공) · 선교 · 성지) --</option>
            <optgroup label="동맹 시설 · 비책 (동둔지 · 성지 보강/난공 · 선교)">
              {ALLIANCE_ACTION_COSTS.map((action) => (
                <option key={action.id} value={action.id}>
                  {`${action.label} (${action.cost.toLocaleString()})`}
                </option>
              ))}
            </optgroup>
            <optgroup label="성지 · 관문 공성 주둔지">
              {presets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {`${preset.label} (기본 ${preset.baseCost.toLocaleString()})`}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="field">
          <label>표시 이름 (선택)</label>
          <input
            type="text"
            className="input"
            placeholder={selectedPreset?.label || selectedAllianceAction?.label || '예: 남군 성지 보강(난공) / 동둔지'}
            value={value.name || ''}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </div>
      </div>

      <div className="form-grid-2">
        <div className="field">
          <label>
            <span>기본 정철 소모량</span>
            <span className="muted-note">비워두면 등급 기본값 사용</span>
          </label>
          <input
            type="number"
            min="0"
            className="input num"
            placeholder={String(selectedPreset?.baseCost ?? selectedAllianceAction?.cost ?? 0)}
            value={value.customBaseCost ?? ''}
            onChange={(e) =>
              patch({
                customBaseCost:
                  e.target.value === '' ? '' : Math.max(0, Number(e.target.value) || 0),
              })
            }
          />
        </div>

        <div className="field">
          <label>동시 추가 소모 (동둔지·성지 보강·선교 등)</label>
          <input
            type="number"
            min="0"
            className="input num"
            placeholder="0"
            value={value.extraCost || ''}
            onChange={(e) =>
              patch({
                extraCost: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0),
              })
            }
          />
          <div className="chip-row">
            {ALLIANCE_ACTION_COSTS.map((action) => (
              <button
                key={action.id}
                type="button"
                className="chip"
                onClick={() =>
                  patch({
                    extraCost: (Number(value.extraCost) || 0) + action.cost,
                  })
                }
              >
                +{action.shortLabel} ({action.cost.toLocaleString()}
                {action.durationHours ? `·${action.durationHours}h` : ''})
              </button>
            ))}
            {Number(value.extraCost) > 0 && (
              <button
                type="button"
                className="chip"
                onClick={() => patch({ extraCost: 0 })}
              >
                초기화
              </button>
            )}
          </div>
        </div>
      </div>

      {selectedAllianceAction ? (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-input)',
            border: '1px solid var(--border-subtle)',
            fontSize: '12.5px',
            color: 'var(--accent-sky)',
          }}
        >
          ℹ️ <strong>{selectedAllianceAction.label}</strong> · {selectedAllianceAction.note} (관로·타 진영 할증 미적용)
        </div>
      ) : (
        <div className="form-grid-2">
          <div className="field">
            <label>관로 연결 여부 (인접 여부)</label>
            <div className="toggle-group">
              <button
                type="button"
                className={`toggle-option ${value.isConnected !== false ? 'active' : ''}`}
                onClick={() => patch({ isConnected: true })}
              >
                관로 인접 연결 (+0)
              </button>
              <button
                type="button"
                className={`toggle-option ${value.isConnected === false ? 'active-danger' : ''}`}
                onClick={() =>
                  patch({
                    isConnected: false,
                    distanceCount: value.distanceCount || 1,
                  })
                }
              >
                관로 미연결 (거리 비례)
              </button>
            </div>
          </div>

          <div className="field">
            <label>타 진영 시작지역 공격</label>
            <div className="toggle-group">
              <button
                type="button"
                className={`toggle-option ${value.isEnemyZone !== true ? 'active' : ''}`}
                onClick={() => patch({ isEnemyZone: false })}
              >
                일반 지역 (×1.0)
              </button>
              <button
                type="button"
                className={`toggle-option ${value.isEnemyZone === true ? 'active-danger' : ''}`}
                onClick={() => patch({ isEnemyZone: true })}
              >
                타 진영 시작지역 (+50%)
              </button>
            </div>
          </div>
        </div>
      )}

      {cost.blockedByNoCityRule && (
        <div className="alert-line danger">
          <span>
            🚫 성지 연결 규칙 3: 동맹에 보유 성지가 없을 때는 9레벨 이하 성지만 점령할 수 있습니다.
          </span>
        </div>
      )}

      {!selectedAllianceAction && value.isConnected === false && (
        <div
          style={{
            padding: '12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-input)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {cost.penaltyExemptReason === 'no_city' ? (
            <div className="muted-note" style={{ color: 'var(--accent-sky)' }}>
              ℹ️ 규칙 3 적용: 동맹에 성지가 없으므로 거리 페널티 없이 기본 수량만 소모됩니다.
            </div>
          ) : cost.penaltyExemptReason === 'pre_phase' ? (
            <div className="muted-note" style={{ color: 'var(--accent-sky)' }}>
              ℹ️ 성지 연결 규칙이 미적용 상태로 설정되어 거리 페널티가 적용되지 않습니다.
            </div>
          ) : (
            <>
              <div className="form-grid-2">
                <div className="field">
                  <label>가로지른 성지 수 (누적 간격)</label>
                  <input
                    type="number"
                    min="1"
                    className="input num"
                    value={value.distanceCount ?? 1}
                    onChange={(e) =>
                      patch({ distanceCount: Math.max(1, Math.floor(Number(e.target.value) || 1)) })
                    }
                  />
                </div>

                <div className="field">
                  <label>
                    <span>간격 1칸당 추가 정철</span>
                    <span className="muted-note">
                      {bracketInfo.bracketLabel
                        ? `${bracketInfo.bracketLabel} 자동`
                        : '레벨 미지정'}
                    </span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    className="input num"
                    placeholder={String(bracketInfo.unitCost)}
                    value={value.customUnitPenalty ?? ''}
                    onChange={(e) =>
                      patch({
                        customUnitPenalty:
                          e.target.value === '' ? '' : Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </div>
              </div>
              <div className="muted-note num">
                적용 규칙: {cost.level ? `${cost.level}레벨` : '목표'} 기준 간격 1칸당{' '}
                <strong style={{ color: 'var(--accent-gold-text)' }}>{cost.unitPenalty.toLocaleString()}</strong> ×{' '}
                {cost.distanceCount}칸 ={' '}
                <strong style={{ color: 'var(--accent-amber)' }}>+{cost.penaltyCost.toLocaleString()}</strong>
              </div>
            </>
          )}
        </div>
      )}

      <div className="cost-breakdown num">
        {!hasSelection ? (
          <span className="muted-note">소모 항목을 선택하면 필요 정철이 계산됩니다.</span>
        ) : (
          <>
            <span>
              기본 <strong>{cost.baseCost.toLocaleString()}</strong>
              {!cost.isConnected && cost.penaltyCost > 0 && (
                <>
                  {' '}
                  + 관로 미연결 <strong>{cost.penaltyCost.toLocaleString()}</strong> ({cost.distanceCount}칸 ×{' '}
                  {cost.unitPenalty.toLocaleString()})
                </>
              )}
              {cost.isEnemyZone && (
                <>
                  {' '}
                  + 타 진영(+50%) <strong>{cost.enemySurcharge.toLocaleString()}</strong>
                </>
              )}
              {cost.extraCost > 0 && (
                <>
                  {' '}
                  + 기타 <strong>{cost.extraCost.toLocaleString()}</strong>
                </>
              )}
            </span>
            <span style={{ fontSize: '15px', fontWeight: 800, color: 'var(--accent-gold-text)' }}>
              총 필요 정철: {cost.totalCost.toLocaleString()}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
