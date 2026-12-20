import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Bot,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

const STARTER_PROMPTS = [
  "Which checkpoint is most dangerous right now?",
  "Stopping distance at 90 km/h on wet road?",
  "Best time to drive Yamuna Expy today?",
  "Summarize my latest fog scan & hazards",
];

export default function AskAIAssistant({
  apiBase,
  dark,
  selectedId,
  activeCheckpoint,
  analysis,
  onSelectCheckpoint,
  onNavigate,
  onRunPreset,
  onTriggerSns,
}) {
  const [open, setOpen] = useState(false);
  const [pillPos, setPillPos] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const onResize = () => {
      setPillPos((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          x: Math.max(12, Math.min(prev.x, window.innerWidth - prev.w - 12)),
          y: Math.max(12, Math.min(prev.y, window.innerHeight - prev.h - 12)),
        };
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handlePillPointerDown = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left,
      origTop: rect.top,
      w: rect.width,
      h: rect.height,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePillPointerMove = (e) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) {
      d.moved = true;
      setIsDragging(true);
    }
    const nextX = Math.max(12, Math.min(d.origLeft + dx, window.innerWidth - d.w - 12));
    const nextY = Math.max(12, Math.min(d.origTop + dy, window.innerHeight - d.h - 12));
    setPillPos({ x: nextX, y: nextY, w: d.w, h: d.h });
  };

  const handlePillPointerUp = (e) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (d.moved) suppressClickRef.current = true;
    dragRef.current = null;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handlePillClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (open) closeAssistant();
    else setOpen(true);
  };

  const getDrawerStyle = () => {
    if (!pillPos || typeof window === "undefined") return undefined;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const panelW = Math.min(400, vw - 24);
    const preferLeft =
      pillPos.x + pillPos.w / 2 > vw / 2
        ? pillPos.x + pillPos.w - panelW
        : pillPos.x;
    const left = Math.max(12, Math.min(preferLeft, vw - panelW - 12));
    const openAbove = pillPos.y + pillPos.h / 2 > vh / 2;
    if (openAbove) {
      const bottom = Math.max(12, vh - pillPos.y + 12);
      const maxHeight = Math.max(260, Math.min(vh * 0.76, vh - bottom - 16));
      return { left: `${left}px`, bottom: `${bottom}px`, top: "auto", right: "auto", maxHeight: `${maxHeight}px` };
    }
    const top = Math.max(12, pillPos.y + pillPos.h + 12);
    const maxHeight = Math.max(260, Math.min(vh * 0.76, vh - top - 16));
    return { left: `${left}px`, top: `${top}px`, bottom: "auto", right: "auto", maxHeight: `${maxHeight}px` };
  };
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState(null);
  const [messages, setMessages] = useState([
    {
      id: "welcome",
      role: "assistant",
      text: "Hi active I'm DrishtiAI, synced to all 8 live corridor sensors and your Vision Lab. Ask me about fog hotspots, stopping distances at any speed, or safe departure timing.",
      engine: "DrishtiAI Live",
      actions: [
        { label: "Open Trip Planner", type: "navigate", value: "trip" },
        { label: "Run Whiteout Scan", type: "run_preset", value: "whiteout" },
      ],
      followups: STARTER_PROMPTS,
    },
  ]);

  const scrollEndRef = useRef(null);
  const inputRef = useRef(null);
  const recognitionRef = useRef(null);

  const stopSpeaking = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  };

  const stopMic = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
    }
    setListening(false);
  };

  useEffect(() => {
    if (open) {
      setTimeout(() => {
        scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
        inputRef.current?.focus();
      }, 60);
    } else {
      stopSpeaking();
      stopMic();
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, thinking]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && open) {
        stopSpeaking();
        stopMic();
        setOpen(false);
      }
    };
    const onUnload = () => {
      stopSpeaking();
      stopMic();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onUnload);
      stopSpeaking();
      stopMic();
    };
  }, [open]);

  const closeAssistant = () => {
    stopSpeaking();
    stopMic();
    setOpen(false);
  };

  const speakText = (msgId, text) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !text) return;
    if (speakingId === msgId) {
      stopSpeaking();
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    u.rate = 0.98;
    u.onend = () => setSpeakingId((cur) => (cur === msgId ? null : cur));
    u.onerror = () => setSpeakingId((cur) => (cur === msgId ? null : cur));
    setSpeakingId(msgId);
    window.speechSynthesis.speak(u);
  };

  const toggleVoiceInput = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    if (listening) {
      stopMic();
      return;
    }
    stopSpeaking();
    const rec = new SR();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript || "";
      if (spoken) {
        setInput(spoken);
        sendMessage(spoken);
      }
    };
    recognitionRef.current = rec;
    rec.start();
  };

  const buildLatestSummary = () => {
    if (!analysis) return null;
    return {
      checkpoint_name: analysis.checkpoint?.name || activeCheckpoint?.name,
      visibility_m: analysis.metrics?.visibility_m,
      severity: analysis.metrics?.severity,
      safe_speed_kmh: analysis.metrics?.safe_speed_kmh,
      haze_density_pct: analysis.metrics?.haze_density_pct,
      contrast_gain_pct: analysis.metrics?.contrast_gain_pct,
      boxes_count: analysis.rekognition?.boxes?.length || 0,
      horizon_count: analysis.rekognition?.horizon_recovered_count || 0,
      labels: (analysis.rekognition?.labels || []).map((l) => l.name),
    };
  };

  const sendMessage = async (overrideText = null) => {
    const text = (overrideText ?? input).trim();
    if (!text || thinking) return;

    stopSpeaking();
    const userMsg = { id: `u-${Date.now()}`, role: "user", text };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setThinking(true);

    try {
      const res = await fetch(`${apiBase}/api/ask-ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          checkpoint_id: selectedId,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          latest_analysis: buildLatestSummary(),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: data.reply,
          engine: data.engine,
          latency_ms: data.latency_ms,
          actions: data.actions || [],
          followups: data.followups || [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: `Could not reach DrishtiAI backend (${err.message}). Make sure uvicorn is running on port 8000.`,
          engine: "Offline",
          actions: [],
          followups: [],
        },
      ]);
    } finally {
      setThinking(false);
    }
  };

  const executeAction = (act) => {
    if (!act) return;
    if (act.type === "select_checkpoint") {
      onSelectCheckpoint?.(act.value);
      onNavigate?.("dashboard");
    } else if (act.type === "navigate") {
      onNavigate?.(act.value);
    } else if (act.type === "run_preset") {
      onNavigate?.("vision");
      onRunPreset?.(act.value);
    } else if (act.type === "trigger_sns") {
      if (act.value) onSelectCheckpoint?.(act.value);
      onTriggerSns?.();
    }
    closeAssistant();
  };

  const resetChat = () => {
    stopSpeaking();
    stopMic();
    setMessages((prev) => prev.slice(0, 1));
    setInput("");
  };

  const hasSpeechRec =
    typeof window !== "undefined" &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");

  return (
    <>
      {/* Floating Ask DrishtiAI Launcher Pill (Bottom Right) */}
      <button
        type="button"
        onClick={handlePillClick}
        onPointerDown={handlePillPointerDown}
        onPointerMove={handlePillPointerMove}
        onPointerUp={handlePillPointerUp}
        onPointerCancel={handlePillPointerUp}
        title="Drag to move ? Click to chat"
        style={pillPos ? { left: `${pillPos.x}px`, top: `${pillPos.y}px`, right: "auto", bottom: "auto" } : undefined}
        aria-label="Ask DrishtiAI Assistant"
        className={`fixed bottom-6 right-6 z-[700] h-12 px-5 rounded-full flex items-center gap-2 text-xs font-extrabold touch-none select-none ${isDragging ? "transition-none cursor-grabbing scale-105" : "transition-all duration-300 cursor-grab"} shadow-[0_16px_38px_-8px_rgba(99,91,255,0.65)] ${
          open
            ? "bg-[#181A2A] text-white hover:bg-[#272A42]"
            : "bg-gradient-to-r from-[#6E66FF] via-[#635BFF] to-[#4F46E5] text-white hover:scale-105 active:scale-95"
        }`}
      >
        {open ? (
          <>
            <X className="h-4 w-4" />
            <span>Close AI</span>
          </>
        ) : (
          <>
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-300 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
            </span>
            <Sparkles className="h-4 w-4" />
            <span>Ask DrishtiAI</span>
          </>
        )}
      </button>

      {/* Floating Glassmorphic Chat Drawer */}
      {open && (
        <div
          style={getDrawerStyle()}
          className={`fixed bottom-20 right-4 sm:right-6 z-[700] w-[calc(100vw-2rem)] sm:w-[400px] max-h-[76vh] rounded-[28px] overflow-hidden flex flex-col border page-enter ${
            dark
              ? "bg-[#161C2E]/98 border-slate-700/80 shadow-[0_28px_70px_-14px_rgba(0,0,0,0.85)]"
              : "bg-white/98 border-indigo-100 shadow-[0_28px_70px_-14px_rgba(72,82,138,0.34)]"
          }`}
        >
          {/* Indigo Gradient Header */}
          <div className="bg-gradient-to-r from-[#6E66FF] via-[#635BFF] to-[#4E46E5] px-5 py-4 text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-2xl bg-white/18 backdrop-blur-sm flex items-center justify-center shrink-0">
                <Bot className="h-5 w-5 text-white" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold tracking-tight flex items-center gap-1.5">
                  DrishtiAI Assistant
                  <span className="h-2 w-2 rounded-full bg-emerald-300" />
                </div>
                <div className="text-[10px] text-indigo-100 truncate">
                  Active: {activeCheckpoint?.name || "Yamuna Expy"} ({activeCheckpoint?.visibility_m ?? "--"}m)
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={resetChat}
                title="Reset conversation"
                className="h-8 w-8 rounded-full hover:bg-white/15 flex items-center justify-center transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={closeAssistant}
                title="Close"
                className="h-8 w-8 rounded-full hover:bg-white/15 flex items-center justify-center transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Messages Body */}
          <div
            className={`flex-1 overflow-y-auto p-4 space-y-3.5 min-h-[260px] max-h-[420px] ${
              dark ? "bg-[#111626]" : "bg-[#F7F8FC]"
            }`}
          >
            {messages.map((m) => {
              const isUser = m.role === "user";
              const isSpeaking = speakingId === m.id;
              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[88%] rounded-[20px] px-3.5 py-2.5 text-xs leading-relaxed ${
                      isUser
                        ? "bg-[#635BFF] text-white rounded-br-md shadow-sm"
                        : dark
                        ? "bg-[#1B2238] text-slate-100 border border-slate-700/70 rounded-bl-md"
                        : "bg-white text-[#181A2A] border border-indigo-100/90 rounded-bl-md shadow-sm"
                    }`}
                  >
                    <p className="whitespace-pre-line">{m.text}</p>

                    {!isUser && (
                      <div className="mt-2 pt-1.5 border-t border-indigo-200/30 dark:border-slate-700/70 flex items-center justify-between gap-2 text-[9.5px]">
                        <span className={dark ? "text-slate-400" : "text-slate-500"}>
                          {m.engine}
                          {m.latency_ms ? ` - ${m.latency_ms}ms` : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => speakText(m.id, m.text)}
                          className={`inline-flex items-center gap-1 font-bold hover:underline ${
                            isSpeaking ? "text-rose-500" : "text-[#635BFF]"
                          }`}
                        >
                          {isSpeaking ? (
                            <>
                              <VolumeX className="h-3 w-3" /> Stop
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3 w-3" /> Listen
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Actionable 1-Click Chips from AI */}
                  {!isUser && m.actions && m.actions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5 max-w-[92%]">
                      {m.actions.map((act, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => executeAction(act)}
                          className="px-2.5 py-1 rounded-full bg-[#635BFF]/12 hover:bg-[#635BFF] text-[#635BFF] hover:text-white text-[10.5px] font-bold flex items-center gap-1 transition"
                        >
                          <span>{act.label}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {thinking && (
              <div className="flex items-start">
                <div
                  className={`rounded-[20px] rounded-bl-md px-4 py-3 text-xs flex items-center gap-1.5 ${
                    dark
                      ? "bg-[#1B2238] text-indigo-300 border border-slate-700/70"
                      : "bg-white text-[#635BFF] border border-indigo-100 shadow-sm"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[#635BFF] animate-bounce" />
                  <span className="h-1.5 w-1.5 rounded-full bg-[#635BFF] animate-bounce [animation-delay:120ms]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-[#635BFF] animate-bounce [animation-delay:240ms]" />
                  <span className="ml-1.5 text-[11px] font-semibold">Analyzing live corridor...</span>
                </div>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>

          {/* Quick Follow-Up Suggestion Chips */}
          {lastAssistant?.followups?.length > 0 && !thinking && (
            <div
              className={`px-3.5 py-2 border-t flex gap-1.5 overflow-x-auto ${
                dark ? "bg-[#161C2E] border-slate-800" : "bg-white border-indigo-100/80"
              }`}
            >
              {lastAssistant.followups.map((q, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => sendMessage(q)}
                  className={`shrink-0 px-3 py-1 rounded-full text-[10.5px] font-semibold border transition ${
                    dark
                      ? "bg-[#121726] border-slate-700 text-slate-300 hover:border-[#635BFF] hover:text-white"
                      : "bg-[#F4F6FC] border-indigo-100 text-slate-700 hover:border-[#635BFF] hover:text-[#635BFF]"
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {/* Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className={`p-3 border-t flex items-center gap-2 ${
              dark ? "bg-[#161C2E] border-slate-800" : "bg-white border-indigo-100"
            }`}
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about fog, safe speed, or routes..."
              className={`flex-1 px-3.5 py-2 rounded-full text-xs focus:outline-none focus:ring-2 focus:ring-[#635BFF]/40 ${
                dark
                  ? "bg-[#111626] border border-slate-700 text-white placeholder:text-slate-500"
                  : "bg-[#F4F6FC] border border-indigo-100 text-[#181A2A] placeholder:text-slate-400"
              }`}
            />

            {hasSpeechRec && (
              <button
                type="button"
                onClick={toggleVoiceInput}
                title={listening ? "Stop voice input" : "Ask by voice"}
                className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 transition ${
                  listening
                    ? "bg-rose-500 text-white animate-pulse"
                    : dark
                    ? "bg-[#111626] text-slate-300 hover:text-white border border-slate-700"
                    : "bg-[#F4F6FC] text-slate-600 hover:text-[#635BFF] border border-indigo-100"
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            )}

            <button
              type="submit"
              disabled={!input.trim() || thinking}
              className="h-9 w-9 rounded-full bg-[#635BFF] hover:bg-[#5148E5] text-white flex items-center justify-center shrink-0 shadow-md shadow-indigo-500/30 disabled:opacity-40 transition"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
