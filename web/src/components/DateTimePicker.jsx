import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Clock, Minus, Plus } from 'lucide-react';
import { formatDateTimeKST } from '@jeongcheol/core';
import {
  buildDateTimeMs,
  clampTimeWithMin,
  floorToMinute,
  getNextClockHourMs,
  toLocalDateInput,
} from '../utils/time.js';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

function parseDateParts(dateStr) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  if (!y || !m || !d) {
    const now = new Date();
    return { year: now.getFullYear(), monthIndex: now.getMonth(), day: now.getDate() };
  }
  return { year: y, monthIndex: m - 1, day: d };
}

function formatYearMonthDay(year, monthIndex, day) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${year}-${pad(monthIndex + 1)}-${pad(day)}`;
}

/**
 * 앱 공용 한국형 24시간 날짜·시각 선택기
 * - allowPast=false(기본)일 때 minTimeMs 이전 날짜·시간 선택 원천 차단
 * - variant="inline": 항상 펼쳐진 폼용
 * - variant="popover": 타임라인 카드/제철소 행용 컴팩트 버튼 + 팝오버
 */
export function DateTimePicker({
  id,
  valueMs,
  onChange,
  minTimeMs,
  allowPast = false,
  variant = 'inline',
  showQuickPresets = true,
  showNudge = true,
  quickPresets,
}) {
  const [open, setOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [clampedHint, setClampedHint] = useState(false);
  const [popoverCoords, setPopoverCoords] = useState(null);
  const [calendarCoords, setCalendarCoords] = useState(null);
  const [viewMonth, setViewMonth] = useState(() => {
    const parts = parseDateParts(toLocalDateInput(Date.now()));
    return { year: parts.year, monthIndex: parts.monthIndex };
  });
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const dateBtnRef = useRef(null);
  const calendarRef = useRef(null);

  const safeMinMs = allowPast ? undefined : floorToMinute(minTimeMs ?? Date.now());
  const effectiveValueMs = clampTimeWithMin(
    Number.isFinite(valueMs) ? valueMs : safeMinMs ?? Date.now(),
    safeMinMs
  );

  const currentDate = new Date(effectiveValueMs);
  const currentDateStr = toLocalDateInput(effectiveValueMs);
  const currentHour = currentDate.getHours();
  const currentMinute = currentDate.getMinutes();

  const nowRef = new Date(safeMinMs ?? Date.now());
  const todayStr = toLocalDateInput(nowRef.getTime());
  const tomorrowStr = toLocalDateInput(
    new Date(nowRef.getFullYear(), nowRef.getMonth(), nowRef.getDate() + 1).getTime()
  );
  const dayAfterStr = toLocalDateInput(
    new Date(nowRef.getFullYear(), nowRef.getMonth(), nowRef.getDate() + 2).getTime()
  );

  const updatePopoverPosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const panelWidth = Math.min(390, Math.max(260, window.innerWidth - 24));
    const measuredHeight = popoverRef.current?.offsetHeight || 190;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - panelWidth - 12));
    const fitsBelow = rect.bottom + 6 + measuredHeight <= window.innerHeight - 12;
    const fitsAbove = rect.top - 6 - measuredHeight >= 12;
    const top =
      !fitsBelow && fitsAbove
        ? Math.max(12, rect.top - measuredHeight - 6)
        : rect.bottom + 6;
    setPopoverCoords({ top, left, width: panelWidth });
  }, []);

  const updateCalendarPosition = useCallback(() => {
    if (!dateBtnRef.current) return;
    const rect = dateBtnRef.current.getBoundingClientRect();
    const calWidth = Math.min(276, Math.max(240, window.innerWidth - 24));
    const calHeight = calendarRef.current?.offsetHeight || 292;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - calWidth - 12));
    const fitsBelow = rect.bottom + 6 + calHeight <= window.innerHeight - 12;
    const fitsAbove = rect.top - 6 - calHeight >= 12;
    const top =
      !fitsBelow && fitsAbove
        ? Math.max(12, rect.top - calHeight - 6)
        : rect.bottom + 6;
    setCalendarCoords({ top, left, width: calWidth });
  }, []);

  useLayoutEffect(() => {
    if (!open || variant !== 'popover') return undefined;
    updatePopoverPosition();
  }, [open, variant, updatePopoverPosition, clampedHint]);

  useLayoutEffect(() => {
    if (!calendarOpen) return undefined;
    updateCalendarPosition();
  }, [calendarOpen, updateCalendarPosition, viewMonth]);

  useEffect(() => {
    if (!open && variant === 'popover' && calendarOpen) {
      setCalendarOpen(false);
    }
  }, [open, variant, calendarOpen]);

  useEffect(() => {
    if (!open || variant !== 'popover') return undefined;
    const onPointerDown = (e) => {
      const inTrigger = containerRef.current?.contains(e.target);
      const inPopover = popoverRef.current?.contains(e.target);
      const inCalendar = calendarRef.current?.contains(e.target);
      if (!inTrigger && !inPopover && !inCalendar) {
        setOpen(false);
        setCalendarOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (calendarOpen) {
          setCalendarOpen(false);
        } else {
          setOpen(false);
        }
      }
    };
    const onViewportChange = () => updatePopoverPosition();
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [open, variant, calendarOpen, updatePopoverPosition]);

  useEffect(() => {
    if (!calendarOpen) return undefined;
    const onPointerDown = (e) => {
      const inBtn = dateBtnRef.current?.contains(e.target);
      const inCal = calendarRef.current?.contains(e.target);
      if (!inBtn && !inCal) {
        setCalendarOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setCalendarOpen(false);
    };
    const onViewportChange = () => updateCalendarPosition();
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [calendarOpen, updateCalendarPosition]);

  const commitTime = (candidateMs) => {
    if (!Number.isFinite(candidateMs)) return;
    if (safeMinMs !== undefined && candidateMs < safeMinMs) {
      setClampedHint(true);
      setTimeout(() => setClampedHint(false), 1800);
      onChange(safeMinMs);
      return;
    }
    onChange(candidateMs);
  };

  const baseForPresets = safeMinMs ?? effectiveValueMs;
  const presets =
    quickPresets ??
    [
      { label: '+1시간', ms: baseForPresets + 1 * 3600000 },
      { label: '+3시간', ms: baseForPresets + 3 * 3600000 },
      { label: '+6시간', ms: baseForPresets + 6 * 3600000 },
      { label: '+12시간', ms: baseForPresets + 12 * 3600000 },
      { label: '오늘/다음 21:00', ms: getNextClockHourMs(baseForPresets, 21, false) },
      { label: '내일 21:00', ms: getNextClockHourMs(baseForPresets, 21, true) },
    ];

  const isHourDisabled = (hour) => {
    if (safeMinMs === undefined) return false;
    // 해당 시의 마지막 분(59분)조차 최소 시각 이전이면 비활성화
    const endOfHourMs = buildDateTimeMs(currentDateStr, hour, 59);
    return endOfHourMs < safeMinMs;
  };

  const isMinuteDisabled = (minute) => {
    if (safeMinMs === undefined) return false;
    const exactMs = buildDateTimeMs(currentDateStr, currentHour, minute);
    return exactMs < safeMinMs;
  };

  const pickerBody = (
    <div className="dtp-body">
      <div className="dtp-top-row">
        <div className="dtp-day-chips">
          {[
            { label: '오늘', dateStr: todayStr },
            { label: '내일', dateStr: tomorrowStr },
            { label: '모레', dateStr: dayAfterStr },
          ].map((day) => {
            const isDisabled =
              safeMinMs !== undefined && buildDateTimeMs(day.dateStr, 23, 59) < safeMinMs;
            return (
              <button
                key={day.label}
                type="button"
                disabled={isDisabled}
                className={`chip ${currentDateStr === day.dateStr ? 'active' : ''}`}
                onClick={() => {
                  const nextMs = buildDateTimeMs(day.dateStr, currentHour, currentMinute);
                  commitTime(nextMs);
                }}
              >
                {day.label}
              </button>
            );
          })}
          <button
            ref={dateBtnRef}
            type="button"
            className={`dtp-date-btn num ${calendarOpen ? 'active' : ''}`}
            title="달력에서 날짜 고르기"
            aria-expanded={calendarOpen}
            onClick={() => {
              if (!calendarOpen) {
                const parts = parseDateParts(currentDateStr);
                setViewMonth({ year: parts.year, monthIndex: parts.monthIndex });
              }
              setCalendarOpen((prev) => !prev);
            }}
          >
            <Calendar size={13} />
            <span>{currentDateStr}</span>
          </button>
        </div>

        <div className="dtp-hm-row">
          <select
            aria-label="시"
            className="select dtp-select num"
            value={currentHour}
            onChange={(e) => {
              const nextHour = Number(e.target.value);
              commitTime(buildDateTimeMs(currentDateStr, nextHour, currentMinute));
            }}
          >
            {HOURS.map((h) => (
              <option key={h} value={h} disabled={isHourDisabled(h)}>
                {String(h).padStart(2, '0')}시
              </option>
            ))}
          </select>
          <span className="dtp-colon">:</span>
          <select
            aria-label="분"
            className="select dtp-select num"
            value={currentMinute}
            onChange={(e) => {
              const nextMin = Number(e.target.value);
              commitTime(buildDateTimeMs(currentDateStr, currentHour, nextMin));
            }}
          >
            {MINUTES.map((m) => (
              <option key={m} value={m} disabled={isMinuteDisabled(m)}>
                {String(m).padStart(2, '0')}분
              </option>
            ))}
          </select>
        </div>
      </div>

      {showQuickPresets && presets.length > 0 && (
        <div className="chip-row">
          {presets.map((preset) => {
            const disabled = safeMinMs !== undefined && preset.ms < safeMinMs;
            return (
              <button
                key={preset.label}
                type="button"
                disabled={disabled}
                className="chip"
                onClick={() => commitTime(preset.ms)}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      )}

      {clampedHint && (
        <div className="muted-note" style={{ color: 'var(--accent-amber)' }}>
          현재 시각 이전은 선택할 수 없어 가능한 가장 빠른 시각으로 맞춰졌습니다.
        </div>
      )}
    </div>
  );

  const firstWeekday = new Date(viewMonth.year, viewMonth.monthIndex, 1).getDay();
  const daysInMonth = new Date(viewMonth.year, viewMonth.monthIndex + 1, 0).getDate();
  const prevMonthYear = viewMonth.monthIndex === 0 ? viewMonth.year - 1 : viewMonth.year;
  const prevMonthIndex = viewMonth.monthIndex === 0 ? 11 : viewMonth.monthIndex - 1;
  const prevMonthEndMs = new Date(viewMonth.year, viewMonth.monthIndex, 0, 23, 59, 59, 999).getTime();
  const isPrevMonthDisabled = safeMinMs !== undefined && prevMonthEndMs < safeMinMs;
  const nextMonthYear = viewMonth.monthIndex === 11 ? viewMonth.year + 1 : viewMonth.year;
  const nextMonthIndex = viewMonth.monthIndex === 11 ? 0 : viewMonth.monthIndex + 1;

  const calendarPortal =
    calendarOpen &&
    typeof document !== 'undefined' &&
    createPortal(
      <div
        ref={calendarRef}
        className="dtp-calendar-popover"
        role="dialog"
        aria-label="날짜 선택 달력"
        style={
          calendarCoords
            ? {
                top: `${calendarCoords.top}px`,
                left: `${calendarCoords.left}px`,
                width: `${calendarCoords.width}px`,
              }
            : { visibility: 'hidden' }
        }
      >
        <div className="dtp-cal-header">
          <button
            type="button"
            className="dtp-cal-nav"
            aria-label="이전 달"
            disabled={isPrevMonthDisabled}
            onClick={() => setViewMonth({ year: prevMonthYear, monthIndex: prevMonthIndex })}
          >
            <ChevronLeft size={15} />
          </button>
          <strong className="num" style={{ fontSize: '13.5px' }}>
            {viewMonth.year}년 {viewMonth.monthIndex + 1}월
          </strong>
          <button
            type="button"
            className="dtp-cal-nav"
            aria-label="다음 달"
            onClick={() => setViewMonth({ year: nextMonthYear, monthIndex: nextMonthIndex })}
          >
            <ChevronRight size={15} />
          </button>
        </div>

        <div className="dtp-cal-weekdays">
          {WEEKDAY_LABELS.map((wd, idx) => (
            <span
              key={wd}
              className={idx === 0 ? 'sun' : idx === 6 ? 'sat' : ''}
            >
              {wd}
            </span>
          ))}
        </div>

        <div className="dtp-cal-grid num">
          {Array.from({ length: firstWeekday }, (_, i) => (
            <span key={`empty-${i}`} className="dtp-cal-empty" />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1;
            const dateStr = formatYearMonthDay(viewMonth.year, viewMonth.monthIndex, day);
            const isDisabled =
              safeMinMs !== undefined && buildDateTimeMs(dateStr, 23, 59) < safeMinMs;
            const isSelected = currentDateStr === dateStr;
            const isToday = todayStr === dateStr;
            return (
              <button
                key={dateStr}
                type="button"
                disabled={isDisabled}
                className={`dtp-cal-day ${isSelected ? 'selected' : ''} ${
                  isToday ? 'today' : ''
                }`}
                onClick={() => {
                  const nextMs = buildDateTimeMs(dateStr, currentHour, currentMinute);
                  commitTime(nextMs);
                  setCalendarOpen(false);
                }}
              >
                {day}
              </button>
            );
          })}
        </div>
      </div>,
      document.body
    );

  if (variant === 'popover') {
    const canSubHour = safeMinMs === undefined || effectiveValueMs > safeMinMs;
    return (
      <div className="dtp-popover-wrap" ref={containerRef}>
        <div className="dtp-compact-bar">
          <button
            ref={triggerRef}
            id={id}
            type="button"
            className={`dtp-trigger num ${open ? 'open' : ''}`}
            aria-expanded={open}
            onClick={() => setOpen((prev) => !prev)}
          >
            <Clock size={13} color="var(--icon-gold)" />
            <span>{formatDateTimeKST(effectiveValueMs)}</span>
            <ChevronDown size={13} />
          </button>
          {showNudge && (
            <>
              <button
                type="button"
                className="dtp-nudge"
                title="1시간 전"
                disabled={!canSubHour}
                onClick={() => commitTime(effectiveValueMs - 3600000)}
              >
                <Minus size={12} />
                1h
              </button>
              <button
                type="button"
                className="dtp-nudge"
                title="1시간 후"
                onClick={() => commitTime(effectiveValueMs + 3600000)}
              >
                <Plus size={12} />
                1h
              </button>
            </>
          )}
        </div>

        {open &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={popoverRef}
              className="dtp-popover-panel"
              style={
                popoverCoords
                  ? {
                      top: `${popoverCoords.top}px`,
                      left: `${popoverCoords.left}px`,
                      width: `${popoverCoords.width}px`,
                    }
                  : { visibility: 'hidden' }
              }
            >
              {pickerBody}
            </div>,
            document.body
          )}
        {calendarPortal}
      </div>
    );
  }

  return (
    <div id={id} className="dtp-inline-card">
      <div className="dtp-inline-preview num">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <Clock size={14} color="var(--icon-gold)" />
          <strong>{formatDateTimeKST(effectiveValueMs)}</strong>
        </span>
        {!allowPast && <span className="muted-note">현재 시각 이후만 선택 가능</span>}
      </div>
      {pickerBody}
      {calendarPortal}
    </div>
  );
}
