import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import TripPlannerView from "./components/TripPlannerView.jsx";
import VideoLabView from "./components/VideoLabView.jsx";
import IncidentsView from "./components/IncidentsView.jsx";
import CheckpointSelect from "./components/CheckpointSelect.jsx";
import AskAIAssistant from "./components/AskAIAssistant.jsx";
import {
  Activity,
  AlertTriangle,
  ArrowUp,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  CloudFog,
  Compass,
  Crosshair,
  Database,
  Eye,
  FileText,
  Flame,
  Gauge,
  HardDrive,
  History,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  MapPin,
  Moon,
  Plus,
  Radio,
  RefreshCw,
  Route,
  Scan,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Sun,
  TrendingUp,
  Upload,
  Video,
  Volume2,
  Wind,
  Zap,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE ?? (import.meta.env.DEV ? "http://127.0.0.1:8000" : "");

const SEVERITY_STYLE = {
  CRITICAL: {
    hex: "#F43F5E",
    pillLight: "bg-rose-50 text-rose-600 border-rose-200",
    pillDark: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    bar: "bg-rose-500",
    label: "Critical",
  },
  HIGH: {
    hex: "#F97316",
    pillLight: "bg-orange-50 text-orange-600 border-orange-200",
    pillDark: "bg-orange-500/15 text-orange-300 border-orange-500/30",
    bar: "bg-orange-500",
    label: "High Fog",
  },
  MODERATE: {
    hex: "#EAB308",
    pillLight: "bg-amber-50 text-amber-700 border-amber-200",
    pillDark: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    bar: "bg-amber-400",
    label: "Moderate",
  },
  CLEAR: {
    hex: "#10B981",
    pillLight: "bg-emerald-50 text-emerald-700 border-emerald-200",
    pillDark: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    bar: "bg-emerald-500",
    label: "Clear",
  },
};

const ROAD_SURFACES = [
  { id: "wet", label: "Wet Winter", mu: 0.35 },
  { id: "dry", label: "Dry Asphalt", mu: 0.65 },
  { id: "dew", label: "Heavy Dew", mu: 0.22 },
];

function RingGauge({ value, color, label, sublabel, dark }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const r = 24;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;

  return (
    <div className="flex items-center gap-3.5">
      <div className="relative h-16 w-16 shrink-0">
        <svg viewBox="0 0 60 60" className="h-16 w-16 -rotate-90">
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke={dark ? "#273049" : "#ECEFFA"}
            strokeWidth="5.5"
          />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            className="transition-all duration-500"
          />
        </svg>
        <div
          className={`absolute inset-0 flex items-center justify-center text-xs font-extrabold ${
            dark ? "text-white" : "text-[#181A2A]"
          }`}
        >
          {pct}%
        </div>
      </div>
      <div className="min-w-0">
        <div className={`text-xs font-bold truncate ${dark ? "text-white" : "text-[#181A2A]"}`}>
          {label}
        </div>
        <div className={`text-[11px] mt-0.5 ${dark ? "text-slate-400" : "text-slate-500"}`}>
          {sublabel}
        </div>
      </div>
    </div>
  );
}

function ForecastCurve({ data, dark }) {
  const fallback = [
    { time: "00:00", visibility_m: 110, humidity_pct: 95 },
    { time: "02:00", visibility_m: 75, humidity_pct: 97 },
    { time: "04:00", visibility_m: 55, humidity_pct: 98 },
    { time: "06:00", visibility_m: 48, humidity_pct: 98 },
    { time: "08:00", visibility_m: 140, humidity_pct: 92 },
    { time: "10:00", visibility_m: 420, humidity_pct: 80 },
    { time: "12:00", visibility_m: 760, humidity_pct: 66 },
    { time: "14:00", visibility_m: 840, humidity_pct: 62 },
    { time: "16:00", visibility_m: 670, humidity_pct: 69 },
    { time: "18:00", visibility_m: 340, humidity_pct: 82 },
    { time: "20:00", visibility_m: 180, humidity_pct: 90 },
    { time: "22:00", visibility_m: 130, humidity_pct: 94 },
  ];

  const rows = data && data.length ? data : fallback;
  const getCurrentIstHour = () => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const hr = Number(parts.find((p) => p.type === "hour")?.value ?? 12);
    return Number.isFinite(hr) ? hr % 24 : 12;
  };
  const findNearestHourIdx = (list) => {
    const curH = getCurrentIstHour();
    let bestI = 0;
    let bestDiff = 99;
    list.forEach((r, i) => {
      const hNum = parseInt(String(r.time || "0").slice(0, 2), 10);
      const diff = Math.abs(hNum - curH);
      if (!Number.isNaN(hNum) && diff < bestDiff) {
        bestDiff = diff;
        bestI = i;
      }
    });
    return bestI;
  };
  const todayIstLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(new Date());
  const nowIdx = useMemo(() => findNearestHourIdx(rows), [rows]);
  const [selectedIdx, setSelectedIdx] = useState(() => findNearestHourIdx(rows));
  const [hoverIdx, setHoverIdx] = useState(null);
  const [showHumidity, setShowHumidity] = useState(true);

  const calcSafeSpeed = (vis) => {
    const g = 9.81;
    const mu = 0.35;
    const tr = 2.0;
    const effD = Math.max(12, vis / 1.25);
    const a = 1 / (2 * mu * g);
    const vMs = (-tr + Math.sqrt(tr * tr + 4 * a * effD)) / (2 * a);
    const clamped = Math.max(15, Math.min(100, vMs * 3.6));
    return Math.floor(clamped / 5) * 5;
  };

  const getSevKey = (vis) => {
    if (vis < 60) return "CRITICAL";
    if (vis < 150) return "HIGH";
    if (vis < 350) return "MODERATE";
    return "CLEAR";
  };

  const getHumidityStatus = (hum) => {
    if (hum >= 90) return { text: "Fog-Forming", cls: "text-rose-500" };
    if (hum >= 75) return { text: "Mist Likely", cls: "text-amber-500" };
    return { text: "Low Fog Risk", cls: "text-emerald-500" };
  };

  const w = 500;
  const h = 194;
  const padL = 46;
  const padR = 38;
  const padT = 32;
  const padB = 36;
  const maxV = Math.max(500, ...rows.map((r) => Number(r.visibility_m || 0)));

  const pts = rows.map((r, idx) => {
    const x = padL + (idx / Math.max(1, rows.length - 1)) * (w - padL - padR);
    const vis = Number(r.visibility_m || 0);
    const hum = Number(r.humidity_pct ?? Math.max(55, Math.min(98, Math.round(100 - vis / 22))));
    const y = h - padB - (Math.min(vis, maxV) / maxV) * (h - padT - padB);
    const yHum = h - padB - (Math.max(0, Math.min(100, hum)) / 100) * (h - padT - padB);
    return {
      idx,
      x,
      y,
      yHum,
      label: String(r.time || "").slice(0, 5),
      vis: Math.round(vis),
      hum: Math.round(hum),
      safeSpeed: calcSafeSpeed(vis),
      sevKey: getSevKey(vis),
    };
  });

  // Break visibility ties using Relative Humidity (higher RH = higher fog risk)
  const worstIdx = useMemo(() => {
    let idx = 0;
    pts.forEach((p, i) => {
      if (p.vis < pts[idx].vis || (p.vis === pts[idx].vis && p.hum > pts[idx].hum)) {
        idx = i;
      }
    });
    return idx;
  }, [rows]);

  const bestIdx = useMemo(() => {
    let idx = 0;
    pts.forEach((p, i) => {
      if (p.vis > pts[idx].vis || (p.vis === pts[idx].vis && p.hum < pts[idx].hum)) {
        idx = i;
      }
    });
    return idx;
  }, [rows]);

  useEffect(() => {
    if (selectedIdx >= pts.length) setSelectedIdx(worstIdx);
  }, [pts.length, selectedIdx, worstIdx]);

  const buildSmooth = (points, yKey) => {
    let d = `M ${points[0].x.toFixed(1)} ${points[0][yKey].toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const cx = ((points[i].x + points[i + 1].x) / 2).toFixed(1);
      d += ` C ${cx} ${points[i][yKey].toFixed(1)}, ${cx} ${points[i + 1][yKey].toFixed(1)}, ${points[i + 1].x.toFixed(1)} ${points[i + 1][yKey].toFixed(1)}`;
    }
    return d;
  };

  const line = buildSmooth(pts, "y");
  const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${h - padB} L ${pts[0].x.toFixed(1)} ${h - padB} Z`;
  const humLine = buildSmooth(pts, "yHum");
  const dangerY = h - padB - (Math.min(150, maxV) / maxV) * (h - padT - padB);

  const activePt = pts[Math.min(selectedIdx, pts.length - 1)] || pts[0];
  const activeSev = SEVERITY_STYLE[activePt.sevKey] || SEVERITY_STYLE.MODERATE;
  const humStatus = getHumidityStatus(activePt.hum);
  const delta150 = activePt.vis - 150;
  const stepW = (w - padL - padR) / Math.max(1, pts.length - 1);

  const visStr = activePt.vis >= 1000 ? `${(activePt.vis / 1000).toFixed(1)} km` : `${activePt.vis} m`;
  const pillText = `${activePt.label} IST | ${visStr} | ${activePt.hum}% RH`;
  const pillW = Math.max(158, pillText.length * 5.4 + 16);
  const pillX = Math.max(padL, Math.min(w - padR - pillW, activePt.x - pillW / 2));
  const pillY = activePt.y < padT + 28 ? activePt.y + 12 : activePt.y - 26;

  return (
    <div className="space-y-2.5">
      {/* Quick-Jump & Overlay Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedIdx(nowIdx)}
            className={`px-2.5 py-1 rounded-full font-bold transition ${
              selectedIdx === nowIdx
                ? "bg-[#635BFF] text-white"
                : dark
                ? "bg-slate-800 text-indigo-300 hover:bg-slate-700"
                : "bg-indigo-50 text-[#635BFF] hover:bg-indigo-100"
            }`}
          >
            Now ({pts[nowIdx]?.label})
          </button>
          <button
            type="button"
            onClick={() => setSelectedIdx(worstIdx)}
            className={`px-2.5 py-1 rounded-full font-bold transition ${
              selectedIdx === worstIdx
                ? "bg-rose-500 text-white"
                : dark
                ? "bg-slate-800 text-rose-300 hover:bg-slate-700"
                : "bg-rose-50 text-rose-600 hover:bg-rose-100"
            }`}
          >
            Peak Fog Risk ({pts[worstIdx]?.label})
          </button>
          <button
            type="button"
            onClick={() => setSelectedIdx(bestIdx)}
            className={`px-2.5 py-1 rounded-full font-bold transition ${
              selectedIdx === bestIdx
                ? "bg-emerald-500 text-white"
                : dark
                ? "bg-slate-800 text-emerald-300 hover:bg-slate-700"
                : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
            }`}
          >
            Best Window ({pts[bestIdx]?.label})
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowHumidity((v) => !v)}
          className={`px-2.5 py-1 rounded-full font-bold border transition ${
            showHumidity
              ? "bg-sky-500/15 text-sky-500 border-sky-400/40"
              : dark
              ? "bg-slate-800 text-slate-400 border-slate-700"
              : "bg-slate-100 text-slate-500 border-slate-200"
          }`}
        >
          {showHumidity ? "Humidity (% RH): On" : "Humidity (% RH): Off"}
        </button>
      </div>

      {/* Color-Coded Unit Legend */}
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-semibold ${dark ? "text-slate-400" : "text-slate-500"}`}>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-full bg-[#635BFF] inline-block" />
          Visibility (meters / km)
        </span>
        {showHumidity && (
          <span className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-sky-400 inline-block" />
            Relative Humidity (% RH)
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-rose-500 inline-block" />
          150 m Dense Fog Limit
        </span>
      </div>

      {/* Interactive Clickable SVG Chart */}
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-48 overflow-visible select-none">
        <defs>
          <linearGradient id="softIndigoArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#635BFF" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#635BFF" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Explicit Axis Unit Headers */}
        <text x={padL - 4} y={14} textAnchor="end" fontSize="8.5" fontWeight="700" fill="#635BFF">
          Vis (m)
        </text>
        {showHumidity && (
          <text x={w - padR + 4} y={14} textAnchor="start" fontSize="8.5" fontWeight="700" fill="#0EA5E9">
            RH (%)
          </text>
        )}

        {/* Y-Axis Gridlines & Units */}
        {[0, 0.5, 1].map((frac, i) => {
          const y = h - padB - frac * (h - padT - padB);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={w - padR}
                y2={y}
                stroke={dark ? "rgba(148,163,184,0.14)" : "rgba(99,91,255,0.1)"}
                strokeDasharray="3 4"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="8.5"
                fill={dark ? "#94A3B8" : "#64748B"}
              >
                {Math.round(frac * maxV)} m
              </text>
              {showHumidity && (
                <text
                  x={w - padR + 5}
                  y={y + 3}
                  textAnchor="start"
                  fontSize="8.5"
                  fill="#0EA5E9"
                >
                  {Math.round(frac * 100)}%
                </text>
              )}
            </g>
          );
        })}

        {/* 150m Fog Hazard Line */}
        <line
          x1={padL}
          y1={dangerY}
          x2={w - padR}
          y2={dangerY}
          stroke="#F43F5E"
          strokeWidth="1.1"
          strokeDasharray="4 3"
          opacity="0.75"
        />
        <text x={w - padR - 2} y={dangerY - 4} textAnchor="end" fontSize="8" fill="#F43F5E" fontWeight="700">
          150 m Fog Threshold
        </text>

        {/* Visibility Area + Curve */}
        <path d={area} fill="url(#softIndigoArea)" />
        <path d={line} fill="none" stroke="#635BFF" strokeWidth="2.4" strokeLinecap="round" />

        {/* Optional Humidity Dashed Curve */}
        {showHumidity && (
          <path
            d={humLine}
            fill="none"
            stroke="#38BDF8"
            strokeWidth="1.7"
            strokeDasharray="4 3"
            opacity="0.9"
          />
        )}

        {/* Selected Vertical Crosshair Guide */}
        <line
          x1={activePt.x}
          y1={padT - 4}
          x2={activePt.x}
          y2={h - padB}
          stroke={activeSev.hex}
          strokeWidth="1.4"
          strokeDasharray="3 3"
          opacity="0.85"
        />

        {/* Interactive Data Points + Full-Height Click Hit Columns */}
        {pts.map((p) => {
          const isSelected = p.idx === activePt.idx;
          const isHovered = p.idx === hoverIdx;
          const dotColor = p.vis < 150 ? "#F43F5E" : "#635BFF";
          return (
            <g
              key={p.idx}
              className="cursor-pointer"
              onClick={() => setSelectedIdx(p.idx)}
              onMouseEnter={() => setHoverIdx(p.idx)}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <rect
                x={p.x - stepW / 2}
                y={padT - 6}
                width={stepW}
                height={h - padT - 12}
                fill="transparent"
              />

              {isHovered && !isSelected && (
                <line
                  x1={p.x}
                  y1={padT}
                  x2={p.x}
                  y2={h - padB}
                  stroke={dark ? "rgba(255,255,255,0.16)" : "rgba(99,91,255,0.22)"}
                  strokeWidth="1.5"
                />
              )}

              {showHumidity && isSelected && (
                <circle
                  cx={p.x}
                  cy={p.yHum}
                  r="3.8"
                  fill="#0EA5E9"
                  stroke={dark ? "#1A2033" : "#FFFFFF"}
                  strokeWidth="1.5"
                />
              )}

              {isSelected && (
                <circle cx={p.x} cy={p.y} r="8.5" fill={dotColor} opacity="0.22" />
              )}

              <circle
                cx={p.x}
                cy={p.y}
                r={isSelected ? "4.8" : isHovered ? "4.2" : "3.2"}
                fill={dotColor}
                stroke={dark ? "#1A2033" : "#FFFFFF"}
                strokeWidth={isSelected ? "2" : "1.5"}
              />

              {(p.idx % 2 === 0 || isSelected) && (
                <text
                  x={p.x}
                  y={h - 19}
                  textAnchor="middle"
                  fontSize={isSelected ? "9.5" : "8.5"}
                  fontWeight={isSelected ? "700" : "500"}
                  fill={isSelected ? (dark ? "#FFFFFF" : "#181A2A") : dark ? "#94A3B8" : "#64748B"}
                >
                  {p.label}
                </text>
              )}
            </g>
          );
        })}

        {/* Floating Callout Badge (Rendered on top so curves never cover text) */}
        <g className="pointer-events-none">
          <rect
            x={pillX}
            y={pillY}
            width={pillW}
            height={19}
            rx={9.5}
            fill={dark ? "#0F1320" : "#181A2A"}
            stroke={activeSev.hex}
            strokeWidth="1.1"
          />
          <text
            x={pillX + pillW / 2}
            y={pillY + 12.5}
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="700"
            fill="#FFFFFF"
            fontFamily="JetBrains Mono, monospace"
          >
            {pillText}
          </text>
        </g>

        {/* Bottom X-Axis Unit Caption */}
        <text
          x={(padL + (w - padR)) / 2}
          y={h - 4}
          textAnchor="middle"
          fontSize="8.5"
          fontWeight="600"
          fill={dark ? "#94A3B8" : "#64748B"}
        >
          Time of Day (IST, 24-Hour)
        </text>
      </svg>

      {/* Clicked-Point Analytical Metrics Inspector with Explicit Units */}
      <div
        className={`rounded-2xl p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-left border transition ${
          dark
            ? "bg-[#121726] border-slate-700/70"
            : "bg-[#F4F6FC] border-indigo-100"
        }`}
      >
        <div>
          <div className={`text-[10px] font-semibold ${dark ? "text-slate-400" : "text-slate-500"}`}>
            {todayIstLabel} &middot; Selected
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
            <span className={`text-xs font-extrabold font-mono ${dark ? "text-white" : "text-[#181A2A]"}`}>
              {activePt.label} IST
            </span>
            <span
              className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${
                dark ? activeSev.pillDark : activeSev.pillLight
              }`}
            >
              {activeSev.label}
            </span>
          </div>
        </div>

        <div>
          <div className={`text-[10px] font-semibold ${dark ? "text-slate-400" : "text-slate-500"}`}>
            Road Visibility
          </div>
          <div className={`text-xs font-extrabold font-mono mt-0.5 ${dark ? "text-white" : "text-[#181A2A]"}`}>
            {activePt.vis} m
            {activePt.vis >= 1000 && (
              <span className="ml-1 text-[10px] font-semibold text-slate-400">
                ({(activePt.vis / 1000).toFixed(1)} km)
              </span>
            )}
          </div>
          <div className={`text-[9.5px] font-semibold ${delta150 < 0 ? "text-rose-500" : "text-emerald-500"}`}>
            {delta150 >= 0 ? `+${delta150} m above` : `${Math.abs(delta150)} m below`} 150 m fog limit
          </div>
        </div>

        <div>
          <div className={`text-[10px] font-semibold ${dark ? "text-slate-400" : "text-slate-500"}`}>
            Safe Speed Cap
          </div>
          <div className="text-xs font-extrabold font-mono text-[#635BFF] mt-0.5">
            {activePt.safeSpeed} km/h
          </div>
          <div className={`text-[9.5px] ${dark ? "text-slate-400" : "text-slate-500"}`}>
            Wet asphalt SSD
          </div>
        </div>

        <div>
          <div className={`text-[10px] font-semibold ${dark ? "text-slate-400" : "text-slate-500"}`}>
            Relative Humidity
          </div>
          <div className="text-xs font-extrabold font-mono text-sky-500 mt-0.5">
            {activePt.hum}% RH
          </div>
          <div className={`text-[9.5px] font-semibold ${humStatus.cls}`}>
            {humStatus.text}
          </div>
        </div>
      </div>
    </div>
  );
}

function CorridorMap({ checkpoints, selectedId, onSelect, dark }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [27.28, 79.15],
      zoom: 7,
      zoomControl: true,
      attributionControl: false,
      preferCanvas: true,
    });

    // Original crisp OpenStreetMap tiles (single mounted layer -> 0ms Light/Dark toggle)
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 18,
      keepBuffer: 2,
      updateWhenZooming: false,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const timer = setTimeout(() => map.invalidateSize({ animate: false }), 250);
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => map.invalidateSize({ animate: false }));
      ro.observe(containerRef.current);
    }

    return () => {
      clearTimeout(timer);
      if (ro) ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!layerGroupRef.current || !checkpoints.length) return;
    const group = layerGroupRef.current;
    group.clearLayers();

    const coords = checkpoints.map((c) => [c.lat, c.lon]);
    L.polyline(coords, {
      color: dark ? "#818CF8" : "#635BFF",
      weight: 3.5,
      opacity: 0.85,
      dashArray: "6, 8",
    }).addTo(group);

    checkpoints.forEach((cp) => {
      const meta = SEVERITY_STYLE[cp.severity] || SEVERITY_STYLE.MODERATE;
      const isSelected = cp.checkpoint_id === selectedId;

      if (isSelected) {
        L.circleMarker([cp.lat, cp.lon], {
          radius: 17,
          color: dark ? "#818CF8" : "#635BFF",
          weight: 2,
          fillColor: dark ? "#818CF8" : "#635BFF",
          fillOpacity: 0.2,
        }).addTo(group);
      }

      const marker = L.circleMarker([cp.lat, cp.lon], {
        radius: isSelected ? 9 : 7,
        color: isSelected ? (dark ? "#FFFFFF" : "#181A2A") : meta.hex,
        weight: isSelected ? 2.5 : 1.5,
        fillColor: meta.hex,
        fillOpacity: 0.95,
      }).addTo(group);

      marker.bindTooltip(
        `<div style="font-size:12px;line-height:1.45">
          <div style="font-weight:700">${cp.name}</div>
          <div style="color:#cbd5e1;font-size:11px">${cp.highway}</div>
          <div style="margin-top:4px">Vis <b style="color:${meta.hex}">${cp.visibility_m}m</b> &middot; Cap <b>${cp.safe_speed_kmh} km/h</b></div>
        </div>`,
        { direction: "top", offset: [0, -8] }
      );
      marker.on("click", () => onSelect(cp.checkpoint_id));
    });
  }, [checkpoints, selectedId, onSelect, dark]);

  return (
    <div
      className={`relative h-72 w-full rounded-[20px] overflow-hidden border ${
        dark
          ? "map-dark border-slate-700/70 bg-[#0f1320]"
          : "map-light border-indigo-100 bg-[#eef1fa]"
      }`}
    >
      {/* Keep containerRef className static so React never wipes Leaflet's leaflet-container class */}
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}

export default function App() {
  const [dark, setDark] = useState(false);
  const [activePage, setActivePage] = useState("dashboard"); // dashboard | trip | video | incidents
  const [activeNav, setActiveNav] = useState("dashboard");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBoxRef = useRef(null);
  const [corridor, setCorridor] = useState(null);
  const [selectedId, setSelectedId] = useState("cp-02");
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewLocal, setPreviewLocal] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSynced, setLastSynced] = useState("");
  const [resetting, setResetting] = useState(false);
  const [alertSending, setAlertSending] = useState(false);
  const [subEmail, setSubEmail] = useState("");
  const [subLoading, setSubLoading] = useState(false);
  const [subStatus, setSubStatus] = useState(null);

  const handleSubscribeEmail = async (e) => {
    e.preventDefault();
    const email = subEmail.trim();
    if (!email) return;
    setSubLoading(true);
    setSubStatus(null);
    try {
      const base = import.meta.env.DEV ? "http://127.0.0.1:8000" : "";
      const res = await fetch(`${base}/api/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Subscription failed");
      setSubStatus({ ok: true, text: data.message });
      setSubEmail("");
    } catch (err) {
      setSubStatus({ ok: false, text: err.message });
    } finally {
      setSubLoading(false);
    }
  };
  const [alertResult, setAlertResult] = useState(null);
  const [error, setError] = useState("");

  const [sliderPos, setSliderPos] = useState(52);
  const [viewMode, setViewMode] = useState("compare"); // compare | hud | heatmap | split
  const [simSpeed, setSimSpeed] = useState(80);
  const [surfaceId, setSurfaceId] = useState("wet");
  const [scrollPct, setScrollPct] = useState(0);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [nowTick, setNowTick] = useState(() => new Date());

  const fileInputRef = useRef(null);
  const visionSecRef = useRef(null);
  const mapSecRef = useRef(null);
  const physicsSecRef = useRef(null);
  const cloudSecRef = useRef(null);

  useEffect(() => {
    document.body.classList.toggle("theme-dark", dark);
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    const id = setInterval(() => setNowTick(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    window.scrollTo(0, 0);

    const onBeforeUnload = () => window.scrollTo(0, 0);
    const onScroll = () => {
      const top = window.scrollY || document.documentElement.scrollTop || 0;
      const total = document.documentElement.scrollHeight - window.innerHeight;
      setScrollPct(total > 0 ? Math.min(100, Math.max(0, (top / total) * 100)) : 0);
      setShowBackToTop(top > 320);
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const loadCorridor = async () => {
    setSyncing(true);
    try {
      const res = await fetch(`${API_BASE}/api/corridor`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setCorridor(await res.json());
      setLastSynced(new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true }));
      setError("");
    } catch (err) {
      setError(`Backend offline at ${API_BASE}. Keep uvicorn running (${err.message}).`);
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    loadCorridor();
  }, []);

  useEffect(() => {
    const onDocDown = (e) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, []);

  const navigateTo = (section) => {
    setActiveNav(section);
    if (section === "trip" || section === "video" || section === "incidents") {
      setActivePage(section);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setActivePage("dashboard");
    const refMap = {
      vision: visionSecRef,
      map: mapSecRef,
      physics: physicsSecRef,
      cloud: cloudSecRef,
    };
    setTimeout(() => {
      if (section === "dashboard") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        refMap[section]?.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 60);
  };

  const handleEscalateVideoFrame = async (blob, fname) => {
    setLoading(true);
    setError("");
    setAlertResult(null);
    try {
      const form = new FormData();
      form.append("checkpoint_id", selectedId);
      form.append("file", blob, fname || "video_frame.jpg");
      const res = await fetch(`${API_BASE}/api/analyze`, { method: "POST", body: form });
      if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
      const data = await res.json();
      setAnalysis(data);
      setHistory((prev) => [data, ...prev.filter((x) => x.run_id !== data.run_id)].slice(0, 6));
      setSliderPos(52);
      setViewMode("hud");
      setActivePage("dashboard");
      setActiveNav("vision");
      await loadCorridor();
      setTimeout(() => visionSecRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    } catch (err) {
      setError(`Cloud escalation failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleLogoClick = () => {
    const isStandaloneApp =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      window.navigator?.standalone === true ||
      Boolean(window.Capacitor?.isNativePlatform?.());

    if (isStandaloneApp) {
      navigateTo("dashboard");
      loadCorridor();
    } else {
      window.scrollTo(0, 0);
      window.location.reload();
    }
  };

  const handleFileChange = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setSelectedFile(f);
    setPreviewLocal(URL.createObjectURL(f));
    setError("");
    visionSecRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const runAnalysis = async (presetName = null) => {
    setLoading(true);
    setError("");
    setAlertResult(null);

    try {
      const form = new FormData();
      form.append("checkpoint_id", selectedId);
      if (presetName) {
        form.append("preset", presetName);
        setSelectedFile(null);
        setPreviewLocal(null);
      } else if (selectedFile) {
        form.append("file", selectedFile);
      } else {
        form.append("preset", "whiteout");
      }

      const res = await fetch(`${API_BASE}/api/analyze`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
      const data = await res.json();
      setAnalysis(data);
      setHistory((prev) => [data, ...prev.filter((x) => x.run_id !== data.run_id)].slice(0, 6));
      setSliderPos(52);
      setViewMode("compare");
      await loadCorridor();
    } catch (err) {
      setError(`Analysis failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleResetCorridor = async () => {
    setResetting(true);
    try {
      await fetch(`${API_BASE}/api/reset-corridor`, { method: "POST" });
      await loadCorridor();
    } finally {
      setResetting(false);
    }
  };

  const handleDispatchAlert = async () => {
    const cp =
      analysis?.checkpoint ||
      corridor?.checkpoints?.find((c) => c.checkpoint_id === selectedId);
    if (!cp) return;

    setAlertSending(true);
    setAlertResult(null);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/api/alert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checkpoint_id: cp.checkpoint_id,
          visibility_m: Number(cp.visibility_m),
          safe_speed_kmh: Number(cp.safe_speed_kmh),
          severity: cp.severity,
          note:
            analysis?.advisory?.driver_action ||
            `DrishtiFog alert at ${cp.name}. Cap speed to ${cp.safe_speed_kmh} km/h.`,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      setAlertResult(await res.json());
    } catch (err) {
      setError(`SNS Dispatch failed: ${err.message}`);
    } finally {
      setAlertSending(false);
    }
  };

  const speakBrowserFallback = (text) => {
    if (!("speechSynthesis" in window) || !text) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-IN";
    utter.rate = 0.96;
    window.speechSynthesis.speak(utter);
  };

  const checkpoints = corridor?.checkpoints || [];
  const filteredCheckpoints = useMemo(() => {
    if (!searchQuery.trim()) return checkpoints;
    const q = searchQuery.toLowerCase();
    return checkpoints.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.highway.toLowerCase().includes(q) ||
        c.severity.toLowerCase().includes(q)
    );
  }, [checkpoints, searchQuery]);

  const globalPageMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const pages = [
      { id: "dashboard", label: "Dashboard", desc: "Overview, Vision Lab & Advisory" },
      { id: "trip", label: "Trip Planner", desc: "Route & safe departure simulator" },
      { id: "video", label: "Video Lab", desc: "Real-time dashcam & MP4 dehazing" },
      { id: "incidents", label: "Incidents", desc: "DynamoDB audit ledger & reports" },
      { id: "map", label: "Corridor Map", desc: "Interactive Yamuna & Agra-Lucknow map" },
      { id: "cloud", label: "AWS Cloud", desc: "S3, DynamoDB, Rekognition & Polly trace" },
    ];
    return pages.filter(
      (p) => p.label.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const activeCp = checkpoints.find((c) => c.checkpoint_id === selectedId) || checkpoints[0];
  const metrics = analysis?.metrics;
  const sev = metrics?.severity || activeCp?.severity || "HIGH";
  const sevMeta = SEVERITY_STYLE[sev] || SEVERITY_STYLE.MODERATE;
  const visM = Number(metrics?.visibility_m ?? activeCp?.visibility_m ?? 85);

  const simPhysics = useMemo(() => {
    const surface = ROAD_SURFACES.find((s) => s.id === surfaceId) || ROAD_SURFACES[0];
    const vMs = simSpeed / 3.6;
    const reactionM = vMs * 2.0;
    const brakingM = (vMs * vMs) / (2 * surface.mu * 9.81);
    const totalStopM = reactionM + brakingM;
    const marginM = visM - totalStopM;
    return {
      mu: surface.mu,
      reactionM: Number(reactionM.toFixed(1)),
      brakingM: Number(brakingM.toFixed(1)),
      totalStopM: Number(totalStopM.toFixed(1)),
      marginM: Number(marginM.toFixed(1)),
      isUnsafe: marginM < 0,
      safetyPct: Math.max(8, Math.min(100, (visM / Math.max(totalStopM, 1)) * 100)),
    };
  }, [simSpeed, surfaceId, visM]);

  const clarityPct = Math.max(
    10,
    Math.min(100, 100 - Number(metrics?.haze_density_pct ?? activeCp?.haze_density_pct ?? 55))
  );

  const vmsLines = analysis?.advisory?.vms_lines || [
    `MONITORING - ${(activeCp?.name || "YAMUNA EXPY").toUpperCase()}`,
    `VISIBILITY ${Math.round(visM)}M | MAINTAIN SAFE GAP`,
    `MAX SPEED CAP: ${activeCp?.safe_speed_kmh || 40} KM/H`,
  ];

  const rekog = analysis?.rekognition;
  const istDayDate = useMemo(
    () =>
      new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(nowTick),
    [nowTick]
  );
  const istTimeStr = useMemo(
    () =>
      new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
      }).format(nowTick),
    [nowTick]
  );
  const istHourNow = useMemo(() => {
    const p = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hour12: false,
    }).formatToParts(nowTick);
    return Number(p.find((x) => x.type === "hour")?.value ?? 12) % 24;
  }, [nowTick]);
  const timeGreeting =
    istHourNow >= 5 && istHourNow < 12
      ? "Good morning"
      : istHourNow >= 12 && istHourNow < 17
      ? "Good afternoon"
      : istHourNow >= 17 && istHourNow < 21
      ? "Good evening"
      : "Night fog watch";
  const cardCls = dark ? "soft-card-dark" : "soft-card";
  const subTileCls = dark
    ? "bg-[#121726] border border-slate-700/60"
    : "bg-[#F4F6FC] border border-indigo-100/80";
  const textMain = dark ? "text-white" : "text-[#181A2A]";
  const textMuted = dark ? "text-slate-400" : "text-slate-500";

  return (
    <div className="min-h-screen py-4 px-2 sm:px-5 lg:px-8">
      {/* Modern Top Scroll Progress Indicator */}
      <div className="fixed top-0 left-0 right-0 h-[3px] z-[999] pointer-events-none bg-transparent">
        <div
          className="h-full bg-gradient-to-r from-[#635BFF] via-[#8B85FF] to-[#38BDF8] transition-[width] duration-150 ease-out"
          style={{ width: `${scrollPct}%` }}
        />
      </div>
      {/* Floating Rounded Outer Workspace Frame (Signature Reference Aesthetic) */}
      <div
        className={`max-w-[1440px] mx-auto rounded-[32px] overflow-hidden relative flex transition-colors duration-300 ${
          dark ? "shell-dark border border-slate-800" : "shell-light border border-white/80"
        }`}
      >
        {/* Curved Floating Indigo Left Icon Rail */}
        <aside className="hidden md:flex flex-col items-center justify-between py-6 px-2.5 shrink-0 relative z-40">
          <div className="w-14 rounded-[28px] bg-gradient-to-b from-[#6E66FF] via-[#635BFF] to-[#564EEB] py-5 px-2 flex flex-col items-center gap-3.5 shadow-[0_18px_36px_-10px_rgba(99,91,255,0.55)]">
            {[
              { id: "dashboard", icon: LayoutDashboard, tip: "Dashboard", sub: "Overview & Vision Lab" },
              { id: "trip", icon: Route, tip: "Trip Planner", sub: "Route & Fog Timing" },
              { id: "video", icon: Video, tip: "Video Lab", sub: "Live Stream Dehaze" },
              { id: "incidents", icon: FileText, tip: "Incidents", sub: "DynamoDB & S3 Audit" },
              { id: "map", icon: MapPin, tip: "Corridor Map", sub: "8 Live Sensors" },
              { id: "cloud", icon: Database, tip: "AWS Cloud", sub: "ap-south-1 Pipeline" },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <div key={item.id} className="relative group/tip flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    aria-label={item.tip}
                    className={`h-10 w-10 rounded-2xl flex items-center justify-center transition-all duration-200 focus:outline-none ${
                      active
                        ? "bg-white text-[#635BFF] shadow-md scale-105"
                        : "text-white/75 hover:text-white hover:bg-white/15"
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </button>

                  {/* Custom DrishtiFog Floating Tooltip */}
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-4 z-[800] opacity-0 -translate-x-1.5 group-hover/tip:opacity-100 group-hover/tip:translate-x-0 group-focus-within/tip:opacity-100 group-focus-within/tip:translate-x-0 transition-all duration-200 ease-out"
                  >
                    <div
                      className={`relative flex items-center gap-2.5 whitespace-nowrap rounded-2xl px-3.5 py-2 border backdrop-blur-md ${
                        dark
                          ? "bg-[#1A2033]/95 border-[#635BFF]/45 shadow-[0_14px_34px_-8px_rgba(0,0,0,0.85)]"
                          : "bg-white/98 border-indigo-200/90 shadow-[0_14px_34px_-8px_rgba(72,82,138,0.28)]"
                      }`}
                    >
                      <span
                        className={`absolute -left-1.5 top-1/2 -translate-y-1/2 h-3 w-3 rotate-45 border-l border-b ${
                          dark
                            ? "bg-[#1A2033] border-[#635BFF]/45"
                            : "bg-white border-indigo-200/90"
                        }`}
                      />
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          active ? "bg-emerald-400 shadow-[0_0_8px_#34D399]" : "bg-[#635BFF]"
                        }`}
                      />
                      <div className="leading-tight">
                        <div className={`text-xs font-extrabold tracking-tight ${dark ? "text-white" : "text-[#181A2A]"}`}>
                          {item.tip}
                        </div>
                        <div className={`text-[10px] font-medium mt-0.5 ${dark ? "text-indigo-200/80" : "text-slate-500"}`}>
                          {item.sub}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            <div className="w-6 h-px bg-white/20 my-1" />

            {[
              {
                key: "upload",
                icon: Upload,
                tip: "Upload Photo",
                sub: "Analyze Foggy Road",
                onClick: () => fileInputRef.current?.click(),
                disabled: false,
                dotClass: "bg-[#38BDF8]",
              },
              {
                key: "sns",
                icon: Bell,
                tip: "Broadcast SNS",
                sub: "Push Instant Alert",
                onClick: handleDispatchAlert,
                disabled: alertSending,
                dotClass: "bg-rose-500",
              },
            ].map((act) => {
              const Icon = act.icon;
              return (
                <div key={act.key} className="relative group/tip flex items-center justify-center">
                  <button
                    type="button"
                    onClick={act.onClick}
                    disabled={act.disabled}
                    aria-label={act.tip}
                    className="h-10 w-10 rounded-2xl text-white/80 hover:text-white hover:bg-white/15 flex items-center justify-center transition-all duration-200 focus:outline-none disabled:opacity-50"
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </button>

                  <div
                    role="tooltip"
                    className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-4 z-[800] opacity-0 -translate-x-1.5 group-hover/tip:opacity-100 group-hover/tip:translate-x-0 group-focus-within/tip:opacity-100 group-focus-within/tip:translate-x-0 transition-all duration-200 ease-out"
                  >
                    <div
                      className={`relative flex items-center gap-2.5 whitespace-nowrap rounded-2xl px-3.5 py-2 border backdrop-blur-md ${
                        dark
                          ? "bg-[#1A2033]/95 border-[#635BFF]/45 shadow-[0_14px_34px_-8px_rgba(0,0,0,0.85)]"
                          : "bg-white/98 border-indigo-200/90 shadow-[0_14px_34px_-8px_rgba(72,82,138,0.28)]"
                      }`}
                    >
                      <span
                        className={`absolute -left-1.5 top-1/2 -translate-y-1/2 h-3 w-3 rotate-45 border-l border-b ${
                          dark
                            ? "bg-[#1A2033] border-[#635BFF]/45"
                            : "bg-white border-indigo-200/90"
                        }`}
                      />
                      <span className={`h-2 w-2 rounded-full shrink-0 ${act.dotClass}`} />
                      <div className="leading-tight">
                        <div className={`text-xs font-extrabold tracking-tight ${dark ? "text-white" : "text-[#181A2A]"}`}>
                          {act.tip}
                        </div>
                        <div className={`text-[10px] font-medium mt-0.5 ${dark ? "text-indigo-200/80" : "text-slate-500"}`}>
                          {act.sub}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div
            className={`text-[10px] font-mono font-semibold px-2 py-1 rounded-full ${
              dark ? "bg-slate-800 text-indigo-300" : "bg-indigo-50 text-indigo-600"
            }`}
          >
            AWS
          </div>
        </aside>

        {/* Main Workspace Interior */}
        <div className="flex-1 min-w-0 p-4 sm:p-6 lg:p-7 space-y-6">
          {/* TOP BAR (Mirrors Reference: Tabs | Search | Light/Dark Pill | Icons | Export/Sync | Dark Primary CTA) */}
          <header className="flex flex-wrap items-center justify-between gap-3">
            {/* Left Nav Tabs */}
            <div className="flex items-center gap-4 sm:gap-6">
              <button
                type="button"
                onClick={handleLogoClick}
                title="Refresh DrishtiFog"
                className="flex items-center gap-2 group cursor-pointer focus:outline-none"
              >
                <div className="h-8 w-8 rounded-xl bg-[#635BFF] group-hover:scale-105 group-active:scale-95 text-white flex items-center justify-center shadow-md shadow-indigo-500/30 transition-transform">
                  <CloudFog className="h-4 w-4" />
                </div>
                <span className={`text-sm font-extrabold tracking-tight group-hover:text-[#635BFF] transition-colors ${textMain}`}>
                  DrishtiFog
                </span>
              </button>

              <nav className="flex flex-wrap items-center gap-3.5 sm:gap-5 text-xs font-semibold">
                {[
                  { id: "dashboard", label: "Dashboard" },
                  { id: "trip", label: "Trip Planner" },
                  { id: "video", label: "Video Lab" },
                  { id: "incidents", label: "Incidents" },
                  { id: "map", label: "Corridor" },
                  { id: "cloud", label: "AWS Cloud" },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => navigateTo(t.id)}
                    className={`transition ${
                      activeNav === t.id
                        ? "text-[#635BFF]"
                        : dark
                        ? "text-slate-400 hover:text-white"
                        : "text-slate-500 hover:text-[#181A2A]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </nav>
            </div>

            {/* Center Rounded Global Search Bar + Live Dropdown */}
            <div ref={searchBoxRef} className="relative flex-1 max-w-xs hidden sm:block">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSearchOpen(false);
                  } else if (e.key === "Enter" && searchQuery.trim()) {
                    if (filteredCheckpoints.length > 0) {
                      setSelectedId(filteredCheckpoints[0].checkpoint_id);
                      navigateTo("dashboard");
                      setSearchOpen(false);
                    } else if (globalPageMatches.length > 0) {
                      navigateTo(globalPageMatches[0].id);
                      setSearchOpen(false);
                    }
                  }
                }}
                placeholder="Search checkpoint or page (Agra, Trip...)"
                className={`w-full pl-9 pr-8 py-2 rounded-full text-xs focus:outline-none focus:ring-2 focus:ring-[#635BFF]/40 transition ${
                  dark
                    ? "bg-[#1A2033] border border-slate-700 text-white placeholder:text-slate-500"
                    : "bg-white border border-slate-200/90 text-[#181A2A] placeholder:text-slate-400"
                }`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setSearchOpen(false);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 h-5 w-5 rounded-full text-slate-400 hover:text-[#635BFF] text-xs font-bold flex items-center justify-center"
                >
                  &times;
                </button>
              )}

              {searchOpen && searchQuery.trim().length > 0 && (
                <div
                  className={`absolute left-0 right-0 top-full mt-2 z-[650] rounded-[22px] p-2 border max-h-80 overflow-y-auto ${
                    dark
                      ? "bg-[#1A2033] border-slate-700 shadow-[0_20px_48px_-12px_rgba(0,0,0,0.8)]"
                      : "bg-white border-indigo-100 shadow-[0_20px_48px_-12px_rgba(72,82,138,0.24)]"
                  }`}
                >
                  {globalPageMatches.length > 0 && (
                    <div className="mb-1.5">
                      <div className={`px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${textMuted}`}>
                        Pages
                      </div>
                      {globalPageMatches.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            navigateTo(p.id);
                            setSearchOpen(false);
                          }}
                          className={`w-full px-3 py-2 rounded-2xl text-left flex flex-col transition ${
                            dark ? "hover:bg-[#242C45] text-white" : "hover:bg-[#F3F4FD] text-[#181A2A]"
                          }`}
                        >
                          <span className="text-xs font-bold">{p.label}</span>
                          <span className={`text-[10px] ${textMuted}`}>{p.desc}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {filteredCheckpoints.length > 0 && (
                    <div>
                      <div className={`px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${textMuted}`}>
                        Checkpoints
                      </div>
                      {filteredCheckpoints.map((cp) => {
                        const st = SEVERITY_STYLE[cp.severity] || SEVERITY_STYLE.MODERATE;
                        return (
                          <button
                            key={cp.checkpoint_id}
                            type="button"
                            onClick={() => {
                              setSelectedId(cp.checkpoint_id);
                              navigateTo("dashboard");
                              setSearchOpen(false);
                            }}
                            className={`w-full px-3 py-2 rounded-2xl flex items-center justify-between gap-2 text-left transition ${
                              dark ? "hover:bg-[#242C45] text-white" : "hover:bg-[#F3F4FD] text-[#181A2A]"
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: st.hex }}
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">{cp.name}</div>
                                <div className={`text-[10px] truncate ${textMuted}`}>{cp.highway}</div>
                              </div>
                            </div>
                            <span className={`text-[10px] font-mono font-bold shrink-0 ${textMain}`}>
                              {Math.round(cp.visibility_m)}m
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {globalPageMatches.length === 0 && filteredCheckpoints.length === 0 && (
                    <div className={`px-3 py-4 text-center text-xs ${textMuted}`}>
                      No matches for &quot;{searchQuery}&quot;
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right Controls */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Working Light / Dark Pill Switch */}
              <div
                className={`inline-flex items-center p-1 rounded-full text-[11px] font-semibold ${
                  dark ? "bg-[#1A2033] border border-slate-700" : "bg-[#EAEBF8]"
                }`}
              >
                <button
                  onClick={() => setDark(false)}
                  className={`px-2.5 py-1 rounded-full flex items-center gap-1 transition ${
                    !dark ? "bg-[#635BFF] text-white shadow-sm" : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Sun className="h-3 w-3" /> Light
                </button>
                <button
                  onClick={() => setDark(true)}
                  className={`px-2.5 py-1 rounded-full flex items-center gap-1 transition ${
                    dark ? "bg-[#635BFF] text-white shadow-sm" : "text-slate-500 hover:text-[#181A2A]"
                  }`}
                >
                  <Moon className="h-3 w-3" /> Dark
                </button>
              </div>

              {/* Sync Button */}
              <button
                onClick={loadCorridor}
                disabled={syncing}
                title="Sync live DynamoDB checkpoints"
                className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                  dark
                    ? "bg-[#1A2033] hover:bg-slate-800 text-indigo-300 border border-slate-700"
                    : "bg-[#EAEBF8] hover:bg-[#DFE1F6] text-[#524AE8]"
                }`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">{lastSynced || "Sync"}</span>
              </button>

              {/* Reset Button */}
              <button
                onClick={handleResetCorridor}
                disabled={resetting}
                className={`h-9 px-3 rounded-full text-xs font-semibold transition ${
                  dark
                    ? "bg-[#1A2033] hover:bg-slate-800 text-slate-300 border border-slate-700"
                    : "bg-white hover:bg-slate-50 text-slate-600 border border-slate-200"
                }`}
              >
                {resetting ? "..." : "Reset"}
              </button>

              {/* Signature Deep Navy Primary CTA */}
              <button
                onClick={handleDispatchAlert}
                disabled={alertSending || !activeCp}
                className="h-9 px-4 rounded-full bg-[#181A2A] hover:bg-[#635BFF] text-white text-xs font-bold flex items-center gap-1.5 shadow-md transition disabled:opacity-50"
              >
                <Bell className="h-3.5 w-3.5" />
                {alertSending ? "Sending..." : "Broadcast SNS"}
              </button>
            </div>
          </header>

          {error && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-400/40 text-rose-500 text-xs font-medium flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {activePage === "trip" && (
            <div className="page-enter">
            <TripPlannerView
              checkpoints={checkpoints}
              dark={dark}
              severityStyle={SEVERITY_STYLE}
              onInspectCheckpoint={(cpId) => {
                setSelectedId(cpId);
                navigateTo("vision");
              }}
            />
            </div>
          )}

          {activePage === "video" && (
            <div className="page-enter">
            <VideoLabView
              apiBase={API_BASE}
              checkpoints={checkpoints}
              selectedId={selectedId}
              onSelectCheckpoint={setSelectedId}
              dark={dark}
              severityStyle={SEVERITY_STYLE}
              onEscalateFrame={handleEscalateVideoFrame}
            />
            </div>
          )}

          {activePage === "incidents" && (
            <div className="page-enter">
            <IncidentsView
              apiBase={API_BASE}
              dark={dark}
              severityStyle={SEVERITY_STYLE}
              sessionHistory={history}
            />
            </div>
          )}

          {activePage === "dashboard" && (
            <div className="page-enter space-y-6">
          {/* ROW 1: HERO GREETING + LAVENDER (+) UPLOAD CARD + 3 QUICK-ACTION SCENARIO CARDS */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            {/* Hero Greeting */}
            <div className="xl:col-span-4 flex flex-col justify-center pr-2 py-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#635BFF]/12 text-[#635BFF]">
                  <Sparkles className="h-3 w-3" /> {corridor?.aws_region || "ap-south-1"} &middot; 5 AWS Live
                </span>
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold ${dark ? "bg-slate-800 text-slate-200" : "bg-white text-slate-700 border border-indigo-100"}`}>
                  <Clock className="h-3 w-3 text-[#635BFF]" />
                  {istDayDate} &middot; {istTimeStr} IST
                </span>
              </div>
              <h1 className={`text-2xl sm:text-[28px] font-extrabold tracking-tight leading-snug mt-2.5 ${textMain}`}>
                {timeGreeting} active
                <br />
                Highway fog watch is live.
              </h1>
              <p className={`text-xs leading-relaxed mt-2 ${textMuted}`}>
                Dehaze foggy expressway feeds, recover distant vehicles via SAHI Rekognition, compute safe speeds, and dispatch Amazon Polly &amp; SNS alerts.
              </p>
            </div>

            {/* Lavender (+) Upload Card + 3 Scenario Action Cards (Mirrors Reference Top Right) */}
            <div className="xl:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
              {/* Soft Lavender Plus Upload Square */}
              <button
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-[22px] p-4 flex flex-col items-center justify-center gap-2.5 text-center border-2 border-dashed transition group ${
                  dark
                    ? "bg-[#1D233A] border-indigo-500/40 hover:border-indigo-400"
                    : "bg-[#ECEEFD] border-indigo-200 hover:border-[#635BFF]"
                }`}
              >
                <div className="h-11 w-11 rounded-2xl bg-[#635BFF] text-white flex items-center justify-center shadow-lg shadow-indigo-500/35 group-hover:scale-110 transition">
                  <Plus className="h-5 w-5" />
                </div>
                <div>
                  <div className={`text-xs font-bold ${textMain}`}>
                    {selectedFile ? "Change Photo" : "Upload Photo"}
                  </div>
                  <div className={`text-[10px] mt-0.5 truncate max-w-[120px] ${textMuted}`}>
                    {selectedFile ? selectedFile.name : "Any foggy road JPG/PNG"}
                  </div>
                </div>
              </button>

              {/* Card 1: Dense Whiteout */}
              <button
                onClick={() => runAnalysis("whiteout")}
                disabled={loading}
                className={`${cardCls} rounded-[22px] p-4 flex flex-col items-start justify-between group text-left hover:-translate-y-0.5 transition disabled:opacity-50`}
              >
                <img src="/icons/whiteout-alert.png" alt="Dense Whiteout" className="h-14 w-14 sm:h-16 sm:w-16 object-contain drop-shadow-[0_6px_12px_rgba(244,63,94,0.18)] transition-transform duration-200 group-hover:scale-105" />
                <div className="mt-4">
                  <div className={`text-xs font-bold ${textMain}`}>Dense Whiteout</div>
                  <div className={`text-[11px] mt-0.5 leading-snug ${textMuted}`}>
                    Simulate &lt;60m fog emergency &amp; cap speed
                  </div>
                </div>
              </button>

              {/* Card 2: Moderate Fog */}
              <button
                onClick={() => runAnalysis("moderate")}
                disabled={loading}
                className={`${cardCls} rounded-[22px] p-4 flex flex-col items-start justify-between group text-left hover:-translate-y-0.5 transition disabled:opacity-50`}
              >
                <img src="/icons/moderate-haze.png" alt="Moderate Haze" className="h-14 w-14 sm:h-16 sm:w-16 object-contain drop-shadow-[0_6px_12px_rgba(245,158,11,0.18)] transition-transform duration-200 group-hover:scale-105" />
                <div className="mt-4">
                  <div className={`text-xs font-bold ${textMain}`}>Moderate Haze</div>
                  <div className={`text-[11px] mt-0.5 leading-snug ${textMuted}`}>
                    Test winter mist recovery &amp; Rekognition gain
                  </div>
                </div>
              </button>

              {/* Card 3: Clear Winter */}
              <button
                onClick={() => runAnalysis("clear")}
                disabled={loading}
                className={`${cardCls} rounded-[22px] p-4 flex flex-col items-start justify-between group text-left hover:-translate-y-0.5 transition disabled:opacity-50`}
              >
                <img src="/icons/clear-winter.png" alt="Clear Winter" className="h-14 w-14 sm:h-16 sm:w-16 object-contain drop-shadow-[0_6px_12px_rgba(16,185,129,0.18)] transition-transform duration-200 group-hover:scale-105" />
                <div className="mt-4">
                  <div className={`text-xs font-bold ${textMain}`}>Clear Winter</div>
                  <div className={`text-[11px] mt-0.5 leading-snug ${textMuted}`}>
                    Baseline expressway clarity &amp; 95 km/h flow
                  </div>
                </div>
              </button>
            </div>
          </section>

          {/* ROW 2: OPTICAL VISION LAB (8 COLS) + LIVE DISPATCH & NOTIFICATIONS (4 COLS) */}
          <section ref={visionSecRef} className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Optical Vision Studio Card */}
            <div className={`xl:col-span-8 ${cardCls} rounded-[26px] p-5 space-y-4`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <h2 className={`text-base font-bold ${textMain}`}>Optical Dehazing Studio</h2>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                      dark ? sevMeta.pillDark : sevMeta.pillLight
                    }`}
                  >
                    {sevMeta.label} &middot; {visM}m
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <CheckpointSelect
                    checkpoints={checkpoints}
                    value={selectedId}
                    onChange={setSelectedId}
                    dark={dark}
                    variant="pill"
                    align="right"
                  />

                  {selectedFile && (
                    <button
                      onClick={() => runAnalysis(null)}
                      disabled={loading}
                      className="px-4 py-2 rounded-full bg-[#635BFF] hover:bg-[#5148E5] text-white text-xs font-bold shadow-md shadow-indigo-500/30 disabled:opacity-50 transition"
                    >
                      {loading ? "Analyzing..." : "Analyze Photo"}
                    </button>
                  )}
                </div>
              </div>

              {/* 4-Mode Viewport Pill Bar */}
              {analysis && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className={`inline-flex flex-wrap p-1 rounded-full gap-1 ${
                      dark ? "bg-[#121726]" : "bg-[#F1F3FA]"
                    }`}
                  >
                    {[
                      { id: "compare", label: "Split Wipe", icon: SlidersHorizontal },
                      { id: "hud", label: `SAHI HUD (${rekog?.boxes?.length || 0})`, icon: Crosshair },
                      { id: "heatmap", label: "Fog Heatmap", icon: Flame },
                      { id: "split", label: "Side-by-Side", icon: LayoutGrid },
                    ].map((tab) => {
                      const Icon = tab.icon;
                      const active = viewMode === tab.id;
                      return (
                        <button
                          key={tab.id}
                          onClick={() => setViewMode(tab.id)}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                            active
                              ? "bg-[#635BFF] text-white shadow-sm"
                              : dark
                              ? "text-slate-400 hover:text-white"
                              : "text-slate-600 hover:text-[#181A2A]"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" /> {tab.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className={`text-xs font-semibold ${textMuted}`}>
                    Contrast Gain:{" "}
                    <span className="text-emerald-500 font-bold">
                      +{Math.round(metrics?.contrast_gain_pct ?? 0)}%
                    </span>
                  </div>
                </div>
              )}

              {/* Image Viewport */}
              <div className={`relative w-full rounded-[20px] overflow-hidden bg-[#121624] border border-indigo-200/30 select-none ${analysis ? "aspect-video" : "sm:aspect-video"}`}>
                {loading && (
                  <div className="absolute inset-0 z-20 bg-[#121624]/85 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-4 text-center">
                    <div className="h-11 w-11 rounded-full border-[3px] border-indigo-400/25 border-t-[#635BFF] animate-spin" />
                    <div className="text-sm font-bold text-white">
                      Dehazing &amp; Running AWS SAHI Pipeline...
                    </div>
                    <div className="text-[11px] font-mono text-indigo-200">
                      OpenCV DCP &rarr; S3 &rarr; Far-Horizon Rekognition &rarr; Polly &rarr; DynamoDB
                    </div>
                  </div>
                )}

                {analysis ? (
                  viewMode === "compare" ? (
                    <div className="relative w-full h-full">
                      <img
                        src={analysis.images.dehazed_url}
                        alt="Dehazed Highway Output"
                        className="absolute inset-0 w-full h-full object-cover"
                        draggable={false}
                      />
                      <img
                        src={analysis.images.raw_url}
                        alt="Raw Foggy Feed"
                        className="absolute inset-0 w-full h-full object-cover"
                        style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                        draggable={false}
                      />
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-[#635BFF] shadow-[0_0_14px_#635BFF] pointer-events-none"
                        style={{ left: `${sliderPos}%` }}
                      >
                        <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-9 w-9 rounded-full bg-white text-[#635BFF] border-2 border-[#635BFF] flex items-center justify-center text-xs font-extrabold shadow-lg">
                          &lt;&gt;
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={sliderPos}
                        onChange={(e) => setSliderPos(Number(e.target.value))}
                        aria-label="Before and after dehaze slider"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-10"
                      />
                      <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-[#181A2A]/80 text-[11px] font-semibold text-white pointer-events-none">
                        Raw Fog
                      </span>
                      <span className="absolute top-3 right-3 px-3 py-1 rounded-full bg-[#635BFF] text-[11px] font-bold text-white pointer-events-none shadow-md">
                        DrishtiFog Dehazed
                      </span>
                    </div>
                  ) : viewMode === "hud" ? (
                    <div className="relative w-full h-full bg-[#0F1320] flex items-center justify-center">
                      <div className="relative inline-block max-h-full max-w-full">
                        <img
                          src={analysis.images.dehazed_url}
                          alt="Rekognition SAHI HUD"
                          className="block max-h-full max-w-full w-auto h-auto"
                        />
                        {(rekog?.boxes || []).map((b, idx) => {
                          const isHorizon = b.zone === "horizon";
                          return (
                            <div
                              key={idx}
                              className={`absolute rounded-sm ${
                                isHorizon
                                  ? "border border-[#38BDF8] bg-[#38BDF8]/10 shadow-[0_0_8px_rgba(56,189,248,0.45)]"
                                  : "border-2 border-[#2DD4BF] bg-[#2DD4BF]/10 shadow-[0_0_10px_rgba(45,212,191,0.45)]"
                              }`}
                              style={{
                                left: `${b.left * 100}%`,
                                top: `${b.top * 100}%`,
                                width: `${b.width * 100}%`,
                                height: `${b.height * 100}%`,
                              }}
                            >
                              <span
                                className={`absolute -top-4 left-0 px-1.5 py-[1px] rounded text-[8.5px] font-bold leading-tight whitespace-nowrap ${
                                  isHorizon
                                    ? "bg-[#38BDF8] text-[#0F1320]"
                                    : "bg-[#2DD4BF] text-[#0F1320]"
                                }`}
                              >
                                {b.label} {Math.round(b.confidence)}%
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                        <span className="px-3 py-1 rounded-full bg-[#181A2A]/85 text-[10px] font-bold text-[#2DD4BF]">
                          SAHI HUD &middot; {rekog?.boxes?.length || 0} Targets
                        </span>
                        {(rekog?.horizon_recovered_count || 0) > 0 && (
                          <span className="px-2.5 py-1 rounded-full bg-[#181A2A]/85 text-[10px] font-bold text-[#38BDF8]">
                            +{rekog.horizon_recovered_count} Far-Horizon Zoom
                          </span>
                        )}
                      </div>
                    </div>
                  ) : viewMode === "heatmap" ? (
                    <div className="relative w-full h-full">
                      <img
                        src={analysis.images.heatmap_url}
                        alt="Fog Density Heatmap"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-[#181A2A]/85 text-[11px] font-semibold text-white">
                        Atmospheric Fog Density Map (1 - t)
                      </span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 w-full h-full gap-1 bg-[#121624]">
                      <div className="relative w-full h-full overflow-hidden">
                        <img src={analysis.images.raw_url} alt="Raw" className="w-full h-full object-cover" />
                        <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-full bg-[#181A2A]/85 text-[10px] font-bold text-white">
                          Before
                        </span>
                      </div>
                      <div className="relative w-full h-full overflow-hidden">
                        <img src={analysis.images.dehazed_url} alt="Dehazed" className="w-full h-full object-cover" />
                        <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-full bg-[#635BFF] text-[10px] font-bold text-white">
                          After Dehaze
                        </span>
                      </div>
                    </div>
                  )
                ) : previewLocal ? (
                  <div className="relative w-full h-full">
                    <img src={previewLocal} alt="Preview" className="w-full h-full object-cover opacity-80" />
                    <div className="absolute inset-0 flex items-center justify-center bg-[#181A2A]/40">
                      <button
                        onClick={() => runAnalysis(null)}
                        className="px-6 py-3 rounded-full bg-[#635BFF] hover:bg-[#524AE8] text-white font-bold text-sm shadow-xl"
                      >
                        Run DrishtiFog Analysis
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="w-full min-h-[290px] sm:min-h-0 sm:h-full flex flex-col items-center justify-center text-center px-5 py-7 sm:p-6 gap-3.5 bg-gradient-to-br from-[#171C2E] to-[#1E2540]">
                    <div className="h-12 w-12 sm:h-14 sm:w-14 shrink-0 rounded-2xl bg-[#635BFF]/20 text-[#9B95FF] flex items-center justify-center">
                      <Layers className="h-7 w-7" />
                    </div>
                    <div className="max-w-md">
                      <p className="text-sm font-bold text-white">
                        Upload any foggy Indian highway photo or pick a scenario above
                      </p>
                      <p className="text-xs text-slate-300 mt-1">
                        Runs bilateral-deblocked DCP dehazing, SAHI Far-Horizon Rekognition, wet-asphalt stopping physics, and Amazon Polly voice dispatch.
                      </p>
                    </div>
                    <button
                      onClick={() => runAnalysis("whiteout")}
                      className="shrink-0 px-5 py-2.5 rounded-full bg-[#635BFF] hover:bg-[#524AE8] text-white text-xs font-bold shadow-lg shadow-indigo-500/35 transition"
                    >
                      Launch Live Whiteout Demo
                    </button>
                  </div>
                )}
              </div>

              {/* Dual-Pass Rekognition Recovery Pill Bar */}
              <div className={`rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2 ${subTileCls}`}>
                <div className={`flex items-center gap-2 text-xs font-bold ${textMain}`}>
                  <Scan className="h-4 w-4 text-[#635BFF]" />
                  <span>Rekognition Dual-Pass</span>
                  {rekog && (
                    <span className={`font-medium ${textMuted}`}>
                      Raw {rekog.raw_instances} boxes &rarr;{" "}
                      <strong className="text-[#635BFF]">Dehazed {rekog.dehazed_instances} boxes</strong>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {rekog?.recovered_labels?.length ? (
                    rekog.recovered_labels.slice(0, 4).map((it, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 text-[11px] font-semibold flex items-center gap-1"
                      >
                        <TrendingUp className="h-3 w-3" />
                        {it.name} {it.is_new ? `${it.dehazed_conf}%` : `+${it.gain}%`}
                      </span>
                    ))
                  ) : rekog?.labels?.length ? (
                    rekog.labels.slice(0, 5).map((lbl, idx) => (
                      <span
                        key={idx}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                          dark ? "bg-slate-800 text-slate-200" : "bg-white text-slate-700 border border-indigo-100"
                        }`}
                      >
                        {lbl.name} <span className="text-[#635BFF]">{lbl.confidence}%</span>
                      </span>
                    ))
                  ) : (
                    <span className={`text-[11px] ${textMuted}`}>
                      Run an analysis to compare raw fog vs. dehazed hazard recovery
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT 4 COLS: LIVE ADVISORY FEED + SESSION HISTORY (Mirrors Notifications / Assignments) */}
            <div className="xl:col-span-4 space-y-5 flex flex-col">
              {/* Driver Advisory Card */}
              <div className={`${cardCls} rounded-[26px] p-5 space-y-3.5 flex-1`}>
                <div className="flex items-center justify-between">
                  <h3 className={`text-sm font-bold flex items-center gap-2 ${textMain}`}>
                    <Radio className="h-4 w-4 text-[#635BFF]" />
                    Live Safety Advisories
                  </h3>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#635BFF]/12 text-[#635BFF]">
                    {analysis?.advisory?.status === "LIVE" ? "Bedrock Live" : "Physics+AI"}
                  </span>
                </div>

                {analysis?.advisory ? (
                  <div className="space-y-3">
                    <div className={`rounded-2xl p-4 space-y-2 ${subTileCls}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-extrabold ${textMain}`}>
                          {activeCp?.name}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            dark ? sevMeta.pillDark : sevMeta.pillLight
                          }`}
                        >
                          Cap {metrics?.safe_speed_kmh} km/h
                        </span>
                      </div>
                      <div className="text-xs font-bold text-[#635BFF] leading-snug">
                        {analysis.advisory.headline}
                      </div>
                      <p className={`text-[11px] leading-relaxed ${textMuted}`}>
                        {analysis.advisory.driver_action}
                      </p>
                      <div className="pt-2 border-t border-indigo-200/40 dark:border-slate-700 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        {analysis.advisory.departure_recommendation}
                      </div>
                    </div>

                    {/* Weather Micro-Pills */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className={`rounded-2xl p-2.5 ${subTileCls}`}>
                        <div className={`text-[10px] font-semibold ${textMuted}`}>Temp</div>
                        <div className={`text-sm font-extrabold mt-0.5 ${textMain}`}>
                          {analysis.weather?.temp_c ?? 9.4}&deg;C
                        </div>
                      </div>
                      <div className={`rounded-2xl p-2.5 ${subTileCls}`}>
                        <div className={`text-[10px] font-semibold ${textMuted}`}>Humidity</div>
                        <div className="text-sm font-extrabold text-[#635BFF] mt-0.5">
                          {analysis.weather?.humidity_pct ?? 94}%
                        </div>
                      </div>
                      <div className={`rounded-2xl p-2.5 ${subTileCls}`}>
                        <div className={`text-[10px] font-semibold ${textMuted}`}>Dew Gap</div>
                        <div className="text-sm font-extrabold text-amber-500 mt-0.5">
                          {analysis.weather?.dew_spread_c ?? 0.8}&deg;C
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className={`rounded-2xl p-4 text-xs leading-relaxed ${subTileCls} ${textMuted}`}>
                    Select a highway checkpoint and upload a photo (or click{" "}
                    <strong className={textMain}>Dense Whiteout</strong>) to generate real-time lane instructions, stopping-distance physics, and audio dispatch.
                  </div>
                )}

                {alertResult && (
                  <div className="p-3 rounded-2xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-500" />
                    <div className="min-w-0">
                      <div className="font-bold">SNS Alert Sent ({alertResult.latency_ms}ms)</div>
                      <div className="text-[10px] font-mono opacity-80 truncate">
                        {alertResult.topic} &middot; {alertResult.message_id}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Session Runs Card */}
              <div className={`${cardCls} rounded-[26px] p-5 space-y-3`}>
                <div className="flex items-center justify-between">
                  <h3 className={`text-sm font-bold flex items-center gap-2 ${textMain}`}>
                    <History className="h-4 w-4 text-[#635BFF]" />
                    Recent Scans ({history.length})
                  </h3>
                  <span className={`text-[10px] font-semibold ${textMuted}`}>Click to load</span>
                </div>
                {history.length ? (
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {history.map((run) => {
                      const active = analysis?.run_id === run.run_id;
                      return (
                        <button
                          key={run.run_id}
                          onClick={() => {
                            setAnalysis(run);
                            setSelectedId(run.checkpoint.checkpoint_id);
                          }}
                          className={`w-full px-3.5 py-2.5 rounded-2xl flex items-center justify-between text-xs font-semibold transition ${
                            active
                              ? "bg-[#635BFF] text-white shadow-sm"
                              : dark
                              ? "bg-[#121726] text-slate-300 hover:bg-slate-800"
                              : "bg-[#F4F6FC] text-[#181A2A] hover:bg-[#EAEBF8]"
                          }`}
                        >
                          <span className="truncate">{run.checkpoint.name}</span>
                          <span className="font-mono text-[11px] opacity-90">
                            {run.metrics.visibility_m}m &middot; {run.metrics.safe_speed_kmh} km/h
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className={`text-xs py-3 text-center ${textMuted}`}>
                    Completed runs appear here for instant switching during your demo.
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* ROW 3 (SIGNATURE REFERENCE BOTTOM ROW): CORRIDOR TASKS (5) + VIBRANT INDIGO VMS CARD (3) + RINGS & POLLY AUDIO (4) */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Corridor Checkpoints Progress List (Mirrors "Today tasks") */}
            <div className={`xl:col-span-5 ${cardCls} rounded-[26px] p-5 space-y-3.5`}>
              <div className="flex items-center justify-between">
                <h3 className={`text-sm font-bold ${textMain}`}>
                  Corridor Checkpoints ({filteredCheckpoints.length})
                </h3>
                <span className="text-[11px] font-semibold text-[#635BFF]">
                  Avg {corridor ? `${corridor.summary.avg_visibility_m}m` : "--"}
                </span>
              </div>

              <div className="space-y-2 max-h-[290px] overflow-y-auto pr-1">
                {filteredCheckpoints.map((cp) => {
                  const st = SEVERITY_STYLE[cp.severity] || SEVERITY_STYLE.MODERATE;
                  const pct = Math.max(8, Math.min(100, (Number(cp.visibility_m) / 450) * 100));
                  const isSel = cp.checkpoint_id === selectedId;
                  return (
                    <button
                      key={cp.checkpoint_id}
                      onClick={() => setSelectedId(cp.checkpoint_id)}
                      className={`w-full p-3 rounded-2xl flex items-center justify-between gap-3 text-left transition ${
                        isSel
                          ? dark
                            ? "bg-[#635BFF]/20 border border-[#635BFF]/50"
                            : "bg-[#EFEFFE] border border-[#635BFF]/40"
                          : dark
                          ? "bg-[#121726] hover:bg-slate-800/80 border border-transparent"
                          : "bg-[#F8F9FD] hover:bg-[#F1F3FA] border border-transparent"
                      }`}
                    >
                      <div className="min-w-0 w-36 sm:w-44">
                        <div className={`text-xs font-bold truncate ${textMain}`}>{cp.name}</div>
                        <div className={`text-[10px] truncate ${textMuted}`}>{cp.highway}</div>
                      </div>

                      <div className="flex-1 flex items-center gap-2.5 min-w-[90px]">
                        <div
                          className={`h-2 flex-1 rounded-full overflow-hidden ${
                            dark ? "bg-slate-800" : "bg-indigo-100/80"
                          }`}
                        >
                          <div
                            className={`h-full rounded-full ${st.bar} transition-all duration-500`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className={`text-[11px] font-mono font-bold w-11 text-right ${textMain}`}>
                          {Math.round(cp.visibility_m)}m
                        </span>
                      </div>

                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                          dark ? st.pillDark : st.pillLight
                        }`}
                      >
                        {cp.safe_speed_kmh} km/h
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Vibrant Indigo Feature Card (Mirrors "Go premium!") -> Live Overhead Gantry (VMS) */}
            <div className="xl:col-span-3 indigo-card rounded-[26px] p-5 text-white flex flex-col justify-between gap-4">
              <div className="space-y-2.5 text-center">
                <div className="h-12 w-12 mx-auto rounded-2xl bg-white/15 backdrop-blur-sm flex items-center justify-center">
                  <Activity className="h-6 w-6 text-white" />
                </div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-indigo-100">
                  Live NHAI Gantry (VMS)
                </div>
                <h3 className="text-lg font-extrabold tracking-tight leading-snug">
                  {activeCp?.name || "Yamuna Expressway"}
                </h3>
              </div>

              <div className="rounded-2xl bg-[#141628]/85 border border-white/15 p-3.5 font-mono text-[10px] text-center space-y-1.5 shadow-inner">
                <div className="text-amber-300 font-bold tracking-wide truncate">{vmsLines[0]}</div>
                <div className="text-indigo-100/90 truncate">{vmsLines[1]}</div>
                <div className="pt-1 border-t border-white/10 text-xs font-extrabold text-white tracking-wider truncate">
                  {vmsLines[2]}
                </div>
              </div>

              <button
                onClick={handleDispatchAlert}
                disabled={alertSending || !activeCp}
                className="w-full py-2.5 px-4 rounded-full bg-[#181A2A] hover:bg-white hover:text-[#181A2A] text-white text-xs font-bold shadow-lg transition disabled:opacity-50"
              >
                {alertSending ? "Publishing SNS..." : "Push to SNS & Gantry"}
              </button>
            </div>
                        <form
              onSubmit={handleSubscribeEmail}
              className="w-full basis-full mt-3 pt-3 border-t border-slate-300/60 space-y-2"
            >
              <label className="block text-xs font-semibold opacity-90">
                Subscribe for alerts!
              </label>
              <input
                type="email"
                required
                value={subEmail}
                onChange={(e) => setSubEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="block w-full min-w-[220px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#635BFF] focus:outline-none focus:ring-2 focus:ring-[#635BFF]/40"
              />
              <button
                type="submit"
                disabled={subLoading}
                className="w-full rounded-lg bg-[#635BFF] hover:bg-[#5249e8] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
              >
                {subLoading ? "Subscribing..." : "Subscribe"}
              </button>
              {subStatus && (
                <div className={`text-[11px] leading-snug ${subStatus.ok ? "text-emerald-600" : "text-rose-500"}`}>
                  {subStatus.text}
                </div>
              )}
            </form>

            {/* Circular Donut Gauges + Amazon Polly Radio Card (Mirrors 90%/68% Rings + "Board meeting") */}
            <div className="xl:col-span-4 flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className={`${cardCls} rounded-[24px] p-4`}>
                  <RingGauge
                    value={clarityPct}
                    color="#10B981"
                    label="Road Clarity"
                    sublabel={`${Math.round(100 - clarityPct)}% haze load`}
                    dark={dark}
                  />
                </div>
                <div className={`${cardCls} rounded-[24px] p-4`}>
                  <RingGauge
                    value={simPhysics.safetyPct}
                    color={simPhysics.isUnsafe ? "#F43F5E" : "#635BFF"}
                    label="Braking Margin"
                    sublabel={`At ${simSpeed} km/h`}
                    dark={dark}
                  />
                </div>
              </div>

              {/* Amazon Polly Radio Dispatch Card (Mirrors "Board meeting") */}
              <div className={`${cardCls} rounded-[24px] p-5 flex-1 flex flex-col justify-between gap-3`}>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className={`text-sm font-bold flex items-center gap-2 ${textMain}`}>
                      <Volume2 className="h-4 w-4 text-[#635BFF]" />
                      Amazon Polly Broadcast
                    </h3>
                    <p className={`text-[11px] mt-0.5 ${textMuted}`}>
                      Voice: {analysis?.voice_dispatch?.voice || "Kajal (Indian English Neural)"}
                    </p>
                  </div>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-300">
                    {analysis?.voice_dispatch?.status || "READY"}
                  </span>
                </div>

                {analysis?.voice_dispatch?.audio_data_url || analysis?.voice_dispatch?.audio_url ? (
                  <div className="space-y-2">
                    <audio
                      key={analysis.run_id}
                      controls
                      preload="auto"
                      className="w-full h-9"
                      src={analysis.voice_dispatch.audio_data_url || analysis.voice_dispatch.audio_url}
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => speakBrowserFallback(analysis.advisory?.voice_script)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition ${
                          dark
                            ? "bg-slate-800 text-slate-300 hover:text-white"
                            : "bg-[#F1F3FA] text-slate-600 hover:text-[#181A2A]"
                        }`}
                      >
                        Browser Backup
                      </button>
                      <button
                        onClick={handleDispatchAlert}
                        className="px-3.5 py-1.5 rounded-full bg-[#635BFF] hover:bg-[#5148E5] text-white text-[11px] font-bold transition"
                      >
                        Send Alert
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className={`text-xs ${textMuted}`}>Run a scan to synthesize spoken dispatch</span>
                    <button
                      onClick={() => runAnalysis("whiteout")}
                      className="px-4 py-1.5 rounded-full bg-[#635BFF] hover:bg-[#5148E5] text-white text-xs font-bold shrink-0 transition"
                    >
                      Generate
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* ROW 4: STOPPING-DISTANCE PHYSICS (6) + LIVE CORRIDOR MAP (6) */}
          <section ref={physicsSecRef} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Stopping-Distance Physics + 24h Clearing Curve */}
            <div className={`lg:col-span-6 ${cardCls} rounded-[26px] p-5 space-y-4`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className={`text-sm font-bold flex items-center gap-2 ${textMain}`}>
                    <Gauge className="h-4 w-4 text-[#635BFF]" />
                    Interactive Stopping-Distance Physics
                  </h3>
                  <p className={`text-[11px] mt-0.5 ${textMuted}`}>
                    Slide vehicle speed &amp; surface grip against live road visibility
                  </p>
                </div>
                <span
                  className={`text-[11px] font-bold px-3 py-1 rounded-full border ${
                    simPhysics.isUnsafe
                      ? dark
                        ? "bg-rose-500/15 text-rose-300 border-rose-500/35"
                        : "bg-rose-50 text-rose-600 border-rose-200"
                      : dark
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200"
                  }`}
                >
                  {simPhysics.isUnsafe
                    ? `Overshoot +${Math.abs(simPhysics.marginM)}m`
                    : `Safe Buffer +${simPhysics.marginM}m`}
                </span>
              </div>

              <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl p-4 ${subTileCls}`}>
                <div className="space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className={textMuted}>Cruise Speed</span>
                    <span className={`font-extrabold ${textMain}`}>{simSpeed} km/h</span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={120}
                    step={5}
                    value={simSpeed}
                    onChange={(e) => setSimSpeed(Number(e.target.value))}
                    className="w-full indigo-range"
                  />
                  <div className={`flex justify-between text-[10px] ${textMuted}`}>
                    <span>30</span>
                    <span>80</span>
                    <span>120 km/h</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className={`text-xs ${textMuted}`}>Road Grip (&mu; = {simPhysics.mu})</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ROAD_SURFACES.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => setSurfaceId(s.id)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition ${
                          surfaceId === s.id
                            ? "bg-[#635BFF] text-white shadow-sm"
                            : dark
                            ? "bg-slate-800 text-slate-300"
                            : "bg-white text-slate-600 border border-indigo-100"
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className={`font-semibold ${textMain}`}>Measured Road Sightline</span>
                    <span className="font-mono font-bold text-[#635BFF]">{visM} m</span>
                  </div>
                  <div className={`h-2.5 rounded-full overflow-hidden ${dark ? "bg-slate-800" : "bg-[#ECEFFA]"}`}>
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, (visM / 300) * 100)}%`,
                        backgroundColor: sevMeta.hex,
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className={`font-semibold ${textMain}`}>
                      Stopping Distance ({simPhysics.reactionM}m react + {simPhysics.brakingM}m brake)
                    </span>
                    <span className={`font-mono font-bold ${simPhysics.isUnsafe ? "text-rose-500" : "text-emerald-500"}`}>
                      {simPhysics.totalStopM} m
                    </span>
                  </div>
                  <div className={`h-2.5 rounded-full overflow-hidden flex ${dark ? "bg-slate-800" : "bg-[#ECEFFA]"}`}>
                    <div
                      className="h-full bg-amber-400 transition-all duration-200"
                      style={{ width: `${Math.min(100, (simPhysics.reactionM / 300) * 100)}%` }}
                    />
                    <div
                      className={`h-full transition-all duration-200 ${
                        simPhysics.isUnsafe ? "bg-rose-500" : "bg-emerald-500"
                      }`}
                      style={{ width: `${Math.min(100, (simPhysics.brakingM / 300) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* 24-Hour Visibility Forecast Curve */}
              <div className="pt-2 border-t border-indigo-100/70 dark:border-slate-800">
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-xs font-bold flex items-center gap-1.5 ${textMain}`}>
                    <Wind className="h-3.5 w-3.5 text-[#635BFF]" />
                    24-Hour Fog Clearing Forecast
                  </span>
                  <span className={`text-[10px] font-semibold ${textMuted}`}>
                    {analysis?.weather?.source || "Open-Meteo Live"}
                  </span>
                </div>
                <ForecastCurve data={analysis?.weather?.hourly_forecast} dark={dark} />
              </div>
            </div>

            {/* Live Yamuna & Agra-Lucknow Map + AWS Execution Trace */}
            <div ref={mapSecRef} className="lg:col-span-6 space-y-5 flex flex-col">
              <div className={`${cardCls} rounded-[26px] p-5 space-y-3`}>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className={`text-sm font-bold flex items-center gap-2 ${textMain}`}>
                      <MapPin className="h-4 w-4 text-[#635BFF]" />
                      Yamuna &amp; Agra-Lucknow Fog Corridor
                    </h3>
                    <p className={`text-[11px] mt-0.5 ${textMuted}`}>
                      Click any marker to inspect DynamoDB live visibility state
                    </p>
                  </div>
                  <div className={`hidden sm:flex items-center gap-2.5 text-[10px] font-semibold ${textMuted}`}>
                    <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-rose-500" />Crit</span>
                    <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-orange-500" />High</span>
                    <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" />Clear</span>
                  </div>
                </div>

                <CorridorMap
                  checkpoints={checkpoints}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  dark={dark}
                />
              </div>

              {/* AWS Execution Trace Strip */}
              <div ref={cloudSecRef} className={`${cardCls} rounded-[26px] p-5 space-y-3 flex-1`}>
                <div className="flex items-center justify-between">
                  <h3 className={`text-sm font-bold flex items-center gap-2 ${textMain}`}>
                    <Database className="h-4 w-4 text-[#635BFF]" />
                    AWS Cloud Execution Trace
                  </h3>
                  <span className="text-[11px] font-mono font-bold text-[#635BFF]">
                    {analysis ? `${(analysis.aws_trace.total_pipeline_ms / 1000).toFixed(1)}s total` : "ap-south-1 ready"}
                  </span>
                </div>

                {analysis?.aws_trace ? (
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className={`rounded-2xl p-3 flex items-center justify-between ${subTileCls}`}>
                      <span className={`flex items-center gap-1.5 font-semibold ${textMuted}`}>
                        <HardDrive className="h-3.5 w-3.5 text-[#635BFF]" /> S3 Media
                      </span>
                      <span className={`font-mono font-bold ${textMain}`}>{analysis.aws_trace.s3_latency_ms}ms</span>
                    </div>
                    <div className={`rounded-2xl p-3 flex items-center justify-between ${subTileCls}`}>
                      <span className={`flex items-center gap-1.5 font-semibold ${textMuted}`}>
                        <Database className="h-3.5 w-3.5 text-[#635BFF]" /> DynamoDB
                      </span>
                      <span className={`font-mono font-bold ${textMain}`}>
                        {analysis.aws_trace.dynamodb_key} ({analysis.aws_trace.dynamodb_latency_ms}ms)
                      </span>
                    </div>
                    <div className={`rounded-2xl p-3 flex items-center justify-between ${subTileCls}`}>
                      <span className={`font-semibold ${textMuted}`}>Rekognition</span>
                      <span className="font-mono font-bold text-emerald-500">
                        SAHI ({analysis.rekognition.dehazed_instances} boxes)
                      </span>
                    </div>
                    <div className={`rounded-2xl p-3 flex items-center justify-between ${subTileCls}`}>
                      <span className={`font-semibold ${textMuted}`}>Polly Voice</span>
                      <span className="font-mono font-bold text-[#635BFF] truncate max-w-[110px]">
                        {analysis.aws_trace.polly_voice}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className={`rounded-2xl p-4 text-xs text-center ${subTileCls} ${textMuted}`}>
                    Run any scan to inspect live S3 upload latency, DynamoDB sync, SAHI Rekognition count, and Polly neural synthesis.
                  </div>
                )}
              </div>
            </div>
          </section>
            </div>
          )}
        </div>
      </div>

      {/* Floating Back-to-Top Pill Button */}
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        aria-label="Back to top"
        title="Back to top"
        className={`fixed bottom-20 right-6 z-[600] h-10 px-3.5 rounded-full bg-[#181A2A] hover:bg-[#5148E5] text-white text-xs font-bold flex items-center gap-1.5 shadow-[0_14px_30px_-8px_rgba(99,91,255,0.65)] transition-all duration-300 ${
          showBackToTop
            ? "opacity-100 translate-y-0 pointer-events-auto"
            : "opacity-0 translate-y-4 pointer-events-none"
        }`}
      >
        <ArrowUp className="h-4 w-4" />
        <span className="hidden sm:inline">Top</span>
      </button>

      {/* Floating DrishtiAI Co-Pilot Assistant */}
      <AskAIAssistant
        apiBase={API_BASE}
        dark={dark}
        selectedId={selectedId}
        activeCheckpoint={activeCp}
        analysis={analysis}
        onSelectCheckpoint={setSelectedId}
        onNavigate={navigateTo}
        onRunPreset={runAnalysis}
        onTriggerSns={handleDispatchAlert}
      />
    </div>
  );
}
