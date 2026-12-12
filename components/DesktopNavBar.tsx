import React, { useState, useRef, useLayoutEffect, useEffect, useCallback, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import { ChevronDown } from "lucide-react";

export interface DesktopNavItem {
  id: string;
  label: string;
  IconComponent: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  show: boolean;
}

interface DesktopNavBarProps {
  navKey: string;
  items: DesktopNavItem[];
  activeView: string;
  onSelectView: (viewId: string) => void;
  moreLabel: string;
  primaryColor?: string;
}

export const DesktopNavBar: React.FC<DesktopNavBarProps> = ({
  navKey,
  items,
  activeView,
  onSelectView,
  moreLabel,
  primaryColor,
}) => {
  const visibleItems = useMemo(() => items.filter((item) => item.show), [items]);
  const [visibleCount, setVisibleCount] = useState<number>(visibleItems.length);
  const [isMehrDropdownOpen, setIsMehrDropdownOpen] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const dropdownWrapperRef = useRef<HTMLDivElement | null>(null);
  const mehrDropdownTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleMehrMouseEnter = () => {
    if (mehrDropdownTimeoutRef.current) {
      clearTimeout(mehrDropdownTimeoutRef.current);
      mehrDropdownTimeoutRef.current = null;
    }
    setIsMehrDropdownOpen(true);
  };

  const handleMehrMouseLeave = () => {
    if (mehrDropdownTimeoutRef.current) {
      clearTimeout(mehrDropdownTimeoutRef.current);
    }
    mehrDropdownTimeoutRef.current = setTimeout(() => {
      setIsMehrDropdownOpen(false);
    }, 200);
  };

  const closeMehrDropdown = useCallback(() => {
    if (mehrDropdownTimeoutRef.current) {
      clearTimeout(mehrDropdownTimeoutRef.current);
      mehrDropdownTimeoutRef.current = null;
    }
    setIsMehrDropdownOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      if (mehrDropdownTimeoutRef.current) {
        clearTimeout(mehrDropdownTimeoutRef.current);
      }
    };
  }, []);

  const recalculate = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const availableWidth = container.clientWidth;
    if (availableWidth <= 0) return;

    const countTotal = visibleItems.length;
    if (countTotal === 0) {
      setVisibleCount(0);
      return;
    }

    // Pill padding (p-0.5 => 4px) + border (2px) + 8px safety buffer
    const usableWidth = Math.max(0, availableWidth - 14);
    const GAP = 2; // gap-0.5

    const itemWidths = visibleItems.map((_, idx) => {
      const el = itemRefs.current[idx];
      return el ? Math.ceil(el.getBoundingClientRect().width) : 0;
    });

    const totalAllWidth =
      itemWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, countTotal - 1) * GAP;

    if (totalAllWidth <= usableWidth) {
      setVisibleCount((prev) => (prev === countTotal ? prev : countTotal));
      return;
    }

    const measuredMoreWidth = moreRef.current
      ? Math.ceil(moreRef.current.getBoundingClientRect().width)
      : 72;
    const budgetWithMore = Math.max(0, usableWidth - measuredMoreWidth - GAP);

    let usedWidth = 0;
    let fitCount = 0;
    for (let i = 0; i < countTotal; i++) {
      const nextCost = itemWidths[i] + (i > 0 ? GAP : 0);
      if (usedWidth + nextCost <= budgetWithMore) {
        usedWidth += nextCost;
        fitCount++;
      } else {
        break;
      }
    }

    setVisibleCount((prev) => (prev === fitCount ? prev : fitCount));
  }, [visibleItems]);

  useLayoutEffect(() => {
    recalculate();
  }, [recalculate, moreLabel]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let rafId: number | null = null;
    const scheduleRecalc = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        recalculate();
      });
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(scheduleRecalc);
      ro.observe(container);
    }

    window.addEventListener("resize", scheduleRecalc);
    if (document.fonts?.ready) {
      document.fonts.ready.then(scheduleRecalc).catch(() => {});
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener("resize", scheduleRecalc);
    };
  }, [recalculate]);

  // Close dropdown if everything fits again
  const clampedVisibleCount = Math.min(visibleCount, visibleItems.length);
  const barItems = visibleItems.slice(0, clampedVisibleCount);
  const overflowItems = visibleItems.slice(clampedVisibleCount);
  const hasDropdownItems = overflowItems.length > 0;
  const isDropdownActive = overflowItems.some((item) => item.id === activeView);

  useEffect(() => {
    if (!hasDropdownItems && isMehrDropdownOpen) {
      closeMehrDropdown();
    }
  }, [hasDropdownItems, isMehrDropdownOpen, closeMehrDropdown]);

  if (visibleItems.length === 0) return null;

  return (
    <div ref={containerRef} className="hidden lg:flex items-center w-full min-w-0 relative">
      {/* Unsichtbare Mess-Zeile: bestimmt die natürliche Breite aller aktiven Punkte inkl. Bold-Reserve */}
      <div
        aria-hidden="true"
        className="fixed -top-[9999px] -left-[9999px] invisible pointer-events-none flex items-center gap-0.5 p-0.5 whitespace-nowrap"
      >
        {visibleItems.map((item, idx) => {
          const IconComp = item.IconComponent;
          return (
            <div
              key={item.id}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              className="flex items-center justify-center px-3 h-[26px] text-[10px] font-bold tracking-wide shrink-0"
            >
              <span className="flex items-center justify-center gap-1.5 leading-none">
                <IconComp
                  className={`w-3.5 h-3.5 shrink-0 ${item.id === "guests" ? "scale-110" : ""}`}
                />
                <span>{item.label}</span>
              </span>
            </div>
          );
        })}
        <div
          ref={moreRef}
          className="flex items-center justify-center px-3 h-[26px] text-[10px] font-bold tracking-wide shrink-0"
        >
          <span className="flex items-center justify-center gap-1.5 leading-none">
            <span>{moreLabel}</span>
            <ChevronDown className="w-3 h-3 shrink-0" />
          </span>
        </div>
      </div>

      <motion.nav
        key={navKey}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        className="inline-flex max-w-full bg-white/10 p-0.5 rounded-full shadow-sm gap-0.5 backdrop-blur-sm border border-white/10 relative items-center h-8"
      >
        {barItems.map((item) => {
          const isActive = activeView === item.id;
          const IconComp = item.IconComponent;
          return (
            <motion.button
              layout
              transition={{ layout: { duration: 0.25, ease: "easeInOut" } }}
              key={item.id}
              onClick={() => {
                onSelectView(item.id);
                closeMehrDropdown();
              }}
              className={`relative flex items-center justify-center px-3 h-[26px] text-[10px] font-medium tracking-wide rounded-full transition-colors cursor-pointer outline-none shrink-0 whitespace-nowrap ${
                isActive
                  ? "text-white font-bold"
                  : "text-white/70 hover:text-white/90 hover:bg-white/5"
              }`}
            >
              {isActive && (
                <motion.div
                  layoutId="desktopNavIndicatorMain"
                  className="absolute inset-0 bg-white/20 rounded-full"
                  transition={{ type: "spring", stiffness: 400, damping: 40 }}
                />
              )}
              <span className="relative z-10 flex items-center justify-center gap-1.5 leading-none">
                <IconComp
                  className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                    isActive ? "text-white" : "text-white/70"
                  } ${item.id === "guests" ? "scale-110 -translate-y-[1px]" : ""}`}
                  strokeWidth={isActive ? 2.25 : 1.8}
                />
                <AnimatePresence mode="wait">
                  <motion.span
                    className="inline-flex items-center leading-none"
                    key={item.label}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                  >
                    {item.label}
                  </motion.span>
                </AnimatePresence>
              </span>
            </motion.button>
          );
        })}

        {hasDropdownItems && (
          <div
            ref={dropdownWrapperRef}
            className="relative shrink-0"
            onMouseEnter={handleMehrMouseEnter}
            onMouseLeave={handleMehrMouseLeave}
          >
            <motion.button
              layout
              transition={{ layout: { duration: 0.25, ease: "easeInOut" } }}
              onClick={() => {
                if (isMehrDropdownOpen) {
                  closeMehrDropdown();
                } else {
                  handleMehrMouseEnter();
                }
              }}
              className={`relative flex items-center justify-center px-3 h-[26px] text-[10px] font-medium tracking-wide rounded-full transition-colors cursor-pointer outline-none shrink-0 whitespace-nowrap ${
                isDropdownActive
                  ? "text-white font-bold"
                  : "text-white/70 hover:text-white/90 hover:bg-white/5"
              }`}
            >
              {isDropdownActive && (
                <motion.div
                  layoutId="desktopNavIndicatorDropdown"
                  className="absolute inset-0 bg-white/20 rounded-full"
                  transition={{ type: "spring", stiffness: 400, damping: 40 }}
                />
              )}
              <span className="relative z-10 flex items-center justify-center gap-1.5">
                <AnimatePresence mode="wait">
                  <motion.span
                    key={moreLabel}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                  >
                    {moreLabel}
                  </motion.span>
                </AnimatePresence>
                <ChevronDown
                  className={`w-3 h-3 transition-transform duration-200 ${
                    isMehrDropdownOpen ? "rotate-180" : ""
                  }`}
                  strokeWidth={1.8}
                />
              </span>
            </motion.button>

            <AnimatePresence>
              {isMehrDropdownOpen && (
                <>
                  <div
                    className="fixed inset-0 z-[90] bg-transparent"
                    onClick={closeMehrDropdown}
                  />
                  <motion.div
                    initial={{ opacity: 0, y: -4, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.97 }}
                    transition={{ duration: 0.15, ease: "easeOut" }}
                    className="absolute right-0 top-full pt-2 w-48 z-[100]"
                  >
                    <div
                      className="rounded-xl shadow-xl p-1.5 border border-white/20 backdrop-blur-md flex flex-col gap-0.5"
                      style={{ backgroundColor: primaryColor || "#1b4332" }}
                    >
                      {overflowItems.map((item) => {
                        const isActive = activeView === item.id;
                        const DropdownIconComp = item.IconComponent;
                        return (
                          <button
                            key={item.id}
                            onClick={() => {
                              onSelectView(item.id);
                              closeMehrDropdown();
                            }}
                            className={`w-full text-left px-3 py-2 text-[10px] font-medium tracking-wide rounded-lg flex items-center gap-2 transition-colors cursor-pointer ${
                              isActive
                                ? "bg-white/20 text-white font-bold shadow-xs"
                                : "text-white/80 hover:text-white hover:bg-white/10"
                            }`}
                          >
                            <DropdownIconComp
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isActive ? "text-white" : "text-white/70"
                              } ${item.id === "guests" ? "scale-110 -translate-y-[1px]" : ""}`}
                              strokeWidth={isActive ? 2.25 : 1.8}
                            />
                            <span className="leading-none flex items-center">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        )}
      </motion.nav>
    </div>
  );
};
