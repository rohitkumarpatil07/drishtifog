import React, { useEffect, useMemo, useState } from "react";
import CheckpointSelect from "./CheckpointSelect.jsx";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  CloudFog,
  Compass,
  Gauge,
  MapPin,
  Navigation,
  Route,
  ShieldAlert,
  Sparkles,
  Truck,
  Volume2,
} from "lucide-react";

const VEHICLES = [
  { id: "hatchback", label: "Hatchback / Sedan", mu: 0.38, reaction: 1.8, maxSpeed: 100, icon: Car },
  { id: "suv", label: "SUV / Crossover", mu: 0.35, reaction: 2.0, maxSpeed: 100, icon: Compass },
  { id: "truck", label: "Heavy Truck / Bus", mu: 0.26, reaction: 2.3, maxSpeed: 80, icon: Truck },
];

// Realistic North India winter diurnal visibility curve (multiplier vs midday baseline)
const DIURNAL_CURVE = [
  0.34, 0.28, 0.22, 0.18, 0.16, 0.15, 0.17, 0.25,
  0.42, 0.68, 0.88, 1.02, 1.12, 1.18, 1.15, 1.06,
  0.94, 0.78, 0.58, 0.45, 0.39, 0.36, 0.35, 0.34,
];

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.18; // expressway road factor
}

function calcSpeedAndStop(visM, vehicle) {
  const g = 9.81;
  const effD = Math.max(14, visM / 1.25);
  const a = 1 / (2 * vehicle.mu * g);
  const b = vehicle.reaction;
  const vMs = (-b + Math.sqrt(b * b + 4 * a * effD)) / (2 * a);
  const clamped = Math.max(15, Math.min(vehicle.maxSpeed, vMs * 3.6));
  const safeSpeed = Math.floor(clamped / 5) * 5;

  const vCruise = Math.min(vehicle.maxSpeed, 80) / 3.6;
  const stop80 = vCruise * vehicle.reaction + (vCruise * vCruise) / (2 * vehicle.mu * g);
  const vSafe = safeSpeed / 3.6;
  const stopSafe = vSafe * vehicle.reaction + (vSafe * vSafe) / (2 * vehicle.mu * g);
  return {
    safeSpeed,
    stop80: Number(stop80.toFixed(1)),
    stopSafe: Number(stopSafe.toFixed(1)),
  };
}

function sevForVis(vis) {
  if (vis < 60) return "CRITICAL";
  if (vis < 150) return "HIGH";
  if (vis < 350) return "MODERATE";
  return "CLEAR";
}

function getIstNowInfo() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (t) => fmt.find((p) => p.type === t)?.value || "00";
  const dateStr = `${get("year")}-${get("month")}-${get("day")}`;
  const hour = Number(get("hour")) % 24;
  return { dateStr, hour };
}

function addDaysToIso(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function formatDayShort(dateStr, dayOffset = 0) {
  const iso = dayOffset ? addDaysToIso(dateStr, dayOffset) : dateStr;
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(dt);
}

function fmtHour(hFloat) {
  const totalMin = Math.round(((hFloat % 24) + 24) % 24 * 60);
  const hh = String(Math.floor(totalMin / 60) % 24).padStart(2, "0");
  const mm = String(totalMin % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export default function TripPlannerView({
  checkpoints,
  dark,
  severityStyle,
  onInspectCheckpoint,
}) {
  const [originId, setOriginId] = useState(checkpoints[0]?.checkpoint_id || "cp-01");
  const [destId, setDestId] = useState(checkpoints[checkpoints.length - 1]?.checkpoint_id || "cp-08");
  const [vehicleId, setVehicleId] = useState("suv");
  const istNow = useMemo(() => getIstNowInfo(), []);
  const [travelDate, setTravelDate] = useState(() => getIstNowInfo().dateStr);
  const [departHour, setDepartHour] = useState(() => getIstNowInfo().hour);
  const [selectedLegIdx, setSelectedLegIdx] = useState(0);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const cardCls = dark ? "soft-card-dark" : "soft-card";
  const subTileCls = dark
    ? "bg-[#121726] border border-slate-700/60"
    : "bg-[#F4F6FC] border border-indigo-100/80";
  const textMain = dark ? "text-white" : "text-[#181A2A]";
  const textMuted = dark ? "text-slate-400" : "text-slate-500";

  const vehicle = VEHICLES.find((v) => v.id === vehicleId) || VEHICLES[1];

  const routeNodes = useMemo(() => {
    if (!checkpoints.length) return [];
    const sIdx = checkpoints.findIndex((c) => c.checkpoint_id === originId);
    const eIdx = checkpoints.findIndex((c) => c.checkpoint_id === destId);
    if (sIdx === -1 || eIdx === -1) return checkpoints;
    if (sIdx <= eIdx) return checkpoints.slice(sIdx, eIdx + 1);
    return checkpoints.slice(eIdx, sIdx + 1).reverse();
  }, [checkpoints, originId, destId]);

  const simulateTrip = (startH) => {
    if (routeNodes.length < 2) {
      return {
        legs: [],
        totalKm: 0,
        safeMins: 0,
        normalMins: 0,
        minVis: 0,
        criticalCount: 0,
        safetyScore: 100,
      };
    }

    let elapsedH = 0;
    let totalKm = 0;
    let minVis = 9999;
    let criticalCount = 0;
    const legs = [];

    for (let i = 0; i < routeNodes.length - 1; i++) {
      const a = routeNodes[i];
      const b = routeNodes[i + 1];
      const distKm = Math.max(12, Math.round(haversineKm(a.lat, a.lon, b.lat, b.lon)));
      const arrivalH = startH + elapsedH;
      const hrIdx = Math.floor(((arrivalH % 24) + 24) % 24);
      const diurnal = DIURNAL_CURVE[hrIdx] ?? 0.5;

      // Anchor predicted leg visibility to live DynamoDB corridor state + diurnal curve
      const livePairVis = (Number(a.visibility_m || 150) + Number(b.visibility_m || 150)) / 2;
      const baseClear = Math.max(180, Math.min(520, livePairVis * 1.45));
      const predVis = Math.round(Math.max(25, Math.min(800, baseClear * diurnal)));
      const sev = sevForVis(predVis);
      const { safeSpeed, stop80, stopSafe } = calcSpeedAndStop(predVis, vehicle);

      const legMins = Math.round((distKm / Math.max(15, safeSpeed)) * 60);
      elapsedH += legMins / 60;
      totalKm += distKm;
      if (predVis < minVis) minVis = predVis;
      if (sev === "CRITICAL" || sev === "HIGH") criticalCount += 1;

      const depDayOffset = Math.floor(arrivalH / 24);
      const arrDayOffset = Math.floor((startH + elapsedH) / 24);
      legs.push({
        idx: i,
        from: a,
        to: b,
        distKm,
        depDayOffset,
        arrDayOffset,
        departTime: `${fmtHour(arrivalH)}${depDayOffset > 0 ? ` (+${depDayOffset}d)` : ""}`,
        arriveTime: `${fmtHour(startH + elapsedH)}${arrDayOffset > 0 ? ` (+${arrDayOffset}d)` : ""}`,
        predVis,
        sev,
        safeSpeed,
        stop80,
        stopSafe,
        marginM: Number((predVis - stopSafe).toFixed(1)),
        legMins,
      });
    }

    const safeMins = Math.round(elapsedH * 60);
    const normalMins = Math.round((totalKm / Math.min(vehicle.maxSpeed, 90)) * 60);
    const avgVis = legs.reduce((s, l) => s + l.predVis, 0) / Math.max(1, legs.length);
    const safetyScore = Math.max(15, Math.min(99, Math.round((avgVis / 360) * 100 - criticalCount * 8)));

    return { legs, totalKm, safeMins, normalMins, minVis, criticalCount, safetyScore };
  };

  const currentTrip = useMemo(
    () => simulateTrip(departHour),
    [routeNodes, vehicle, departHour]
  );

  // Evaluate all 24 departure hours for the clickable Departure Risk Strip
  const hourlyOptions = useMemo(() => {
    return Array.from({ length: 24 }, (_, hr) => {
      const sim = simulateTrip(hr);
      return {
        hour: hr,
        label: `${String(hr).padStart(2, "0")}:00`,
        safetyScore: sim.safetyScore,
        minVis: sim.minVis,
        safeMins: sim.safeMins,
        sev: sevForVis(sim.minVis),
      };
    });
  }, [routeNodes, vehicle]);

  const bestOption = useMemo(() => {
    return hourlyOptions.reduce(
      (best, cur) => (cur.safetyScore > best.safetyScore ? cur : best),
      hourlyOptions[11] || hourlyOptions[0]
    );
  }, [hourlyOptions]);

  const activeLeg = currentTrip.legs[Math.min(selectedLegIdx, Math.max(0, currentTrip.legs.length - 1))];
  const delayMins = Math.max(0, currentTrip.safeMins - currentTrip.normalMins);

  const speakRouteBriefing = () => {
    if (!("speechSynthesis" in window) || !currentTrip.legs.length) return;
    window.speechSynthesis.cancel();
    const text = `DrishtiFog trip briefing from ${routeNodes[0]?.name} to ${routeNodes[routeNodes.length - 1]?.name}, departing at ${fmtHour(departHour)}. Total distance ${currentTrip.totalKm} kilometers, safe travel time ${Math.floor(currentTrip.safeMins / 60)} hours ${currentTrip.safeMins % 60} minutes. Minimum expected visibility is ${currentTrip.minVis} meters. Best departure window is ${bestOption?.label} with safety score ${bestOption?.safetyScore} percent.`;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    u.rate = 0.96;
    window.speechSynthesis.speak(u);
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className={`${cardCls} rounded-[26px] p-5 flex flex-wrap items-center justify-between gap-4`}>
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#635BFF]/12 text-[#635BFF]">
            <Route className="h-3.5 w-3.5" /> Safe Corridor Departure Simulator
          </span>
          <h2 className={`text-xl font-extrabold tracking-tight mt-1.5 ${textMain}`}>
            Expressway Trip Planner &amp; Fog Timing
          </h2>
          <p className={`text-xs mt-0.5 ${textMuted}`}>
            Click any departure hour or highway segment below to inspect arrival visibility, braking margins, and delay impact.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              const cur = getIstNowInfo();
              setTravelDate(cur.dateStr);
              setDepartHour(cur.hour);
            }}
            className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
              dark
                ? "bg-[#121726] text-slate-200 border border-slate-700 hover:bg-slate-800"
                : "bg-[#F4F6FC] text-[#181A2A] border border-indigo-100 hover:bg-[#EAEBF8]"
            }`}
          >
            <Clock className="h-3.5 w-3.5 text-[#635BFF]" />
            Leave Now ({String(istNow.hour).padStart(2, "0")}:00)
          </button>
          <button
            onClick={() => setDepartHour(bestOption?.hour ?? 11)}
            className="px-4 py-2 rounded-full bg-emerald-500/15 hover:bg-emerald-500 hover:text-white text-emerald-600 dark:text-emerald-300 text-xs font-bold flex items-center gap-1.5 transition"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Best Departure ({bestOption?.label})
          </button>
          <button
            onClick={speakRouteBriefing}
            className="px-4 py-2 rounded-full bg-[#635BFF] hover:bg-[#5148E5] text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-indigo-500/30 transition"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Voice Briefing
          </button>
        </div>
      </div>

      {/* Controls Grid: Origin / Destination / Vehicle / Departure Slider */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className={`xl:col-span-8 ${cardCls} rounded-[26px] p-5 space-y-5`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <CheckpointSelect
              label="Origin Checkpoint"
              checkpoints={checkpoints}
              value={originId}
              onChange={(id) => {
                setOriginId(id);
                setSelectedLegIdx(0);
              }}
              dark={dark}
              variant="field"
            />
            <CheckpointSelect
              label="Destination Checkpoint"
              checkpoints={checkpoints}
              value={destId}
              onChange={(id) => {
                setDestId(id);
                setSelectedLegIdx(0);
              }}
              dark={dark}
              variant="field"
            />
          </div>

          {/* Vehicle Class Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {VEHICLES.map((v) => {
                const Icon = v.icon;
                const active = v.id === vehicleId;
                return (
                  <button
                    key={v.id}
                    onClick={() => setVehicleId(v.id)}
                    className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
                      active
                        ? "bg-[#635BFF] text-white shadow-sm"
                        : dark
                        ? "bg-[#121726] text-slate-300 border border-slate-700"
                        : "bg-[#F4F6FC] text-slate-600 border border-indigo-100"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {v.label}
                  </button>
                );
              })}
            </div>
            <span className={`text-[11px] font-mono font-semibold ${textMuted}`}>
              Grip &mu;={vehicle.mu} &middot; React {vehicle.reaction}s &middot; Max {vehicle.maxSpeed} km/h
            </span>
          </div>

          {/* Travel Day & Date Picker */}
          <div className={`rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5 ${subTileCls}`}>
            <div className={`flex items-center gap-2 text-xs font-bold ${textMain}`}>
              <Calendar className="h-4 w-4 text-[#635BFF]" />
              <span>Travel Date:</span>
              <span className="text-[#635BFF]">{formatDayShort(travelDate)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTravelDate(istNow.dateStr)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold transition ${
                  travelDate === istNow.dateStr
                    ? "bg-[#635BFF] text-white"
                    : dark
                    ? "bg-slate-800 text-slate-300"
                    : "bg-white text-slate-600 border border-indigo-100"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setTravelDate(addDaysToIso(istNow.dateStr, 1))}
                className={`px-3 py-1 rounded-full text-[11px] font-bold transition ${
                  travelDate === addDaysToIso(istNow.dateStr, 1)
                    ? "bg-[#635BFF] text-white"
                    : dark
                    ? "bg-slate-800 text-slate-300"
                    : "bg-white text-slate-600 border border-indigo-100"
                }`}
              >
                Tomorrow
              </button>
              <input
                type="date"
                value={travelDate}
                min={istNow.dateStr}
                max={addDaysToIso(istNow.dateStr, 14)}
                onChange={(e) => e.target.value && setTravelDate(e.target.value)}
                className={`px-3 py-1 rounded-full text-[11px] font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-[#635BFF]/40 ${
                  dark
                    ? "bg-slate-800 text-white border border-slate-700"
                    : "bg-white text-[#181A2A] border border-indigo-100"
                }`}
              />
            </div>
          </div>

          {/* Clickable 24-Hour Departure Risk Bar Strip */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-xs font-bold flex items-center gap-1.5 ${textMain}`}>
                <Clock className="h-3.5 w-3.5 text-[#635BFF]" />
                Click Any Departure Hour (IST) to Simulate
              </span>
              <span className="text-xs font-mono font-extrabold text-[#635BFF]">
                {formatDayShort(travelDate)} &middot; {fmtHour(departHour)} IST
              </span>
            </div>

            <div className="grid grid-cols-12 sm:grid-cols-[repeat(24,minmax(0,1fr))] gap-1 items-end h-24 pt-3">
              {hourlyOptions.map((opt) => {
                const st = severityStyle[opt.sev] || severityStyle.MODERATE;
                const isSel = opt.hour === departHour;
                const isBest = opt.hour === bestOption?.hour;
                return (
                  <button
                    key={opt.hour}
                    type="button"
                    onClick={() => setDepartHour(opt.hour)}
                    title={`Depart ${opt.label}: Safety ${opt.safetyScore}%, Min Vis ${opt.minVis}m`}
                    className="group flex flex-col items-center justify-end h-full gap-1 focus:outline-none"
                  >
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        isSel
                          ? "ring-2 ring-[#635BFF] scale-y-105 opacity-100"
                          : "opacity-75 group-hover:opacity-100"
                      }`}
                      style={{
                        height: `${Math.max(18, opt.safetyScore)}%`,
                        backgroundColor: isSel ? "#635BFF" : st.hex,
                      }}
                    />
                    <span
                      className={`text-[9px] font-mono ${
                        isSel
                          ? "font-extrabold text-[#635BFF]"
                          : isBest
                          ? "font-bold text-emerald-500"
                          : textMuted
                      }`}
                    >
                      {opt.hour % 2 === 0 || isSel ? String(opt.hour).padStart(2, "0") : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right 4 Cols: Leave Now vs Wait Verdict Card */}
        <div className="xl:col-span-4 indigo-card rounded-[26px] p-5 text-white flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-100">
              Trip Safety Verdict
            </span>
            <div className="flex items-baseline justify-between">
              <div className="text-4xl font-extrabold tracking-tight">
                {currentTrip.safetyScore}%
              </div>
              <span className="text-xs font-bold px-3 py-1 rounded-full bg-white/15">
                {currentTrip.safetyScore >= 75
                  ? "Safe Window"
                  : currentTrip.safetyScore >= 45
                  ? "Caution Advised"
                  : "Delay Departure"}
              </span>
            </div>
            <p className="text-xs text-indigo-100/90 pt-1">
              {currentTrip.totalKm} km corridor &middot; Min sightline{" "}
              <strong>{currentTrip.minVis}m</strong> across {currentTrip.legs.length} legs.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl bg-[#141628]/75 border border-white/15 p-3">
              <div className="text-[10px] text-indigo-200 font-semibold">Safe Fog ETA</div>
              <div className="text-lg font-extrabold font-mono mt-0.5">
                {Math.floor(currentTrip.safeMins / 60)}h {currentTrip.safeMins % 60}m
              </div>
              <div className="text-[10px] text-amber-300">+{delayMins}m fog slowdown</div>
            </div>
            <div className="rounded-2xl bg-[#141628]/75 border border-white/15 p-3">
              <div className="text-[10px] text-indigo-200 font-semibold">Optimal Window</div>
              <div className="text-lg font-extrabold font-mono text-emerald-300 mt-0.5">
                {bestOption?.label}
              </div>
              <div className="text-[10px] text-emerald-200">
                Score {bestOption?.safetyScore}% ({bestOption?.minVis}m)
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white/12 p-3 text-[11px] leading-relaxed">
            {currentTrip.criticalCount > 0 ? (
              <span>
                <strong>{currentTrip.criticalCount} high-fog leg(s)</strong> encountered if leaving at{" "}
                {fmtHour(departHour)}. Shifting departure to <strong>{bestOption?.label}</strong>{" "}
                cuts braking risk significantly.
              </span>
            ) : (
              <span>
                All {currentTrip.legs.length} corridor segments maintain clear braking margins for a{" "}
                <strong>{vehicle.label}</strong>.
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Click-to-Inspect Route Legs Timeline + Detailed Leg Analyzer */}
      {currentTrip.legs.length > 0 ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className={`xl:col-span-7 ${cardCls} rounded-[26px] p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h3 className={`text-sm font-bold flex items-center gap-2 ${textMain}`}>
                <Navigation className="h-4 w-4 text-[#635BFF]" />
                Segment-by-Segment Route Forecast (Click Any Leg)
              </h3>
              <span className={`text-[11px] font-mono ${textMuted}`}>{currentTrip.totalKm} km</span>
            </div>

            <div className="space-y-2">
              {currentTrip.legs.map((leg) => {
                const st = severityStyle[leg.sev] || severityStyle.MODERATE;
                const isSel = activeLeg?.idx === leg.idx;
                return (
                  <button
                    key={leg.idx}
                    onClick={() => setSelectedLegIdx(leg.idx)}
                    className={`w-full p-3.5 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-left transition ${
                      isSel
                        ? dark
                          ? "bg-[#635BFF]/20 border border-[#635BFF]/60"
                          : "bg-[#EFEFFE] border border-[#635BFF]/50"
                        : dark
                        ? "bg-[#121726] hover:bg-slate-800/80 border border-transparent"
                        : "bg-[#F8F9FD] hover:bg-[#F1F3FA] border border-transparent"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`text-xs font-bold flex items-center gap-1.5 ${textMain}`}>
                        <span className="truncate">{leg.from.name}</span>
                        <ArrowRight className="h-3 w-3 text-[#635BFF] shrink-0" />
                        <span className="truncate">{leg.to.name}</span>
                      </div>
                      <div className={`text-[10px] font-mono mt-0.5 ${textMuted}`}>
                        {leg.departTime} &rarr; {leg.arriveTime} IST &middot; {leg.distKm} km &middot; {leg.legMins} min
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-xs font-mono font-bold ${textMain}`}>{leg.predVis}m</span>
                      <span
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                          dark ? st.pillDark : st.pillLight
                        }`}
                      >
                        Cap {leg.safeSpeed} km/h
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Leg Physics Inspector */}
          {activeLeg && (
            <div className={`xl:col-span-5 ${cardCls} rounded-[26px] p-5 flex flex-col justify-between gap-4`}>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#635BFF] uppercase tracking-wider">
                    Leg #{activeLeg.idx + 1} Deep Inspection
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                      dark
                        ? (severityStyle[activeLeg.sev] || severityStyle.MODERATE).pillDark
                        : (severityStyle[activeLeg.sev] || severityStyle.MODERATE).pillLight
                    }`}
                  >
                    {activeLeg.sev}
                  </span>
                </div>

                <div>
                  <h4 className={`text-base font-extrabold ${textMain}`}>
                    {activeLeg.from.name} &rarr; {activeLeg.to.name}
                  </h4>
                  <p className={`text-xs mt-0.5 ${textMuted}`}>
                    Estimated traversal: {activeLeg.departTime} to {activeLeg.arriveTime} IST ({activeLeg.distKm} km)
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className={`rounded-2xl p-3.5 ${subTileCls}`}>
                    <div className={`text-[10px] font-semibold ${textMuted}`}>Arrival Visibility</div>
                    <div className={`text-xl font-extrabold font-mono mt-0.5 ${textMain}`}>
                      {activeLeg.predVis} m
                    </div>
                  </div>
                  <div className={`rounded-2xl p-3.5 ${subTileCls}`}>
                    <div className={`text-[10px] font-semibold ${textMuted}`}>Enforced Speed Cap</div>
                    <div className="text-xl font-extrabold font-mono text-[#635BFF] mt-0.5">
                      {activeLeg.safeSpeed} km/h
                    </div>
                  </div>
                  <div className={`rounded-2xl p-3.5 ${subTileCls}`}>
                    <div className={`text-[10px] font-semibold ${textMuted}`}>
                      Stop Dist @ Cap ({vehicle.label.split(" ")[0]})
                    </div>
                    <div className="text-base font-extrabold font-mono text-emerald-500 mt-0.5">
                      {activeLeg.stopSafe} m
                    </div>
                  </div>
                  <div className={`rounded-2xl p-3.5 ${subTileCls}`}>
                    <div className={`text-[10px] font-semibold ${textMuted}`}>Stop Dist @ 80 km/h</div>
                    <div
                      className={`text-base font-extrabold font-mono mt-0.5 ${
                        activeLeg.stop80 > activeLeg.predVis ? "text-rose-500" : "text-emerald-500"
                      }`}
                    >
                      {activeLeg.stop80} m
                    </div>
                  </div>
                </div>

                <div className={`rounded-2xl p-3.5 text-xs leading-relaxed ${subTileCls}`}>
                  {activeLeg.stop80 > activeLeg.predVis ? (
                    <div className="flex items-start gap-2 text-rose-500 font-semibold">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>
                        Cruising at 80 km/h overshoots visibility by{" "}
                        <strong>{Math.round(activeLeg.stop80 - activeLeg.predVis)}m</strong>. Following the{" "}
                        <strong>{activeLeg.safeSpeed} km/h</strong> cap restores a{" "}
                        <strong>+{activeLeg.marginM}m</strong> safety buffer.
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 text-emerald-600 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>
                        Visibility comfortably exceeds wet-asphalt stopping distance with a{" "}
                        <strong>+{activeLeg.marginM}m</strong> margin.
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <button
                onClick={() => onInspectCheckpoint(activeLeg.from.checkpoint_id)}
                className="w-full py-2.5 px-4 rounded-full bg-[#181A2A] hover:bg-[#635BFF] text-white text-xs font-bold flex items-center justify-center gap-2 transition"
              >
                <MapPin className="h-3.5 w-3.5" />
                Open {activeLeg.from.name} in Vision Lab
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className={`${cardCls} rounded-[26px] p-8 text-center text-xs ${textMuted}`}>
          Pick a different Origin and Destination checkpoint to simulate a multi-leg expressway journey.
        </div>
      )}
    </div>
  );
}
