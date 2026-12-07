import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, History, Plus, Search, Trash2 } from 'lucide-react';
import { ALLIANCE_ACTION_COSTS, formatFullDateTimeKST } from '@jeongcheol/core';

function getTodayDateKST() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return y && m && d ? `${y}-${m}-${d}` : new Date().toISOString().slice(0, 10);
}

function getNowTimeKST() {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
}

export function ConsumptionHistorySection({
  allianceName,
  history = [],
  onAddManualHistory,
  onRemoveHistoryItem,
  onClearHistory,
}) {
  const [expanded, setExpanded] = useState(false);
  const [manualLabel, setManualLabel] = useState('');
  const [manualCost, setManualCost] = useState('');
  const [manualDate, setManualDate] = useState(getTodayDateKST);
  const [manualTime, setManualTime] = useState(getNowTimeKST);
  const [manualNote, setManualNote] = useState('');
  const [deductOnManual, setDeductOnManual] = useState(true);
  const [historyQuery, setHistoryQuery] = useState('');
  const [copiedHistoryText, setCopiedHistoryText] = useState(false);

  const totalSpent = useMemo(
    () => history.reduce((sum, item) => sum + (Number(item.totalCost) || 0), 0),
    [history]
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

  const handleAddManual = (e) => {
    e.preventDefault();
    const cost = Math.max(0, Math.floor(Number(manualCost) || 0));
    if (!cost) return;
    const datePart = /^\d{4}-\d{2}-\d{2}$/.test(manualDate) ? manualDate : getTodayDateKST();
    const timePart = /^\d{2}:\d{2}$/.test(manualTime) ? manualTime : '00:00';
    const parsedMs = Date.parse(`${datePart}T${timePart}:00+09:00`);
    const executedAtMs = Number.isFinite(parsedMs) ? parsedMs : Date.now();
    onAddManualHistory?.({
      targetLabel: manualLabel.trim() || '정철 소모 기록',
      totalCost: cost,
      note: manualNote.trim(),
      deductFromStock: deductOnManual,
      source: '직접 기록',
      executedAtMs,
    });
    setManualLabel('');
    setManualCost('');
    setManualNote('');
  };

  const handleCopyHistory = async () => {
    const lines = [
      `[${allianceName || '동맹'}] 정철 소모 이력 (${history.length}건 · 총 ${totalSpent.toLocaleString()} 소모)`,
      '',
      ...history.slice(0, 50).map(
        (item, idx) =>
          `${idx + 1}. [${formatFullDateTimeKST(item.executedAtMs)}] ${item.targetLabel} · -${Number(
            item.totalCost
          ).toLocaleString()} (${Number(item.stockBefore).toLocaleString()} → ${Number(
            item.stockAfter
          ).toLocaleString()})${item.note ? ` · ${item.note}` : ''}`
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
    <div className="collapsible-bar">
      <button
        type="button"
        className="collapsible-trigger"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <History size={15} color="var(--icon-gold)" />
          <strong style={{ fontSize: '13.5px' }}>정철 소모 이력</strong>
          <span className={`badge num ${history.length > 0 ? 'badge-emerald' : 'badge-muted'}`}>
            {history.length}건{history.length > 0 ? ` · -${totalSpent.toLocaleString()}` : ''}
          </span>
          <span className="muted-note" style={{ margin: 0 }}>
            동둔지 · 성지 보강(난공) · 선교 · 공성 소모 일자별 기록 및 보유 정철 차감
          </span>
        </div>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '12.5px',
            color: 'var(--text-secondary)',
            flexShrink: 0,
          }}
        >
          {expanded ? '접기' : '기록 · 보기'}
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </span>
      </button>

      {expanded && (
        <div className="collapsible-body">
          <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <form onSubmit={handleAddManual} className="road-endpoint-box">
              <div className="chip-row" style={{ marginBottom: '10px' }}>
                {ALLIANCE_ACTION_COSTS.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setManualLabel(action.shortLabel);
                      setManualCost(String(action.cost));
                      setManualNote(
                        action.durationHours
                          ? `준비 ${action.prepareHours ?? 0}시간 · ${action.durationHours}시간 지속 · 쿨타임 ${
                              action.cooldownHours ?? 0
                            }시간`
                          : ''
                      );
                    }}
                  >
                    {action.shortLabel} (-{action.cost.toLocaleString()}
                    {action.durationHours ? ` · ${action.durationHours}h` : ''})
                  </button>
                ))}
              </div>

              <div className="form-grid-3" style={{ marginBottom: '10px' }}>
                <div className="field">
                  <label>소모 대상 (동둔지·성지 보강·선교·성지 등)</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="예: 동둔지 / 남군 성지 보강(난공) / 선교"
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
                    placeholder="0"
                    value={manualCost}
                    onChange={(e) => setManualCost(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>메모 (선택)</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="예: 6시간 지속 / 위치 메모"
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label>
                    <span>소모 일자</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '1px 6px', fontSize: '11px' }}
                      onClick={() => {
                        setManualDate(getTodayDateKST());
                        setManualTime(getNowTimeKST());
                      }}
                    >
                      오늘 · 지금
                    </button>
                  </label>
                  <input
                    type="date"
                    className="input num"
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>소모 시각 (선택)</label>
                  <input
                    type="time"
                    className="input num"
                    value={manualTime}
                    onChange={(e) => setManualTime(e.target.value)}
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
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {history.length > 0 && (
                    <>
                      <button type="button" className="btn btn-sm" onClick={handleCopyHistory}>
                        {copiedHistoryText ? <Check size={14} /> : <Copy size={14} />}
                        {copiedHistoryText ? '복사됨!' : '이력 복사'}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={onClearHistory}>
                        전체 비우기
                      </button>
                    </>
                  )}
                  <button type="submit" className="btn btn-gold btn-sm" disabled={!(Number(manualCost) > 0)}>
                    <Plus size={14} /> 이력 기록하기
                  </button>
                </div>
              </div>
            </form>

            {history.length > 0 && (
              <div className="map-search-box">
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
              <div className="empty-placeholder" style={{ padding: '16px' }}>
                {history.length === 0
                  ? '아직 기록된 정철 소모 이력이 없습니다. 위에서 일자와 내역을 입력하거나 단건·타임라인에서 집행 버튼을 눌러 보세요.'
                  : '검색 조건과 일치하는 이력이 없습니다.'}
              </div>
            ) : (
              <div className="timeline-list">
                {filteredHistory.map((item) => (
                  <div key={item.id} className="step-card" style={{ padding: '11px 14px' }}>
                    <div className="step-title-row">
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px' }}>
                        <span className="badge badge-muted num">{formatFullDateTimeKST(item.executedAtMs)}</span>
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
                          className="btn btn-danger-ghost btn-sm"
                          title="이력 삭제"
                          onClick={() => onRemoveHistoryItem?.(item.id)}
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
          </div>
        </div>
      )}
    </div>
  );
}
