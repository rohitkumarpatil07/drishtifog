import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

const DEFAULT_DOTS = {
  CRITICAL: "#F43F5E",
  HIGH: "#F97316",
  MODERATE: "#EAB308",
  CLEAR: "#10B981",
};

export default function CheckpointSelect({
  checkpoints = [],
  value,
  onChange,
  dark = false,
  label = "",
  variant = "field", // "pill" | "field"
  align = "left", // "left" | "right"
}) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const rootRef = useRef(null);

  const selected =
    checkpoints.find((c) => c.checkpoint_id === value) || checkpoints[0] || null;

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggleOpen = () => {
    if (!open && rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUp(spaceBelow < 280 && rect.top > 280);
    }
    setOpen((v) => !v);
  };

  const isPill = variant === "pill";
  const selectedDot = DEFAULT_DOTS[selected?.severity] || "#635BFF";

  return (
    <div ref={rootRef} className={`relative ${isPill ? "inline-block" : "w-full"}`}>
      {isPill ? (
        <button
          type="button"
          onClick={toggleOpen}
          aria-expanded={open}
          className={`flex items-center justify-between gap-2.5 px-4 py-2 rounded-full text-xs font-semibold border transition-all focus:outline-none ${
            dark
              ? open
                ? "bg-[#121726] border-[#635BFF] ring-2 ring-[#635BFF]/35 text-white"
                : "bg-[#121726] border-slate-700 hover:border-indigo-400/70 text-white"
              : open
              ? "bg-[#F4F6FC] border-[#635BFF] ring-2 ring-[#635BFF]/25 text-[#181A2A]"
              : "bg-[#F4F6FC] border-indigo-100 hover:border-[#635BFF]/50 text-[#181A2A]"
          }`}
        >
          <span className="flex items-center gap-2 truncate max-w-[230px] sm:max-w-[280px]">
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: selectedDot }}
            />
            <span className="truncate">
              {selected ? `${selected.name} (${selected.highway})` : "Select checkpoint"}
            </span>
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
              open ? "rotate-180 text-[#635BFF]" : dark ? "text-slate-400" : "text-slate-500"
            }`}
          />
        </button>
      ) : (
        <button
          type="button"
          onClick={toggleOpen}
          aria-expanded={open}
          className={`w-full text-left rounded-2xl p-3.5 border transition-all focus:outline-none ${
            dark
              ? open
                ? "bg-[#121726] border-[#635BFF] ring-2 ring-[#635BFF]/35"
                : "bg-[#121726] border-slate-700/60 hover:border-indigo-400/60"
              : open
              ? "bg-[#F4F6FC] border-[#635BFF] ring-2 ring-[#635BFF]/25"
              : "bg-[#F4F6FC] border-indigo-100/90 hover:border-[#635BFF]/50"
          }`}
        >
          {label && (
            <div
              className={`text-[10px] font-bold uppercase tracking-wider mb-1 ${
                dark ? "text-slate-400" : "text-slate-500"
              }`}
            >
              {label}
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span
              className={`flex items-center gap-2 text-xs font-bold truncate ${
                dark ? "text-white" : "text-[#181A2A]"
              }`}
            >
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: selectedDot }}
              />
              <span className="truncate">
                {selected ? `${selected.name} (${selected.highway})` : "Select checkpoint"}
              </span>
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                open ? "rotate-180 text-[#635BFF]" : dark ? "text-slate-400" : "text-slate-500"
              }`}
            />
          </div>
        </button>
      )}

      {/* Custom Soft-Rounded Floating Menu */}
      {open && (
        <div
          className={`absolute z-[500] ${
            openUp ? "bottom-full mb-2" : "top-full mt-2"
          } ${align === "right" ? "right-0" : "left-0"} ${
            isPill ? "w-[290px] sm:w-[320px]" : "w-full min-w-[260px]"
          } rounded-[22px] p-1.5 border max-h-72 overflow-y-auto transition-all ${
            dark
              ? "bg-[#1A2033] border-slate-700/90 shadow-[0_20px_48px_-12px_rgba(0,0,0,0.75)]"
              : "bg-white border-indigo-100 shadow-[0_20px_48px_-12px_rgba(72,82,138,0.24)]"
          }`}
        >
          <div className="space-y-0.5">
            {checkpoints.map((cp) => {
              const isSelected = cp.checkpoint_id === value;
              const dotColor = DEFAULT_DOTS[cp.severity] || "#635BFF";
              return (
                <button
                  key={cp.checkpoint_id}
                  type="button"
                  onClick={() => {
                    onChange(cp.checkpoint_id);
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-2.5 rounded-2xl flex items-center justify-between gap-2.5 text-left transition-colors ${
                    isSelected
                      ? "bg-[#635BFF] text-white shadow-sm shadow-indigo-500/30"
                      : dark
                      ? "text-slate-200 hover:bg-[#242C45]"
                      : "text-[#181A2A] hover:bg-[#F3F4FD]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: isSelected ? "#FFFFFF" : dotColor }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{cp.name}</div>
                      <div
                        className={`text-[10px] truncate ${
                          isSelected
                            ? "text-indigo-100"
                            : dark
                            ? "text-slate-400"
                            : "text-slate-500"
                        }`}
                      >
                        {cp.highway} &middot; {Math.round(cp.visibility_m)}m
                      </div>
                    </div>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 text-white shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
