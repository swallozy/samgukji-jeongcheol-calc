import React, { useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkPlus,
  Check,
  Copy,
  Download,
  History,
  Link2,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { ALLIANCE_ACTION_COSTS, formatDateTimeKST } from '@jeongcheol/core';

export function PresetsHistoryPanel({
  currentState,
  builtinPresets,
  userPresets,
  onSaveCurrentAsPreset,
  onApplyPreset,
  onDeletePreset,
  onCopyPresetLink,
  onImportPresetsJson,
  history,
  onAddManualHistory,
  onRemoveHistoryItem,
  onClearHistory,
}) {
  const [presetName, setPresetName] = useState('');
  const [copiedPresetId, setCopiedPresetId] = useState(null);
  const [importError, setImportError] = useState('');

  const [manualLabel, setManualLabel] = useState('');
  const [manualCost, setManualCost] = useState('1500');
  const [manualNote, setManualNote] = useState('');
  const [deductOnManual, setDeductOnManual] = useState(true);
  const [historyQuery, setHistoryQuery] = useState('');
  const [copiedHistoryText, setCopiedHistoryText] = useState(false);

  const fileInputRef = useRef(null);

  const allPresets = useMemo(
    () => [...userPresets, ...builtinPresets],
    [userPresets, builtinPresets]
  );

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (item) =>
        (item.targetLabel || '').toLowerCase().includes(q) ||
        (item.note || '').toLowerCase().includes(q) ||
        (item.allianceName || '').toLowerCase().includes(q)
    );
  }, [history, historyQuery]);

  const totalSpent = useMemo(
    () => history.reduce((sum, item) => sum + (Number(item.totalCost) || 0), 0),
    [history]
  );

  const handleSavePreset = (e) => {
    e.preventDefault();
    const trimmed = presetName.trim() || `${currentState.allianceName || '우리 동맹'} · ${currentState.routeName || '세팅'}`;
    onSaveCurrentAsPreset(trimmed);
    setPresetName('');
  };

  const handleExportPresetsJson = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      presets: userPresets,
      history,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jeongcheol-presets-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const result = onImportPresetsJson(parsed);
      if (!result.ok) {
        setImportError(result.error || '올바른 프리셋 JSON 형식이 아닙니다.');
      } else {
        setImportError('');
      }
    } catch {
      setImportError('JSON 파일을 읽는 중 오류가 발생했습니다.');
    }
  };

  const handleAddManual = (e) => {
    e.preventDefault();
    const cost = Math.max(1, Math.floor(Number(manualCost) || 0));
    if (!cost) return;
    onAddManualHistory({
      targetLabel: manualLabel.trim() || '직접 소모 기록',
      totalCost: cost,
      note: manualNote.trim(),
      deductFromStock: deductOnManual,
      source: '수동 기록',
    });
    setManualLabel('');
    setManualNote('');
  };

  const handleCopyHistory = async () => {
    const lines = [
      `[${currentState.allianceName || '동맹'}] 정철 소모 이력 (${history.length}건 · 총 ${totalSpent.toLocaleString()} 소모)`,
      '',
      ...history.slice(0, 30).map(
        (item, idx) =>
          `${idx + 1}. [${formatDateTimeKST(item.executedAtMs)}] ${item.targetLabel} · -${Number(
            item.totalCost
          ).toLocaleString()} (${item.stockBefore.toLocaleString()} → ${item.stockAfter.toLocaleString()})${
            item.note ? ` · ${item.note}` : ''
          }`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
    } catch {
      // Fallback ignored
    }
    setCopiedHistoryText(true);
    setTimeout(() => setCopiedHistoryText(false), 1800);
  };

  return (
    <div className="stack">
      {/* 1. 프리셋 관리 */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Bookmark size={18} className="icon-gold" />
              동맹 세팅 · 프리셋 관리
              <span className="badge badge-gold num">저장 {userPresets.length}개</span>
            </h2>
            <p className="card-subtitle">
              초기 홈은 새로고침 시 공용 기본값으로 유지됩니다. 자주 쓰는 세팅은 프리셋으로 저장하거나 링크로 공유하세요.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <button type="button" className="btn btn-sm" onClick={handleExportPresetsJson}>
              <Download size={14} /> JSON 백업
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} /> 가져오기
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
          </div>
        </div>

        <form onSubmit={handleSavePreset} className="input-row" style={{ marginBottom: '14px', flexWrap: 'wrap' }}>
          <input
            type="text"
            className="input"
            style={{ flex: '1 1 220px' }}
            placeholder="프리셋 이름 (예: 우리동맹 160/h · 3존 공성)"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
          />
          <button type="submit" className="btn btn-gold" style={{ whiteSpace: 'nowrap' }}>
            <BookmarkPlus size={15} /> 현재 화면 프리셋 저장
          </button>
        </form>

        {importError && (
          <div className="alert-line danger" style={{ marginBottom: '12px' }}>
            <span>{importError}</span>
          </div>
        )}

        <div className="timeline-list">
          {allPresets.map((preset) => {
            const snap = preset.snapshot || {};
            const isCopied = copiedPresetId === preset.id;
            return (
              <div key={preset.id} className="step-card">
                <div className="step-title-row">
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                    <strong style={{ fontSize: '15px' }}>{preset.name}</strong>
                    <span className={`badge ${preset.builtin ? 'badge-muted' : 'badge-gold'}`}>
                      {preset.builtin ? '기본 템플릿' : '내 프리셋'}
                    </span>
                    <span className="badge badge-muted num">
                      +{Number(snap.baseHourlyRate ?? 112)}/h · 상한 {Number(snap.cap ?? 10000).toLocaleString()}
                    </span>
                    <span className="badge badge-muted num">
                      일정 {Array.isArray(snap.events) ? snap.events.length : 0}건
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn btn-gold btn-sm"
                      onClick={() => onApplyPreset(preset)}
                    >
                      적용하기
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={async () => {
                        await onCopyPresetLink(preset);
                        setCopiedPresetId(preset.id);
                        setTimeout(() => setCopiedPresetId(null), 1800);
                      }}
                    >
                      {isCopied ? <Check size={14} /> : <Link2 size={14} />}
                      {isCopied ? '복사됨!' : '공유 링크'}
                    </button>
                    {!preset.builtin && (
                      <button
                        type="button"
                        className="btn btn-danger-ghost"
                        title="프리셋 삭제"
                        onClick={() => onDeletePreset(preset.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
                {(preset.note || preset.savedAtMs) && (
                  <div className="muted-note">
                    {preset.note ? preset.note : `저장 시각: ${formatDateTimeKST(preset.savedAtMs)}`}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. 정철 소모 이력 */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <History size={18} className="icon-gold" />
              정철 소모 이력
              <span className="badge badge-emerald num">
                {history.length}건 · 총 {totalSpent.toLocaleString()} 소모
              </span>
            </h2>
            <p className="card-subtitle">
              단건/연쇄 공성에서 [공성 집행]을 누르거나 아래에서 직접 소모 기록을 남길 수 있습니다.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {history.length > 0 && (
              <>
                <button type="button" className="btn btn-sm" onClick={handleCopyHistory}>
                  {copiedHistoryText ? <Check size={14} /> : <Copy size={14} />}
                  {copiedHistoryText ? '복사됨!' : '이력 텍스트 복사'}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClearHistory}>
                  전체 비우기
                </button>
              </>
            )}
          </div>
        </div>

        <form onSubmit={handleAddManual} className="road-endpoint-box" style={{ marginBottom: '14px' }}>
          <div className="chip-row" style={{ marginBottom: '10px' }}>
            {ALLIANCE_ACTION_COSTS.map((action) => (
              <button
                key={action.id}
                type="button"
                className="chip"
                onClick={() => {
                  setManualLabel(action.shortLabel);
                  setManualCost(String(action.cost));
                  setManualNote(action.durationHours ? `${action.durationHours}시간 지속` : '');
                }}
              >
                {action.shortLabel} (-{action.cost.toLocaleString()}
                {action.durationHours ? ` · ${action.durationHours}시간` : ''})
              </button>
            ))}
          </div>
          <div className="form-grid-3">
            <div className="field">
              <label>소모 대상 (성지·주둔지 등)</label>
              <input
                type="text"
                className="input"
                placeholder="예: 11렙 유양 공성 주둔지"
                value={manualLabel}
                onChange={(e) => setManualLabel(e.target.value)}
              />
            </div>
            <div className="field">
              <label>소모 정철 수량</label>
              <input
                type="number"
                min="1"
                className="input num"
                value={manualCost}
                onChange={(e) => setManualCost(e.target.value)}
              />
            </div>
            <div className="field">
              <label>메모 (선택)</label>
              <input
                type="text"
                className="input"
                placeholder="예: 관로 인접 / 타진영"
                value={manualNote}
                onChange={(e) => setManualNote(e.target.value)}
              />
            </div>
          </div>
          <div
            style={{
              marginTop: '10px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            }}
          >
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                fontSize: '12.5px',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={deductOnManual}
                onChange={(e) => setDeductOnManual(e.target.checked)}
              />
              기록과 동시에 현재 보유 정철에서 자동 차감
            </label>
            <button type="submit" className="btn btn-gold btn-sm">
              <Plus size={14} /> 이력 기록하기
            </button>
          </div>
        </form>

        {history.length > 0 && (
          <div className="map-search-box" style={{ marginBottom: '12px' }}>
            <Search size={14} color="var(--text-muted)" />
            <input
              type="text"
              placeholder="대상명, 동맹명, 메모 검색..."
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
            />
          </div>
        )}

        {filteredHistory.length === 0 ? (
          <div className="empty-placeholder">
            {history.length === 0
              ? '아직 기록된 정철 소모 이력이 없습니다. 단건·연쇄 공성에서 집행 버튼을 누르거나 직접 추가해 보세요.'
              : '검색 조건과 일치하는 이력이 없습니다.'}
          </div>
        ) : (
          <div className="timeline-list">
            {filteredHistory.map((item) => (
              <div key={item.id} className="step-card" style={{ padding: '12px 15px' }}>
                <div className="step-title-row">
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                    <span className="badge badge-muted num">{formatDateTimeKST(item.executedAtMs)}</span>
                    <strong>{item.targetLabel}</strong>
                    <span className="badge badge-crimson num">
                      -{Number(item.totalCost).toLocaleString()} 정철
                    </span>
                    <span className="badge badge-muted">{item.source || '기록'}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="muted-note num">
                      {Number(item.stockBefore).toLocaleString()} → {Number(item.stockAfter).toLocaleString()}
                    </span>
                    <button
                      type="button"
                      className="btn btn-danger-ghost"
                      title="이력 삭제"
                      onClick={() => onRemoveHistoryItem(item.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                {item.note && <div className="muted-note">{item.note}</div>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
