import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { toGregorian, isLeapJalaaliYear } from 'jalaali-js';
import {
  Calendar as CalendarIcon,
  ChevronRight,
  ChevronLeft,
  ChevronsRight,
  ChevronsLeft,
  X,
  CalendarDays,
  Sparkles,
  Check
} from 'lucide-react';
import {
  formatShamsiDate,
  parseShamsiDate,
  getTodayShamsi,
  getDaysInShamsiMonth,
  getFirstDayOfWeekInShamsiMonth,
  compareShamsiDates,
  SHAMSI_MONTH_NAMES,
  SHAMSI_WEEK_DAYS
} from '../utils/dateUtils';

export interface ShamsiDatePickerProps {
  value?: string;
  onChange: (date: string) => void;
  placeholder?: string;
  label?: string;
  error?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  className?: string;
  inputClassName?: string;
  minDate?: string;
  maxDate?: string;
  showTodayButton?: boolean;
  showClearButton?: boolean;
}

type ViewMode = 'days' | 'months' | 'years';

const GREGORIAN_MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

const getSeasonInfo = (month: number): { name: string; badgeClass: string; dotClass: string } => {
  if (month >= 1 && month <= 3) {
    return {
      name: 'بهار',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
      dotClass: 'bg-emerald-500'
    };
  }
  if (month >= 4 && month <= 6) {
    return {
      name: 'تابستان',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200/80',
      dotClass: 'bg-amber-500'
    };
  }
  if (month >= 7 && month <= 9) {
    return {
      name: 'پاییز',
      badgeClass: 'bg-orange-50 text-orange-700 border-orange-200/80',
      dotClass: 'bg-orange-500'
    };
  }
  return {
    name: 'زمستان',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
    dotClass: 'bg-sky-500'
  };
};

const getDayOfWeekIndex = (year: number, month: number, day: number): number => {
  const firstDay = getFirstDayOfWeekInShamsiMonth(year, month);
  return (firstDay + (day - 1)) % 7;
};

const getFullPersianDateText = (year: number, month: number, day: number): string => {
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  const dowIdx = getDayOfWeekIndex(year, month, day);
  const weekDayName = SHAMSI_WEEK_DAYS[dowIdx]?.full || '';
  const monthName = SHAMSI_MONTH_NAMES[month - 1] || '';
  return `${weekDayName}، ${day} ${monthName} ${year}`;
};

const getGregorianEquivalent = (year: number, month: number, day: number): string => {
  try {
    const g = toGregorian(year, month, day);
    const mName = GREGORIAN_MONTH_SHORT[g.gm - 1] || '';
    return `${g.gd} ${mName} ${g.gy}`;
  } catch {
    return '';
  }
};

export const ShamsiDatePicker: React.FC<ShamsiDatePickerProps> = ({
  value = '',
  onChange,
  placeholder = '1403/--/--',
  label,
  error,
  disabled = false,
  readOnly = false,
  required = false,
  className = '',
  inputClassName = '',
  minDate,
  maxDate,
  showTodayButton = true,
  showClearButton = true,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('days');

  const todayStr = useMemo(() => getTodayShamsi(), []);
  const parsedToday = useMemo(
    () => parseShamsiDate(todayStr) || { year: 1403, month: 1, day: 1 },
    [todayStr]
  );
  const parsedValue = useMemo(() => parseShamsiDate(value), [value]);

  const [viewYear, setViewYear] = useState<number>(
    parsedValue ? parsedValue.year : parsedToday.year
  );
  const [viewMonth, setViewMonth] = useState<number>(
    parsedValue ? parsedValue.month : parsedToday.month
  );

  // Year range start for the years selector grid (shows 15 years at a time)
  const [yearGridStart, setYearGridStart] = useState<number>(
    Math.floor((parsedValue?.year || parsedToday.year) / 15) * 15
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; position: 'top' | 'bottom' } | null>(null);

  // Synchronize view state when value changes externally
  useEffect(() => {
    if (parsedValue && parsedValue.month >= 1 && parsedValue.month <= 12) {
      setViewYear(parsedValue.year);
      setViewMonth(parsedValue.month);
      setYearGridStart(Math.floor(parsedValue.year / 15) * 15);
    }
  }, [value]);

  const updatePosition = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const popoverHeight = 415;
    const popoverWidth = 316;

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;

    let showOnTop = false;
    if (spaceBelow < popoverHeight && spaceAbove > spaceBelow) {
      showOnTop = true;
    }

    let left = rect.right - popoverWidth; // Align right edge in RTL
    if (left < 12) left = 12;
    if (left + popoverWidth > window.innerWidth - 12) {
      left = window.innerWidth - popoverWidth - 12;
    }

    let top = showOnTop ? rect.top - popoverHeight - 8 : rect.bottom + 8;
    if (top < 12) top = 12;
    if (top + popoverHeight > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - popoverHeight - 12);
    }

    setCoords({
      top,
      left,
      position: showOnTop ? 'top' : 'bottom'
    });
  };

  const handleOpen = () => {
    if (disabled || readOnly) return;
    if (parsedValue && parsedValue.month >= 1 && parsedValue.month <= 12) {
      setViewYear(parsedValue.year);
      setViewMonth(parsedValue.month);
      setYearGridStart(Math.floor(parsedValue.year / 15) * 15);
    } else {
      setViewYear(parsedToday.year);
      setViewMonth(parsedToday.month);
      setYearGridStart(Math.floor(parsedToday.year / 15) * 15);
    }
    updatePosition();
    setViewMode('days');
    setIsOpen(true);
  };

  const handleClose = () => {
    setIsOpen(false);
    setViewMode('days');
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (!isOpen) return;
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        handleClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isOpen && e.key === 'Escape') {
        handleClose();
      }
    };

    const handleScrollOrResize = () => {
      if (isOpen) updatePosition();
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
      window.addEventListener('resize', handleScrollOrResize);
      window.addEventListener('scroll', handleScrollOrResize, true);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen]);

  const handlePrevMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (viewMonth === 1) {
      setViewMonth(12);
      setViewYear(prev => prev - 1);
    } else {
      setViewMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (viewMonth === 12) {
      setViewMonth(1);
      setViewYear(prev => prev + 1);
    } else {
      setViewMonth(prev => prev + 1);
    }
  };

  const handlePrevYear = (e: React.MouseEvent) => {
    e.stopPropagation();
    setViewYear(prev => prev - 1);
  };

  const handleNextYear = (e: React.MouseEvent) => {
    e.stopPropagation();
    setViewYear(prev => prev + 1);
  };

  const formatYMD = (y: number, m: number, d: number) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${y}/${pad(m)}/${pad(d)}`;
  };

  const isDateDisabled = (y: number, m: number, d: number): boolean => {
    const candidate = formatYMD(y, m, d);
    if (minDate && compareShamsiDates(candidate, minDate) < 0) return true;
    if (maxDate && compareShamsiDates(candidate, maxDate) > 0) return true;
    return false;
  };

  const handleSelectDate = (y: number, m: number, d: number) => {
    if (isDateDisabled(y, m, d)) return;
    const selected = formatYMD(y, m, d);
    onChange(selected);
    handleClose();
  };

  const handleSelectToday = () => {
    if (isDateDisabled(parsedToday.year, parsedToday.month, parsedToday.day)) return;
    onChange(todayStr);
    handleClose();
  };

  const handleSelectFirstOfMonth = () => {
    handleSelectDate(viewYear, viewMonth, 1);
  };

  const handleSelectEndOfMonth = () => {
    const lastDay = getDaysInShamsiMonth(viewYear, viewMonth);
    handleSelectDate(viewYear, viewMonth, lastDay);
  };

  const handleClear = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    onChange('');
    handleClose();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const formatted = formatShamsiDate(e.target.value);
    onChange(formatted);
  };

  // Calendar Grid Calculations
  const daysInCurrentMonth = getDaysInShamsiMonth(viewYear, viewMonth);
  const firstDayOfWeek = getFirstDayOfWeekInShamsiMonth(viewYear, viewMonth); // 0 = Sat, 6 = Fri

  const prevMonth = viewMonth === 1 ? 12 : viewMonth - 1;
  const prevYear = viewMonth === 1 ? viewYear - 1 : viewYear;
  const daysInPrevMonth = getDaysInShamsiMonth(prevYear, prevMonth);

  const nextMonth = viewMonth === 12 ? 1 : viewMonth + 1;
  const nextYear = viewMonth === 12 ? viewYear + 1 : viewYear;

  const prevDays: number[] = [];
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    prevDays.push(daysInPrevMonth - i);
  }

  const currentDays: number[] = [];
  for (let d = 1; d <= daysInCurrentMonth; d++) {
    currentDays.push(d);
  }

  const totalDisplayed = prevDays.length + currentDays.length;
  const nextDaysCount = totalDisplayed % 7 === 0 ? 0 : 7 - (totalDisplayed % 7);
  const nextDays: number[] = [];
  for (let d = 1; d <= nextDaysCount; d++) {
    nextDays.push(d);
  }

  const isDayToday = (d: number) =>
    parsedToday.year === viewYear && parsedToday.month === viewMonth && parsedToday.day === d;

  const isDaySelected = (d: number) =>
    Boolean(
      parsedValue &&
        parsedValue.year === viewYear &&
        parsedValue.month === viewMonth &&
        parsedValue.day === d
    );

  // Active display date for top banner (selected value if valid, otherwise today)
  const activeDisplayDate =
    parsedValue && parsedValue.month >= 1 && parsedValue.month <= 12 && parsedValue.day >= 1 && parsedValue.day <= 31
      ? parsedValue
      : parsedToday;

  const activePersianText = getFullPersianDateText(
    activeDisplayDate.year,
    activeDisplayDate.month,
    activeDisplayDate.day
  );
  const activeGregorianText = getGregorianEquivalent(
    activeDisplayDate.year,
    activeDisplayDate.month,
    activeDisplayDate.day
  );
  const currentSeason = getSeasonInfo(viewMonth);
  const isCurrentViewLeap = isLeapJalaaliYear(viewYear);

  return (
    <div className={`relative inline-block w-full text-right ${className}`} ref={containerRef} dir="rtl">
      {label && (
        <label className="block text-[11px] font-bold text-stone-600 mb-1.5 flex items-center justify-between">
          <span>
            {label}
            {required && <span className="text-rose-500 mr-1">*</span>}
          </span>
          {value && (
            <span className="text-[10px] text-amber-700 font-mono bg-amber-50 px-1.5 py-0.5 rounded-md border border-amber-200/60">
              {value}
            </span>
          )}
        </label>
      )}

      <div className="relative flex items-center group">
        <input
          type="text"
          value={value}
          onChange={handleInputChange}
          onClick={handleOpen}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={readOnly}
          className={`w-full py-2.5 px-3.5 pr-10 pl-8 bg-white border border-stone-200/90 rounded-xl text-xs font-bold text-stone-800 placeholder-stone-400 outline-none transition-all hover:border-amber-400/80 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15 disabled:bg-stone-100 disabled:cursor-not-allowed ${inputClassName} ${
            isOpen ? 'border-amber-500 ring-2 ring-amber-500/15' : ''
          } ${error ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15' : ''}`}
        />

        {/* Calendar Trigger Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (isOpen) handleClose();
            else handleOpen();
          }}
          disabled={disabled || readOnly}
          title="باز کردن تقویم شمسی"
          className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg transition-all disabled:opacity-50 ${
            isOpen
              ? 'bg-amber-500 text-white shadow-sm'
              : value
              ? 'text-amber-600 hover:bg-amber-50'
              : 'text-stone-400 hover:text-amber-600 hover:bg-stone-100'
          }`}
        >
          <CalendarIcon size={15} />
        </button>

        {/* Clear Button */}
        {value && showClearButton && !disabled && !readOnly && (
          <button
            type="button"
            onClick={handleClear}
            title="پاک کردن تاریخ"
            className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {error && <p className="mt-1 text-[10px] text-rose-500 font-bold">{error}</p>}

      {/* Calendar Popover via Portal */}
      {isOpen &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            dir="rtl"
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: '316px',
              zIndex: 999999,
            }}
            className="bg-white rounded-2xl shadow-[0_20px_50px_-12px_rgba(28,25,23,0.28)] border border-[#e5ded0] overflow-hidden text-stone-800 select-none animate-in fade-in zoom-in-95 duration-150 font-sans"
          >
            {/* Top Banner: Full Persian Date + Season + Gregorian Equivalent */}
            <div className="bg-gradient-to-l from-[#faf8f4] via-[#f7f3eb] to-[#faf8f4] border-b border-[#ece5d8] px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0 shadow-sm shadow-amber-500/50" />
                  <span className="text-[11px] font-black text-stone-800 truncate">
                    {parsedValue ? activePersianText : `امروز: ${activePersianText}`}
                  </span>
                </div>
                <span
                  className="text-[10px] font-mono font-bold text-stone-500 bg-white/90 px-2 py-0.5 rounded-md border border-[#e5ded0] shrink-0"
                  dir="ltr"
                >
                  {activeGregorianText}
                </span>
              </div>

              {/* Sub-header badges: Season & Leap year status */}
              <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-[#ece5d8]/70">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${currentSeason.badgeClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${currentSeason.dotClass}`} />
                    فصل {currentSeason.name}
                  </span>
                  {isCurrentViewLeap && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-purple-50 text-purple-700 border border-purple-200/70">
                      <Sparkles size={10} />
                      کبیسه
                    </span>
                  )}
                </div>

                {/* Quick Presets */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleSelectFirstOfMonth}
                    className="px-1.5 py-0.5 text-[9.5px] font-bold text-stone-600 hover:text-amber-700 bg-white hover:bg-amber-50 border border-stone-200/80 hover:border-amber-300 rounded-md transition-colors cursor-pointer"
                    title="انتخاب روز اول ماه جاری"
                  >
                    اول ماه
                  </button>
                  <button
                    type="button"
                    onClick={handleSelectEndOfMonth}
                    className="px-1.5 py-0.5 text-[9.5px] font-bold text-stone-600 hover:text-amber-700 bg-white hover:bg-amber-50 border border-stone-200/80 hover:border-amber-300 rounded-md transition-colors cursor-pointer"
                    title={`انتخاب روز آخر ماه (${daysInCurrentMonth}ام)`}
                  >
                    آخر ماه ({daysInCurrentMonth})
                  </button>
                </div>
              </div>
            </div>

            <div className="p-3">
              {/* Navigation Bar */}
              <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-stone-100">
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={handlePrevYear}
                    title="سال قبل"
                    className="p-1.5 hover:bg-stone-100 rounded-lg text-stone-400 hover:text-amber-600 transition-colors cursor-pointer"
                  >
                    <ChevronsRight size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    title="ماه قبل"
                    className="p-1.5 hover:bg-stone-100 rounded-lg text-stone-600 hover:text-amber-600 transition-colors cursor-pointer"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>

                {/* Month & Year Interactive Pills */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setViewMode(viewMode === 'months' ? 'days' : 'months')}
                    className={`px-2.5 py-1 text-xs font-black rounded-xl border transition-all cursor-pointer ${
                      viewMode === 'months'
                        ? 'bg-amber-500 text-white border-amber-600 shadow-sm'
                        : 'bg-[#faf8f4] hover:bg-amber-50 text-stone-800 border-[#e5ded0] hover:border-amber-300'
                    }`}
                  >
                    {SHAMSI_MONTH_NAMES[viewMonth - 1]}
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode(viewMode === 'years' ? 'days' : 'years')}
                    className={`px-2.5 py-1 text-xs font-black font-mono rounded-xl border transition-all cursor-pointer ${
                      viewMode === 'years'
                        ? 'bg-amber-500 text-white border-amber-600 shadow-sm'
                        : 'bg-[#faf8f4] hover:bg-amber-50 text-stone-800 border-[#e5ded0] hover:border-amber-300'
                    }`}
                  >
                    {viewYear}
                  </button>
                </div>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={handleNextMonth}
                    title="ماه بعد"
                    className="p-1.5 hover:bg-stone-100 rounded-lg text-stone-600 hover:text-amber-600 transition-colors cursor-pointer"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextYear}
                    title="سال بعد"
                    className="p-1.5 hover:bg-stone-100 rounded-lg text-stone-400 hover:text-amber-600 transition-colors cursor-pointer"
                  >
                    <ChevronsLeft size={15} />
                  </button>
                </div>
              </div>

              {/* VIEW 1: DAYS GRID */}
              {viewMode === 'days' && (
                <>
                  {/* Week Day Headers */}
                  <div className="grid grid-cols-7 gap-1 text-center mb-1.5 bg-[#faf8f4] rounded-xl py-1.5 border border-[#ece5d8]/80">
                    {SHAMSI_WEEK_DAYS.map((w, idx) => (
                      <div
                        key={w.key}
                        className={`text-[10.5px] font-black ${
                          idx === 6 ? 'text-rose-500' : 'text-stone-500'
                        }`}
                        title={w.full}
                      >
                        {w.short}
                      </div>
                    ))}
                  </div>

                  {/* Days Matrix */}
                  <div className="grid grid-cols-7 gap-1 text-center">
                    {/* Previous Month Muted Days (Clickable) */}
                    {prevDays.map((d) => (
                      <button
                        key={`prev-${d}`}
                        type="button"
                        onClick={() => handleSelectDate(prevYear, prevMonth, d)}
                        className="h-8 w-8 mx-auto flex items-center justify-center rounded-xl text-[11px] font-medium text-stone-300 hover:text-stone-500 hover:bg-stone-50 transition-colors cursor-pointer"
                        title={`${d} ${SHAMSI_MONTH_NAMES[prevMonth - 1]} ${prevYear}`}
                      >
                        {d}
                      </button>
                    ))}

                    {/* Current Month Days */}
                    {currentDays.map((d) => {
                      const isSelected = isDaySelected(d);
                      const isToday = isDayToday(d);
                      const dow = getDayOfWeekIndex(viewYear, viewMonth, d);
                      const isFriday = dow === 6;
                      const disabledDay = isDateDisabled(viewYear, viewMonth, d);

                      return (
                        <button
                          key={`day-${d}`}
                          type="button"
                          disabled={disabledDay}
                          onClick={() => handleSelectDate(viewYear, viewMonth, d)}
                          className={`relative h-8 w-8 mx-auto flex flex-col items-center justify-center rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            disabledDay
                              ? 'opacity-30 cursor-not-allowed text-stone-300'
                              : isSelected
                              ? 'bg-gradient-to-br from-amber-500 to-amber-600 text-white shadow-md shadow-amber-500/30 font-black scale-105 ring-2 ring-amber-200'
                              : isToday
                              ? 'border-2 border-amber-500 text-amber-800 bg-amber-50/80 font-black hover:bg-amber-100'
                              : isFriday
                              ? 'text-rose-600 bg-rose-50/40 hover:bg-rose-100/70 font-bold'
                              : 'text-stone-700 hover:bg-[#faf8f4] hover:border hover:border-[#e5ded0] hover:text-stone-900'
                          }`}
                        >
                          <span>{d}</span>
                          {isToday && !isSelected && (
                            <span className="w-1 h-1 rounded-full bg-amber-500 absolute bottom-0.5" />
                          )}
                        </button>
                      );
                    })}

                    {/* Next Month Muted Days (Clickable) */}
                    {nextDays.map((d) => (
                      <button
                        key={`next-${d}`}
                        type="button"
                        onClick={() => handleSelectDate(nextYear, nextMonth, d)}
                        className="h-8 w-8 mx-auto flex items-center justify-center rounded-xl text-[11px] font-medium text-stone-300 hover:text-stone-500 hover:bg-stone-50 transition-colors cursor-pointer"
                        title={`${d} ${SHAMSI_MONTH_NAMES[nextMonth - 1]} ${nextYear}`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {/* VIEW 2: MONTHS SELECTOR (Categorized by Season) */}
              {viewMode === 'months' && (
                <div className="grid grid-cols-3 gap-2 py-1">
                  {SHAMSI_MONTH_NAMES.map((mName, idx) => {
                    const monthNum = idx + 1;
                    const isSelected = viewMonth === monthNum;
                    const isCurrent = parsedToday.month === monthNum && parsedToday.year === viewYear;
                    const season = getSeasonInfo(monthNum);
                    return (
                      <button
                        key={mName}
                        type="button"
                        onClick={() => {
                          setViewMonth(monthNum);
                          setViewMode('days');
                        }}
                        className={`py-2.5 px-2 text-xs font-bold rounded-xl border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'bg-gradient-to-br from-amber-500 to-amber-600 text-white border-amber-600 font-black shadow-md shadow-amber-500/20'
                            : isCurrent
                            ? 'border-amber-500 text-amber-800 bg-amber-50 font-black'
                            : 'bg-[#faf8f4] hover:bg-stone-100 text-stone-700 border-[#ece5d8]'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isSelected ? 'bg-white' : season.dotClass
                          }`}
                        />
                        <span>{mName}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* VIEW 3: YEARS SELECTOR */}
              {viewMode === 'years' && (
                <div>
                  <div className="flex items-center justify-between px-2.5 py-1.5 mb-2 bg-[#faf8f4] border border-[#ece5d8] rounded-xl text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setYearGridStart((prev) => prev - 15)}
                      className="p-1 hover:bg-stone-200/70 rounded-lg text-stone-600 cursor-pointer"
                      title="۱۵ سال قبل"
                    >
                      <ChevronRight size={15} />
                    </button>
                    <span className="font-mono text-stone-700 font-black">
                      {yearGridStart} — {yearGridStart + 14}
                    </span>
                    <button
                      type="button"
                      onClick={() => setYearGridStart((prev) => prev + 15)}
                      className="p-1 hover:bg-stone-200/70 rounded-lg text-stone-600 cursor-pointer"
                      title="۱۵ سال بعد"
                    >
                      <ChevronLeft size={15} />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 py-0.5">
                    {Array.from({ length: 15 }).map((_, i) => {
                      const y = yearGridStart + i;
                      const isSelected = viewYear === y;
                      const isCurrent = parsedToday.year === y;
                      return (
                        <button
                          key={y}
                          type="button"
                          onClick={() => {
                            setViewYear(y);
                            setViewMode('months');
                          }}
                          className={`py-2 text-xs font-mono font-bold rounded-xl border transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-gradient-to-br from-amber-500 to-amber-600 text-white border-amber-600 font-black shadow-md'
                              : isCurrent
                              ? 'border-amber-500 text-amber-800 bg-amber-50 font-black'
                              : 'bg-[#faf8f4] hover:bg-stone-100 text-stone-700 border-[#ece5d8]'
                          }`}
                        >
                          {y}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Footer Actions */}
              <div className="mt-3 pt-2.5 border-t border-[#ece5d8] flex items-center justify-between text-[11px] font-bold">
                <div className="flex items-center gap-1.5">
                  {showTodayButton && (
                    <button
                      type="button"
                      onClick={handleSelectToday}
                      className="px-2.5 py-1.5 text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200/80 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
                    >
                      <CalendarDays size={13} className="text-amber-600" />
                      <span>امروز ({todayStr})</span>
                    </button>
                  )}
                  {showClearButton && value && (
                    <button
                      type="button"
                      onClick={() => handleClear()}
                      className="px-2 py-1.5 text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                    >
                      حذف
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3 py-1.5 text-stone-600 bg-stone-100 hover:bg-stone-200/80 rounded-xl transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <Check size={12} />
                  <span>بستن</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default ShamsiDatePicker;
