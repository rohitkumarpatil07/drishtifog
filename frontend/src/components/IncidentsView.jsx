import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Clock,
  Database,
  Download,
  Eye,
  FileText,
  Flame,
  HardDrive,
  Layers,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Volume2,
} from "lucide-react";

export default function IncidentsView({
  apiBase,
  dark,
  severityStyle,
  sessionHistory = [],
}) {
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [sevFilter, setSevFilter] = useState("ALL");
  const [query, setQuery] = useState("");
  const [selectedRunId, setSelectedRunId] = useState(null);
  const [imgTab, setImgTab] = useState("dehazed"); // raw | dehazed | heatmap

  const cardCls = dark ? "soft-card-dark" : "soft-card";
  const subTileCls = dark
    ? "bg-[#121726] border border-slate-700/60"
    : "bg-[#F4F6FC] border border-indigo-100/80";
  const textMain = dark ? "text-white" : "text-[#181A2A]";
  const textMuted = dark ? "text-slate-400" : "text-slate-500";

  const fetchIncidents = async () => {
    setLoading(true);
    setErr("");
    try {
      const res = await fetch(`${apiBase}/api/incidents?limit=30`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setIncidents(data.incidents || []);
    } catch (e) {
      setErr(`Could not load DynamoDB incident ledger: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchIncidents();
  }, []);

  // Merge DynamoDB persisted runs with any in-memory session runs (deduped by run_id)
  const merged = useMemo(() => {
    const map = new Map();
    incidents.forEach((it) => map.set(it.run_id, it));
    sessionHistory.forEach((run) => {
      if (!map.has(run.run_id)) {
        map.set(run.run_id, {
          run_id: run.run_id,
          checkpoint_name: run.checkpoint.name,
          highway: run.checkpoint.highway,
          input_source: run.input_source,
          visibility_m: run.metrics.visibility_m,
          safe_speed_kmh: run.metrics.safe_speed_kmh,
          severity: run.metrics.severity,
          haze_density_pct: run.metrics.haze_density_pct,
          contrast_gain_pct: run.metrics.contrast_gain_pct || 0,
          temp_c: run.weather?.temp_c ?? 10,
          humidity_pct: run.weather?.humidity_pct ?? 90,
          dew_spread_c: run.weather?.dew_spread_c ?? 1,
          raw_url: run.images?.raw_url,
          dehazed_url: run.images?.dehazed_url,
          heatmap_url: run.images?.heatmap_url,
          audio_url: run.voice_dispatch?.audio_data_url || run.voice_dispatch?.audio_url,
          polly_voice: run.voice_dispatch?.voice || "Kajal (neural)",
          rekognition_boxes: run.rekognition?.dehazed_instances || 0,
          rekognition_horizon: run.rekognition?.horizon_recovered_count || 0,
          rekognition_labels: (run.rekognition?.labels || []).map((l) => l.name),
          advisory_headline: run.advisory?.headline || "",
          driver_action: run.advisory?.driver_action || "",
          raw_s3_key: run.checkpoint?.raw_s3_key || "",
          dehazed_s3_key: run.checkpoint?.dehazed_s3_key || "",
          s3_bucket: run.aws_trace?.s3_bucket || "",
          aws_region: run.aws_trace?.region || "ap-south-1",
          total_pipeline_ms: run.aws_trace?.total_pipeline_ms || 0,
          created_at_ist: new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date()) + " IST",
        });
      }
    });
    return Array.from(map.values());
  }, [incidents, sessionHistory]);

  const filtered = useMemo(() => {
    return merged.filter((it) => {
      if (sevFilter !== "ALL" && it.severity !== sevFilter) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        const hay = `${it.checkpoint_name} ${it.highway} ${it.run_id} ${it.input_source}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [merged, sevFilter, query]);

  const active =
    filtered.find((x) => x.run_id === selectedRunId) || filtered[0] || null;

  const exportJsonEvidence = (inc) => {
    if (!inc) return;
    const blob = new Blob([JSON.stringify(inc, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `drishtifog_incident_${inc.run_id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printOfficialReport = (inc) => {
    if (!inc) return;
    const win = window.open("", "_blank", "width=920,height=780");
    if (!win) return;
    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>DrishtiFog Official Fog Audit Report - ${inc.run_id}</title>
          <style>
            body { font-family: "Segoe UI", Arial, sans-serif; color: #181a2a; padding: 32px; max-width: 860px; margin: 0 auto; }
            .top { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #635bff; padding-bottom: 14px; margin-bottom: 20px; }
            .badge { background: #635bff; color: #fff; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; }
            .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 18px 0; }
            .box { background: #f4f6fc; border: 1px solid #dfe3f5; border-radius: 12px; padding: 12px; }
            .lbl { font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 700; }
            .val { font-size: 20px; font-weight: 800; margin-top: 4px; }
            .imgs { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 20px 0; }
            .imgs img { width: 100%; border-radius: 10px; border: 1px solid #cbd5e1; }
            .cap { font-size: 11px; color: #475569; text-align: center; margin-top: 4px; font-weight: 600; }
            .adv { background: #eef0ff; border-left: 4px solid #635bff; padding: 14px; border-radius: 8px; margin: 16px 0; }
            .meta { font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 12px; margin-top: 24px; }
          </style>
        </head>
        <body>
          <div class="top">
            <div>
              <h1 style="margin:0;font-size:22px;">DRISHTIFOG HIGHWAY FOG SAFETY REPORT</h1>
              <div style="font-size:12px;color:#64748b;margin-top:4px;">Run ID: ${inc.run_id} &middot; ${inc.created_at_ist || ""}</div>
            </div>
            <span class="badge">${inc.severity}</span>
          </div>
          <h2 style="margin:0 0 6px 0;font-size:16px;">${inc.checkpoint_name} (${inc.highway})</h2>
          <div class="grid">
            <div class="box"><div class="lbl">Visibility</div><div class="val">${inc.visibility_m} m</div></div>
            <div class="box"><div class="lbl">Enforced Speed Cap</div><div class="val">${inc.safe_speed_kmh} km/h</div></div>
            <div class="box"><div class="lbl">Haze Density</div><div class="val">${inc.haze_density_pct}%</div></div>
            <div class="box"><div class="lbl">SAHI Targets</div><div class="val">${inc.rekognition_boxes || 0} boxes</div></div>
          </div>
          <div class="adv">
            <div style="font-weight:800;margin-bottom:6px;">${inc.advisory_headline || "Highway Safety Advisory"}</div>
            <div style="font-size:13px;line-height:1.5;">${inc.driver_action || ""}</div>
          </div>
          <div class="imgs">
            <div>${inc.raw_url ? `<img src="${inc.raw_url}" />` : ""}<div class="cap">Raw Foggy Road Capture (S3)</div></div>
            <div>${inc.dehazed_url ? `<img src="${inc.dehazed_url}" />` : ""}<div class="cap">DrishtiFog Optical Dehazed Output</div></div>
          </div>
          <div class="meta">
            AWS Region: ${inc.aws_region || "ap-south-1"} &middot; S3 Bucket: ${inc.s3_bucket || "drishtifog-media"} &middot;
            Raw Key: ${inc.raw_s3_key || "N/A"} &middot; Polly Voice: ${inc.polly_voice || "Kajal (neural)"}
          </div>
          <script>window.onload = () => setTimeout(() => window.print(), 450);</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const activeImgUrl =
    imgTab === "raw"
      ? active?.raw_url
      : imgTab === "heatmap"
      ? active?.heatmap_url
      : active?.dehazed_url;

  return (
    <div className="space-y-5">
      {/* Header + Filter Controls */}
      <div className={`${cardCls} rounded-[26px] p-5 flex flex-wrap items-center justify-between gap-4`}>
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#635BFF]/12 text-[#635BFF]">
            <Database className="h-3.5 w-3.5" /> DynamoDB + S3 Governance Audit
          </span>
          <h2 className={`text-xl font-extrabold tracking-tight mt-1.5 ${textMain}`}>
            Highway Fog Incident Ledger ({filtered.length})
          </h2>
          <p className={`text-xs mt-0.5 ${textMuted}`}>
            Click any recorded fog event to inspect S3 photographic proof, Rekognition detections, and export an official report.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter checkpoint or run ID..."
              className={`pl-8 pr-3 py-2 rounded-full text-xs focus:outline-none focus:ring-2 focus:ring-[#635BFF]/40 ${
                dark
                  ? "bg-[#121726] border border-slate-700 text-white"
                  : "bg-[#F4F6FC] border border-indigo-100 text-[#181A2A]"
              }`}
            />
          </div>

          <div className="inline-flex p-1 rounded-full gap-1 bg-[#635BFF]/10">
            {["ALL", "CRITICAL", "HIGH", "MODERATE", "CLEAR"].map((s) => (
              <button
                key={s}
                onClick={() => setSevFilter(s)}
                className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition ${
                  sevFilter === s
                    ? "bg-[#635BFF] text-white"
                    : dark
                    ? "text-slate-300 hover:text-white"
                    : "text-slate-600 hover:text-[#181A2A]"
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <button
            onClick={fetchIncidents}
            disabled={loading}
            className="h-9 px-3.5 rounded-full bg-[#635BFF] hover:bg-[#5148E5] text-white text-xs font-bold flex items-center gap-1.5 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {err && (
        <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-400/40 text-rose-500 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {/* Master-Detail Audit Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left 5 Cols: Incident List */}
        <div className={`xl:col-span-5 ${cardCls} rounded-[26px] p-5 space-y-3`}>
          <div className="flex items-center justify-between">
            <h3 className={`text-sm font-bold flex items-center gap-2 ${textMain}`}>
              <FileText className="h-4 w-4 text-[#635BFF]" />
              Persisted Cloud Runs
            </h3>
            <span className={`text-[10px] font-mono ${textMuted}`}>Newest First</span>
          </div>

          {filtered.length ? (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {filtered.map((inc) => {
                const st = severityStyle[inc.severity] || severityStyle.MODERATE;
                const isSel = active?.run_id === inc.run_id;
                return (
                  <button
                    key={inc.run_id}
                    onClick={() => setSelectedRunId(inc.run_id)}
                    className={`w-full p-3.5 rounded-2xl text-left transition space-y-1.5 ${
                      isSel
                        ? dark
                          ? "bg-[#635BFF]/20 border border-[#635BFF]/60"
                          : "bg-[#EFEFFE] border border-[#635BFF]/50"
                        : dark
                        ? "bg-[#121726] hover:bg-slate-800/80 border border-transparent"
                        : "bg-[#F8F9FD] hover:bg-[#F1F3FA] border border-transparent"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-bold truncate ${textMain}`}>
                        {inc.checkpoint_name}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                          dark ? st.pillDark : st.pillLight
                        }`}
                      >
                        {inc.severity}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className={textMuted}>{inc.created_at_ist || inc.run_id}</span>
                      <span className={`font-bold ${textMain}`}>
                        {inc.visibility_m}m &middot; {inc.safe_speed_kmh} km/h
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className={`rounded-2xl p-8 text-center text-xs ${subTileCls} ${textMuted}`}>
              No fog incidents match this filter yet. Run a scan in Dashboard or Video Lab to log an immutable DynamoDB record.
            </div>
          )}
        </div>

        {/* Right 7 Cols: Deep Evidence Inspector + Printable Report Export */}
        <div className={`xl:col-span-7 ${cardCls} rounded-[26px] p-5 space-y-4`}>
          {active ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[10px] font-mono font-bold text-[#635BFF]">
                    RUN ID: {active.run_id}
                  </div>
                  <h3 className={`text-lg font-extrabold mt-0.5 ${textMain}`}>
                    {active.checkpoint_name}
                    <span className={`text-xs font-semibold ml-2 ${textMuted}`}>
                      ({active.highway})
                    </span>
                  </h3>
                  <div className={`text-[11px] flex items-center gap-1.5 mt-0.5 ${textMuted}`}>
                    <Clock className="h-3 w-3" /> {active.created_at_ist} &middot; Source: {active.input_source}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => exportJsonEvidence(active)}
                    className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
                      dark
                        ? "bg-[#121726] text-slate-200 border border-slate-700 hover:bg-slate-800"
                        : "bg-[#F4F6FC] text-[#181A2A] border border-indigo-100 hover:bg-[#EAEBF8]"
                    }`}
                  >
                    <Download className="h-3.5 w-3.5 text-[#635BFF]" />
                    JSON Evidence
                  </button>
                  <button
                    onClick={() => printOfficialReport(active)}
                    className="px-4 py-2 rounded-full bg-[#181A2A] hover:bg-[#635BFF] text-white text-xs font-bold flex items-center gap-1.5 shadow-md transition"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print Safety Report
                  </button>
                </div>
              </div>

              {/* Visual Proof Switcher */}
              <div className="space-y-2.5">
                <div className="inline-flex p-1 rounded-full gap-1 bg-[#635BFF]/10">
                  {[
                    { id: "dehazed", label: "Dehazed Proof", icon: Layers },
                    { id: "raw", label: "Raw Fog S3", icon: Eye },
                    { id: "heatmap", label: "Fog Heatmap", icon: Flame },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const on = imgTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setImgTab(tab.id)}
                        className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
                          on
                            ? "bg-[#635BFF] text-white"
                            : dark
                            ? "text-slate-300"
                            : "text-slate-600"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" /> {tab.label}
                      </button>
                    );
                  })}
                </div>

                <div className="aspect-video rounded-[18px] overflow-hidden bg-[#121624] border border-indigo-200/30 flex items-center justify-center">
                  {activeImgUrl ? (
                    <img
                      src={activeImgUrl}
                      alt={imgTab}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">
                      S3 visual artifact unavailable for this record.
                    </span>
                  )}
                </div>
              </div>

              {/* Telemetry Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className={`rounded-2xl p-3 ${subTileCls}`}>
                  <div className={`text-[10px] font-semibold ${textMuted}`}>Visibility</div>
                  <div className={`text-base font-extrabold font-mono mt-0.5 ${textMain}`}>
                    {active.visibility_m} m
                  </div>
                </div>
                <div className={`rounded-2xl p-3 ${subTileCls}`}>
                  <div className={`text-[10px] font-semibold ${textMuted}`}>Speed Cap</div>
                  <div className="text-base font-extrabold font-mono text-[#635BFF] mt-0.5">
                    {active.safe_speed_kmh} km/h
                  </div>
                </div>
                <div className={`rounded-2xl p-3 ${subTileCls}`}>
                  <div className={`text-[10px] font-semibold ${textMuted}`}>Haze Density</div>
                  <div className="text-base font-extrabold font-mono text-amber-500 mt-0.5">
                    {active.haze_density_pct}%
                  </div>
                </div>
                <div className={`rounded-2xl p-3 ${subTileCls}`}>
                  <div className={`text-[10px] font-semibold ${textMuted}`}>SAHI Targets</div>
                  <div className="text-base font-extrabold font-mono text-emerald-500 mt-0.5">
                    {active.rekognition_boxes || 0}
                    {active.rekognition_horizon > 0 ? ` (+${active.rekognition_horizon})` : ""}
                  </div>
                </div>
              </div>

              {/* Advisory + S3 Provenance */}
              <div className={`rounded-2xl p-4 space-y-2 ${subTileCls}`}>
                <div className="text-xs font-extrabold text-[#635BFF]">
                  {active.advisory_headline || "Recorded Highway Safety Directive"}
                </div>
                <p className={`text-xs leading-relaxed ${textMuted}`}>{active.driver_action}</p>
                {active.audio_url && (
                  <div className="pt-2">
                    <div className={`text-[10px] font-bold mb-1 flex items-center gap-1.5 ${textMain}`}>
                      <Volume2 className="h-3.5 w-3.5 text-[#635BFF]" /> Archived Amazon Polly Dispatch ({active.polly_voice})
                    </div>
                    <audio key={active.run_id} controls className="w-full h-8" src={active.audio_url} />
                  </div>
                )}
                <div className={`pt-2 border-t border-indigo-200/40 dark:border-slate-700 text-[10px] font-mono flex flex-wrap gap-x-4 gap-y-1 ${textMuted}`}>
                  <span className="flex items-center gap-1">
                    <HardDrive className="h-3 w-3 text-[#635BFF]" /> s3://{active.s3_bucket}/{active.raw_s3_key}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className={`h-80 flex items-center justify-center text-xs ${textMuted}`}>
              Select any recorded fog incident on the left to inspect its complete cloud evidence.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
