import React from "react";

export interface TimeOption {
  value: string;
  label: string;
}

export interface BookingTimeRangeCardProps {
  startLabel: string;
  endLabel: string;
  startValue: string;
  endValue: string;
  startOptions: TimeOption[];
  endOptions: TimeOption[];
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
  startDisabled?: boolean;
  endDisabled?: boolean;
  dimmed?: boolean;
  focusBorderClass?: string;
  cardClassName?: string;
  fullDayToggle?: {
    checked: boolean;
    disabled?: boolean;
    label: string;
    onChange: (checked: boolean) => void;
  };
}

export const BookingTimeRangeCard: React.FC<BookingTimeRangeCardProps> = ({
  startLabel,
  endLabel,
  startValue,
  endValue,
  startOptions,
  endOptions,
  onStartChange,
  onEndChange,
  startDisabled = false,
  endDisabled = false,
  dimmed = false,
  focusBorderClass = "focus:border-[var(--color-primary)]",
  cardClassName = "bg-white border-slate-200",
  fullDayToggle,
}) => {
  return (
    <div
      className={`p-3 rounded-xl border shrink-0 shadow-sm space-y-2.5 font-sans transition-all ${cardClassName}`}
    >
      <div
        className={`grid grid-cols-2 gap-3 transition-opacity duration-200 ${
          dimmed ? "opacity-40 pointer-events-none select-none" : "opacity-100"
        }`}
      >
        <div>
          <label className="block text-[10px] font-black text-slate-600 uppercase tracking-wider mb-1">
            {startLabel}
          </label>
          <div className="relative">
            <select
              value={startValue}
              disabled={startDisabled}
              onChange={(e) => onStartChange(e.target.value)}
              className={`w-full h-8 px-3 py-1 pr-8 border-2 border-slate-300 rounded-lg bg-white text-sm outline-none ${focusBorderClass} transition-colors appearance-none cursor-pointer text-slate-800 disabled:opacity-60 disabled:bg-slate-100 disabled:cursor-not-allowed font-sans font-medium`}
            >
              {startOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <i className="fa-solid fa-chevron-down absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none text-xs" />
          </div>
        </div>

        <div>
          <label className="block text-[10px] font-black text-slate-600 uppercase tracking-wider mb-1">
            {endLabel}
          </label>
          <div className="relative">
            <select
              value={endValue}
              disabled={endDisabled}
              onChange={(e) => onEndChange(e.target.value)}
              className={`w-full h-8 px-3 py-1 pr-8 border-2 border-slate-300 rounded-lg bg-white text-sm outline-none ${focusBorderClass} transition-colors appearance-none cursor-pointer text-slate-800 disabled:opacity-60 disabled:bg-slate-100 disabled:cursor-not-allowed font-sans font-medium`}
            >
              {endOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <i className="fa-solid fa-chevron-down absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none text-xs" />
          </div>
        </div>
      </div>

      {fullDayToggle && (
        <div className="pt-2 border-t border-slate-100">
          <label
            className={`flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none hover:text-slate-900 transition-colors ${
              fullDayToggle.disabled ? "opacity-60 cursor-not-allowed" : ""
            }`}
          >
            <input
              type="checkbox"
              checked={fullDayToggle.checked}
              disabled={fullDayToggle.disabled}
              onChange={(e) => fullDayToggle.onChange(e.target.checked)}
              className="w-4 h-4 rounded accent-slate-800 cursor-pointer"
            />
            <span>{fullDayToggle.label}</span>
          </label>
        </div>
      )}
    </div>
  );
};
