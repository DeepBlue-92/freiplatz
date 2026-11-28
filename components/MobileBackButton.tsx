import React from "react";
import { ArrowLeft } from "lucide-react";

interface MobileBackButtonProps {
  onClick: () => void;
  label?: string;
  variant?: "primary" | "light";
  size?: "compact" | "tall";
  className?: string;
  title?: string;
  ariaLabel?: string;
}

export const MobileBackButton: React.FC<MobileBackButtonProps> = ({
  onClick,
  label = "Zurück",
  variant = "primary",
  size = "compact",
  className = "",
  title,
  ariaLabel,
}) => {
  const variantClasses =
    variant === "light"
      ? "text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 shadow-xs"
      : "text-white bg-white/10 hover:bg-white/20 border border-white/15 backdrop-blur-sm";

  const sizeClass = size === "tall" ? "h-10" : "h-9";

  return (
    <button
      type="button"
      onClick={onClick}
      title={title || label}
      aria-label={ariaLabel || label}
      className={`relative ${sizeClass} px-3 rounded-lg flex items-center justify-center gap-1.5 font-black uppercase text-[9.5px] tracking-wider transition-all active:scale-95 cursor-pointer outline-none shrink-0 select-none after:content-[''] after:absolute after:-inset-1.5 ${variantClasses} ${className}`}
    >
      <ArrowLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={2.25} />
      <span>{label}</span>
    </button>
  );
};
