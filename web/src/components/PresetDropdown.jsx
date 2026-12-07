import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Link2,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatFullDateTimeKST } from '@jeongcheol/core';

export function PresetDropdown({
  currentState,
  userPresets,
  activePresetId,
  history,
  onSaveCurrentAsPreset,
  onApplyPreset,
  onDeletePreset,
  onCopyPresetLink,
  onImportPresetsJson,
}) {
  const [open, setOpen] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [copiedPresetId, setCopiedPresetId] = useState(null);
  const [importError, setImportError] = useState('');

  const containerRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const activePreset = userPresets.find((p) => p.id === activePresetId) ?? null;

  const handleSave = (e) => {
    e.preventDefault();
    const fallbackLabel = [currentState.allianceName, currentState.routeName]
      .filter(Boolean)
      .join(' · ');
    const trimmed = presetName.trim() || fallbackLabel || '저장된 세팅';
    onSaveCurrentAsPreset(trimmed);
    setPresetName('');
  };

  const handleExportJson = () => {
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

  return (
    <div className="preset-dropdown-wrap" ref={containerRef}>
      <button
        type="button"
        className={`btn ${open || activePreset ? 'active' : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="저장된 프리셋으로 전환하거나 현재 화면을 저장합니다"
        onClick={() => setOpen((prev) => !prev)}
      >
        <Bookmark size={15} className="icon-gold" />
        <span>{activePreset ? `프리셋 · ${activePreset.name}` : '프리셋'}</span>
        {userPresets.length > 0 && (
          <span className="badge badge-gold num" style={{ padding: '1px 7px', fontSize: '11px' }}>
            {userPresets.length}
          </span>
        )}
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>

      {open && (
        <div className="preset-dropdown-panel" role="dialog" aria-label="프리셋 전환 및 저장">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              marginBottom: '10px',
            }}
          >
            <strong style={{ fontSize: '14px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Bookmark size={15} className="icon-gold" />
              프리셋 전환 · 저장
            </strong>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button type="button" className="btn btn-sm" onClick={handleExportJson}>
                <Download size={13} /> 백업
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={13} /> 가져오기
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

          <form onSubmit={handleSave} style={{ display: 'flex', gap: '6px', marginBottom: '12px' }}>
            <input
              type="text"
              className="input"
              style={{ flex: '1 1 auto', padding: '7px 10px', fontSize: '13px' }}
              placeholder="새 프리셋 이름 (예: 우리동맹 160/h)"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
            />
            <button type="submit" className="btn btn-gold btn-sm" style={{ whiteSpace: 'nowrap' }}>
              <BookmarkPlus size={14} /> 저장
            </button>
          </form>

          {importError && (
            <div className="alert-line danger" style={{ marginBottom: '10px' }}>
              <span>{importError}</span>
            </div>
          )}

          {userPresets.length === 0 ? (
            <div className="empty-placeholder" style={{ padding: '18px 12px', fontSize: '12.5px' }}>
              저장된 프리셋이 없습니다. 위에서 현재 화면 설정을 저장해 보세요.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
              {userPresets.map((preset) => {
                const snap = preset.snapshot || {};
                const isActive = preset.id === activePresetId;
                const isCopied = copiedPresetId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className={`preset-row ${isActive ? 'active' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      onApplyPreset(preset);
                      setOpen(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onApplyPreset(preset);
                        setOpen(false);
                      }
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '13.5px' }}>{preset.name}</strong>
                        {isActive && (
                          <span className="badge badge-gold" style={{ padding: '1px 7px', fontSize: '10.5px' }}>
                            적용 중
                          </span>
                        )}
                      </div>
                      <div className="muted-note num" style={{ marginTop: '3px' }}>
                        +{Number(snap.baseHourlyRate ?? 0)}/h · 상한{' '}
                        {Number(snap.cap ?? 10000).toLocaleString()} · 일정{' '}
                        {Array.isArray(snap.events) ? snap.events.length : 0}건
                        {preset.savedAtMs ? ` · ${formatFullDateTimeKST(preset.savedAtMs)}` : ''}
                      </div>
                    </div>

                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="이 프리셋의 공유 링크 복사"
                        onClick={async () => {
                          await onCopyPresetLink(preset);
                          setCopiedPresetId(preset.id);
                          setTimeout(() => setCopiedPresetId(null), 1600);
                        }}
                      >
                        {isCopied ? <Check size={13} /> : <Link2 size={13} />}
                        {isCopied ? '복사' : '링크'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-sm"
                        title="프리셋 삭제"
                        onClick={() => onDeletePreset(preset.id)}
                      >
                        <Trash2 size={13} /> 삭제
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
