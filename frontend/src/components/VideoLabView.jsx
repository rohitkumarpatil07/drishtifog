import React, { useEffect, useRef, useState } from "react";
import CheckpointSelect from "./CheckpointSelect.jsx";
import {
  Activity,
  AlertTriangle,
  Camera,
  CloudFog,
  Cpu,
  Film,
  Gauge,
  Pause,
  Play,
  Radio,
  Send,
  ShieldAlert,
  Sparkles,
  Upload,
  Video,
  VideoOff,
  Zap,
} from "lucide-react";

export default function VideoLabView({
  apiBase,
  checkpoints,
  selectedId,
  onSelectCheckpoint,
  dark,
  severityStyle,
  onEscalateFrame,
}) {
  const [sourceMode, setSourceMode] = useState("idle"); // idle | sim | file | webcam
  const [streaming, setStreaming] = useState(false);
  const [alarmThreshold, setAlarmThreshold] = useState(80);
  const [latestFrame, setLatestFrame] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [inspectedIdx, setInspectedIdx] = useState(null);
  const [escalating, setEscalating] = useState(false);
  const [videoErr, setVideoErr] = useState("");
  const [fileName, setFileName] = useState("");

  const videoRef = useRef(null);
  const simCanvasRef = useRef(null);
  const captureCanvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const streamObjRef = useRef(null);
  const inFlightRef = useRef(false);
  const tickRef = useRef(0);

  const cardCls = dark ? "soft-card-dark" : "soft-card";
  const subTileCls = dark
    ? "bg-[#121726] border border-slate-700/60"
    : "bg-[#F4F6FC] border border-indigo-100/80";
  const textMain = dark ? "text-white" : "text-[#181A2A]";
  const textMuted = dark ? "text-slate-400" : "text-slate-500";

  const stopWebcam = () => {
    if (streamObjRef.current) {
      streamObjRef.current.getTracks().forEach((t) => t.stop());
      streamObjRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopWebcam();
  }, []);

  // Render animated synthetic foggy North India expressway dashcam on canvas
  const drawSimHighwayFrame = (canvas, tick) => {
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    const fogWave = 0.42 + 0.42 * Math.sin(tick * 0.19); // smoothly cycles mist -> dense whiteout -> mist

    // Sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.48);
    sky.addColorStop(0, "#7c8899");
    sky.addColorStop(1, "#cfd7e0");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h * 0.5);

    // Asphalt trapezoid
    ctx.fillStyle = "#2b303a";
    ctx.beginPath();
    ctx.moveTo(w * 0.42, h * 0.46);
    ctx.lineTo(w * 0.58, h * 0.46);
    ctx.lineTo(w * 1.05, h);
    ctx.lineTo(-w * 0.05, h);
    ctx.closePath();
    ctx.fill();

    // Shoulders
    ctx.fillStyle = "#3f493e";
    ctx.fillRect(0, h * 0.46, w * 0.42, h * 0.54);
    ctx.fillRect(w * 0.58, h * 0.46, w * 0.42, h * 0.54);
    // Re-draw asphalt cleanly over shoulders
    ctx.fillStyle = "#2b303a";
    ctx.beginPath();
    ctx.moveTo(w * 0.43, h * 0.46);
    ctx.lineTo(w * 0.57, h * 0.46);
    ctx.lineTo(w * 0.96, h);
    ctx.lineTo(w * 0.04, h);
    ctx.closePath();
    ctx.fill();

    // Animated dashed lane markings
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 3;
    const offset = (tick * 14) % 48;
    for (let y = h * 0.48 + offset * 0.4; y < h; y += 44) {
      const t = (y - h * 0.46) / (h * 0.54);
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y);
      ctx.lineTo(w * 0.5, y + 14 * (0.4 + t));
      ctx.stroke();
    }

    // Moving truck & car ahead with glowing red brake taillights
    const carY = h * 0.58 + Math.sin(tick * 0.08) * 14;
    const carX = w * 0.46;
    ctx.fillStyle = "#1e2430";
    ctx.fillRect(carX - 28, carY - 18, 56, 30);
    ctx.fillStyle = "#ff2e4c";
    ctx.fillRect(carX - 24, carY - 4, 10, 6);
    ctx.fillRect(carX + 14, carY - 4, 10, 6);

    const truckY = h * 0.52;
    const truckX = w * 0.56;
    ctx.fillStyle = "#283142";
    ctx.fillRect(truckX - 20, truckY - 26, 40, 34);
    ctx.fillStyle = "#ff3b5c";
    ctx.fillRect(truckX - 16, truckY, 7, 5);
    ctx.fillRect(truckX + 9, truckY, 7, 5);

    // Thick rolling winter fog veil
    const veil = ctx.createLinearGradient(0, 0, 0, h);
    veil.addColorStop(0, `rgba(226, 232, 240, ${Math.min(0.92, fogWave + 0.14)})`);
    veil.addColorStop(0.55, `rgba(218, 226, 235, ${Math.min(0.88, fogWave)})`);
    veil.addColorStop(1, `rgba(205, 214, 224, ${Math.max(0.22, fogWave - 0.28)})`);
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, w, h);
  };

  const captureAndProcessFrame = async () => {
    if (inFlightRef.current) return;
    const cap = captureCanvasRef.current;
    if (!cap) return;

    const ctx = cap.getContext("2d");
    if (sourceMode === "sim") {
      const sim = simCanvasRef.current;
      if (!sim) return;
      tickRef.current += 1;
      drawSimHighwayFrame(sim, tickRef.current);
      ctx.drawImage(sim, 0, 0, cap.width, cap.height);
    } else if (sourceMode === "file" || sourceMode === "webcam") {
      const vid = videoRef.current;
      if (!vid || vid.readyState < 2 || vid.paused || vid.ended) return;
      ctx.drawImage(vid, 0, 0, cap.width, cap.height);
    } else {
      return;
    }

    inFlightRef.current = true;
    try {
      const rawDataUrl = cap.toDataURL("image/jpeg", 0.85);
      const blob = await new Promise((resolve) => cap.toBlob(resolve, "image/jpeg", 0.86));
      if (!blob) return;

      const form = new FormData();
      form.append("file", blob, "frame.jpg");

      const res = await fetch(`${apiBase}/api/analyze-frame`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      const entry = {
        id: Date.now(),
        ts: new Date().toLocaleTimeString([], { minute: "2-digit", second: "2-digit" }),
        rawDataUrl,
        rawBlob: blob,
        ...data,
      };
      setLatestFrame(entry);
      setTimeline((prev) => [...prev.slice(-29), entry]);
      setVideoErr("");
    } catch (err) {
      setVideoErr(`Stream error: ${err.message}`);
    } finally {
      inFlightRef.current = false;
    }
  };

  useEffect(() => {
    if (!streaming || sourceMode === "idle") return;
    const timer = setInterval(captureAndProcessFrame, 450);
    return () => clearInterval(timer);
  }, [streaming, sourceMode]);

  const startSimulatedDashcam = () => {
    stopWebcam();
    setVideoErr("");
    setTimeline([]);
    setInspectedIdx(null);
    setSourceMode("sim");
    setFileName("Yamuna Expy Fog Sim Stream");
    setStreaming(true);
  };

  const handleUploadVideo = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    stopWebcam();
    setVideoErr("");
    setTimeline([]);
    setInspectedIdx(null);
    setFileName(f.name);
    setSourceMode("file");
    const url = URL.createObjectURL(f);
    setTimeout(() => {
      if (videoRef.current) {
        videoRef.current.srcObject = null;
        videoRef.current.src = url;
        videoRef.current.loop = true;
        videoRef.current.play().catch(() => {});
      }
      setStreaming(true);
    }, 60);
  };

  const startWebcam = async () => {
    try {
      stopWebcam();
      setVideoErr("");
      setTimeline([]);
      setInspectedIdx(null);
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamObjRef.current = stream;
      setSourceMode("webcam");
      setFileName("Live Camera Feed");
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.src = "";
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        setStreaming(true);
      }, 60);
    } catch (err) {
      setVideoErr(`Webcam unavailable: ${err.message}`);
    }
  };

  const stopStream = () => {
    setStreaming(false);
    if (videoRef.current && sourceMode === "file") {
      videoRef.current.pause();
    }
    if (sourceMode === "webcam") {
      stopWebcam();
      setSourceMode("idle");
    }
  };

  const inspectedFrame =
    inspectedIdx !== null && timeline[inspectedIdx] ? timeline[inspectedIdx] : latestFrame;

  const worstFrame = timeline.reduce(
    (min, cur) => (!min || cur.visibility_m < min.visibility_m ? cur : min),
    null
  );

  const handleEscalate = async () => {
    const target = inspectedFrame || worstFrame;
    if (!target?.rawBlob) return;
    setEscalating(true);
    setStreaming(false);
    try {
      await onEscalateFrame(target.rawBlob, `video_frame_${target.id}.jpg`);
    } finally {
      setEscalating(false);
    }
  };

  const alarmTriggered = inspectedFrame && inspectedFrame.visibility_m < alarmThreshold;

  // Sparkline geometry
  const spW = 540;
  const spH = 120;
  const maxVis = Math.max(250, ...timeline.map((t) => t.visibility_m));
  const sparkPts = timeline.map((t, idx) => {
    const x = 18 + (idx / Math.max(1, timeline.length - 1)) * (spW - 36);
    const y = spH - 22 - (Math.min(t.visibility_m, maxVis) / maxVis) * (spH - 36);
    return { x, y, idx, ...t };
  });
  const sparkPath = sparkPts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const threshY = spH - 22 - (Math.min(alarmThreshold, maxVis) / maxVis) * (spH - 36);

  return (
    <div className="space-y-5">
      {/* Hidden capture buffers */}
      <canvas ref={captureCanvasRef} width={560} height={315} className="hidden" />
      <canvas ref={simCanvasRef} width={560} height={315} className="hidden" />

      {/* Header & Source Controls */}
      <div className={`${cardCls} rounded-[26px] p-5 flex flex-wrap items-center justify-between gap-4`}>
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#635BFF]/12 text-[#635BFF]">
            <Film className="h-3.5 w-3.5" /> Real-Time Stream Dehazing
          </span>
          <h2 className={`text-xl font-extrabold tracking-tight mt-1.5 ${textMain}`}>
            Continuous Dashcam &amp; CCTV Video Lab
          </h2>
          <p className={`text-xs mt-0.5 ${textMuted}`}>
            Dehaze live video frames via OpenCV DCP, click any frame on the rolling sparkline, and escalate peak fog to full AWS Cloud.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            onChange={handleUploadVideo}
            className="hidden"
          />
          <button
            onClick={startSimulatedDashcam}
            className="px-4 py-2 rounded-full bg-[#635BFF] hover:bg-[#5148E5] text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-indigo-500/30 transition"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Demo Foggy Dashcam
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
              dark
                ? "bg-[#121726] text-slate-200 border border-slate-700 hover:bg-slate-800"
                : "bg-[#F4F6FC] text-[#181A2A] border border-indigo-100 hover:bg-[#EAEBF8]"
            }`}
          >
            <Upload className="h-3.5 w-3.5 text-[#635BFF]" />
            Upload MP4/WebM
          </button>
          <button
            onClick={sourceMode === "webcam" && streaming ? stopStream : startWebcam}
            className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
              sourceMode === "webcam" && streaming
                ? "bg-rose-500 text-white"
                : dark
                ? "bg-[#121726] text-slate-200 border border-slate-700 hover:bg-slate-800"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            {sourceMode === "webcam" && streaming ? (
              <>
                <VideoOff className="h-3.5 w-3.5" /> Stop Cam
              </>
            ) : (
              <>
                <Video className="h-3.5 w-3.5 text-[#635BFF]" /> Live Webcam
              </>
            )}
          </button>
        </div>
      </div>

      {videoErr && (
        <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-400/40 text-rose-500 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{videoErr}</span>
        </div>
      )}

      {/* Dual Video Viewport: Raw Input vs Live Dehazed Output */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Raw Feed */}
        <div className={`${cardCls} rounded-[26px] p-4 space-y-3`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-bold flex items-center gap-2 ${textMain}`}>
              <Camera className="h-4 w-4 text-[#635BFF]" />
              Input Stream {fileName ? `(${fileName})` : ""}
            </span>
            {sourceMode !== "idle" && (
              <button
                onClick={() => {
                  if (streaming) {
                    setStreaming(false);
                    if (videoRef.current && sourceMode === "file") videoRef.current.pause();
                  } else {
                    setInspectedIdx(null);
                    if (videoRef.current && sourceMode === "file") videoRef.current.play().catch(() => {});
                    setStreaming(true);
                  }
                }}
                className="px-3 py-1 rounded-full bg-[#635BFF]/12 text-[#635BFF] text-[11px] font-bold flex items-center gap-1"
              >
                {streaming ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {streaming ? "Pause" : "Resume"}
              </button>
            )}
          </div>

          <div className="relative aspect-video rounded-[18px] overflow-hidden bg-[#121624] flex items-center justify-center">
            <video
              ref={videoRef}
              muted
              playsInline
              className={`w-full h-full object-cover ${
                (sourceMode === "file" || sourceMode === "webcam") && inspectedIdx === null
                  ? "block"
                  : "hidden"
              }`}
            />
            {inspectedFrame?.rawDataUrl && (sourceMode === "sim" || inspectedIdx !== null) ? (
              <img
                src={inspectedFrame.rawDataUrl}
                alt="Raw Stream Frame"
                className="w-full h-full object-cover"
              />
            ) : sourceMode === "idle" ? (
              <div className="text-center p-6 space-y-2">
                <CloudFog className="h-8 w-8 text-indigo-400 mx-auto" />
                <p className="text-xs font-semibold text-white">No active video stream</p>
                <p className="text-[11px] text-slate-400">
                  Click <strong>Demo Foggy Dashcam</strong>, upload an MP4, or start your webcam.
                </p>
              </div>
            ) : null}

            <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#181A2A]/85 text-[10px] font-bold text-white">
              {inspectedIdx !== null ? `FROZEN FRAME @ ${inspectedFrame?.ts}` : "RAW STREAM"}
            </span>
          </div>
        </div>

        {/* Live OpenCV Dehazed Output */}
        <div className={`${cardCls} rounded-[26px] p-4 space-y-3`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-bold flex items-center gap-2 ${textMain}`}>
              <Zap className="h-4 w-4 text-emerald-500" />
              Real-Time OpenCV DCP Dehazed
            </span>
            {inspectedFrame && (
              <span className="text-[11px] font-mono font-bold text-emerald-500">
                {inspectedFrame.cv_latency_ms}ms/frame &middot; +{Math.round(inspectedFrame.contrast_gain_pct)}% contrast
              </span>
            )}
          </div>

          <div className="relative aspect-video rounded-[18px] overflow-hidden bg-[#121624] flex items-center justify-center">
            {inspectedFrame?.dehazed_data_url ? (
              <img
                src={inspectedFrame.dehazed_data_url}
                alt="Dehazed Video Output"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="text-center p-6 text-xs text-slate-400">
                Dehazed frames stream here live as OpenCV clears atmospheric haze.
              </div>
            )}

            {inspectedFrame && (
              <>
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#635BFF] text-[10px] font-bold text-white">
                  DEHAZED &middot; {inspectedFrame.visibility_m}m
                </span>
                <span
                  className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                    alarmTriggered
                      ? "bg-rose-500 text-white animate-pulse"
                      : "bg-[#181A2A]/85 text-emerald-300"
                  }`}
                >
                  {alarmTriggered
                    ? `FOG ALARM (<${alarmThreshold}m)`
                    : `CAP ${inspectedFrame.safe_speed_kmh} KM/H`}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Clickable Rolling Visibility Sparkline + Cloud Escalation Control */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className={`xl:col-span-8 ${cardCls} rounded-[26px] p-5 space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className={`text-sm font-bold flex items-center gap-2 ${textMain}`}>
                <Activity className="h-4 w-4 text-[#635BFF]" />
                Rolling Visibility Timeline (Click Any Point to Freeze &amp; Inspect)
              </h3>
              <p className={`text-[11px] ${textMuted}`}>
                {timeline.length} captured frames &middot;{" "}
                {inspectedIdx !== null ? "Inspecting frozen frame (click Resume to follow live)" : "Following live stream"}
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className={`text-[11px] font-semibold ${textMuted}`}>
                Alarm &lt; {alarmThreshold}m
              </span>
              <input
                type="range"
                min={40}
                max={200}
                step={10}
                value={alarmThreshold}
                onChange={(e) => setAlarmThreshold(Number(e.target.value))}
                className="w-24 indigo-range"
              />
            </div>
          </div>

          {sparkPts.length > 1 ? (
            <svg viewBox={`0 0 ${spW} ${spH}`} className="w-full h-32 overflow-visible select-none">
              <line
                x1={18}
                y1={threshY}
                x2={spW - 18}
                y2={threshY}
                stroke="#F43F5E"
                strokeDasharray="4 3"
                strokeWidth="1.2"
              />
              <text x={spW - 18} y={threshY - 4} textAnchor="end" fontSize="8.5" fill="#F43F5E" fontWeight="700">
                Alarm {alarmThreshold}m
              </text>

              <path d={sparkPath} fill="none" stroke="#635BFF" strokeWidth="2.3" strokeLinejoin="round" />

              {sparkPts.map((p) => {
                const isSel = inspectedFrame?.id === p.id;
                const col = p.visibility_m < alarmThreshold ? "#F43F5E" : "#635BFF";
                return (
                  <g
                    key={p.id}
                    className="cursor-pointer"
                    onClick={() => {
                      setStreaming(false);
                      setInspectedIdx(p.idx);
                    }}
                  >
                    <rect x={p.x - 9} y={8} width={18} height={spH - 16} fill="transparent" />
                    {isSel && <circle cx={p.x} cy={p.y} r="7.5" fill={col} opacity="0.22" />}
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isSel ? "4.5" : "3"}
                      fill={col}
                      stroke={dark ? "#1A2033" : "#FFFFFF"}
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}
            </svg>
          ) : (
            <div className={`h-28 rounded-2xl flex items-center justify-center text-xs ${subTileCls} ${textMuted}`}>
              Start any video feed to populate the real-time clickable visibility timeline.
            </div>
          )}
        </div>

        {/* Escalate Frame to Full AWS Cloud Panel */}
        <div className={`xl:col-span-4 ${cardCls} rounded-[26px] p-5 flex flex-col justify-between gap-4`}>
          <div className="space-y-2.5">
            <h3 className={`text-sm font-bold flex items-center gap-2 ${textMain}`}>
              <Radio className="h-4 w-4 text-[#635BFF]" />
              Escalate to Full AWS Cloud
            </h3>
            <p className={`text-xs leading-relaxed ${textMuted}`}>
              Push the currently inspected (or worst fog) video frame to{" "}
              <strong className={textMain}>S3 + SAHI Rekognition + Polly + DynamoDB</strong>.
            </p>

            <CheckpointSelect
              label="Target Highway Checkpoint"
              checkpoints={checkpoints}
              value={selectedId}
              onChange={onSelectCheckpoint}
              dark={dark}
              variant="field"
            />

            {inspectedFrame && (
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className={`rounded-xl p-2 ${subTileCls}`}>
                  <div className={`text-[9px] font-semibold ${textMuted}`}>VIS</div>
                  <div className={`text-xs font-extrabold font-mono ${textMain}`}>
                    {inspectedFrame.visibility_m}m
                  </div>
                </div>
                <div className={`rounded-xl p-2 ${subTileCls}`}>
                  <div className={`text-[9px] font-semibold ${textMuted}`}>HAZE</div>
                  <div className="text-xs font-extrabold font-mono text-amber-500">
                    {inspectedFrame.haze_density_pct}%
                  </div>
                </div>
                <div className={`rounded-xl p-2 ${subTileCls}`}>
                  <div className={`text-[9px] font-semibold ${textMuted}`}>CAP</div>
                  <div className="text-xs font-extrabold font-mono text-[#635BFF]">
                    {inspectedFrame.safe_speed_kmh} km/h
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={handleEscalate}
            disabled={escalating || !inspectedFrame}
            className="w-full py-3 px-4 rounded-full bg-[#181A2A] hover:bg-[#635BFF] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md transition disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {escalating ? "Running Full AWS Pipeline..." : "Escalate Frame to AWS Cloud"}
          </button>
        </div>
      </div>
    </div>
  );
}
