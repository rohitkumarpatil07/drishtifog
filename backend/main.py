import time
from typing import Optional
import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import aws_services as aws
from vision_engine import analyze_fog_image, analyze_fast_frame

app = FastAPI(title="DrishtiFog AWS Command API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class AlertRequest(BaseModel):
    checkpoint_id: str
    visibility_m: float
    safe_speed_kmh: int
    severity: str
    note: Optional[str] = ""


def _generate_preset_road_png(preset: str) -> bytes:
    """Built-in realistic synthetic highway scenes for one-click instant demo testing."""
    h, w = 540, 960
    img = np.zeros((h, w, 3), dtype=np.uint8)

    # Sky gradient
    for y in range(250):
        t = y / 250.0
        sky_col = (int(195 + 25 * t), int(185 + 30 * t), int(170 + 35 * t))
        img[y, :] = sky_col

    # Distant winter tree line / fields
    img[240:300, :] = (55, 78, 62)
    img[300:, :] = (52, 68, 56)

    # Expressway asphalt trapezoid
    road_pts = np.array([[90, h], [w - 90, h], [535, 250], [425, 250]], np.int32)
    cv2.fillPoly(img, [road_pts], (68, 70, 74))

    # Shoulder yellow/white stripes + dashed center line
    cv2.line(img, (125, h), (435, 255), (210, 210, 210), 4)
    cv2.line(img, (w - 125, h), (525, 255), (210, 210, 210), 4)
    for k in range(8):
        y1 = 270 + k * 34
        y2 = y1 + 18
        cv2.line(img, (w // 2, y1), (w // 2, min(h, y2)), (225, 225, 210), max(2, k // 2 + 2))

    # Ahead vehicle silhouette with glowing red brake lights
    cv2.rectangle(img, (430, 315), (520, 375), (48, 50, 56), -1)
    cv2.rectangle(img, (445, 295), (505, 318), (62, 66, 72), -1)
    cv2.circle(img, (442, 348), 7, (35, 35, 235), -1)
    cv2.circle(img, (508, 348), 7, (35, 35, 235), -1)

    # Distant truck on left lane
    cv2.rectangle(img, (345, 278), (405, 335), (85, 75, 65), -1)
    cv2.circle(img, (356, 326), 5, (30, 30, 220), -1)
    cv2.circle(img, (394, 326), 5, (30, 30, 220), -1)

    # Overhead highway gantry sign
    cv2.line(img, (210, 145), (750, 145), (120, 125, 130), 6)
    cv2.rectangle(img, (365, 118), (595, 165), (45, 125, 55), -1)
    cv2.putText(img, "YAMUNA EXPY", (385, 148), cv2.FONT_HERSHEY_SIMPLEX, 0.72, (240, 245, 240), 2)

    # Depth-graded atmospheric fog veil based on preset
    if preset == "whiteout":
        fog_top, fog_bot, atmo = 0.90, 0.54, 226.0
    elif preset == "moderate":
        fog_top, fog_bot, atmo = 0.66, 0.24, 218.0
    else:  # clear
        fog_top, fog_bot, atmo = 0.18, 0.04, 212.0

    y_grad = np.linspace(fog_top, fog_bot, h, dtype=np.float32)[:, None, None]
    foggy = np.clip(img.astype(np.float32) * (1.0 - y_grad) + atmo * y_grad, 0, 255).astype(np.uint8)
    if preset == "whiteout":
        foggy = cv2.GaussianBlur(foggy, (5, 5), 0)

    _, buf = cv2.imencode(".png", foggy)
    return buf.tobytes()


@app.get("/api/health")
def health():
    return {
        "status": "ONLINE",
        "service": "DrishtiFog Command API",
        "aws_region": aws.AWS_REGION,
        "s3_bucket": aws.S3_BUCKET,
        "dynamodb_table": aws.DDB_TABLE_NAME,
        "sns_topic": aws.SNS_TOPIC_ARN.split(":")[-1] if aws.SNS_TOPIC_ARN else "",
    }


@app.get("/api/corridor")
def get_corridor():
    checkpoints = aws.seed_corridor_if_needed(force=False)
    vis_list = [float(c.get("visibility_m", 200)) for c in checkpoints]
    critical_count = sum(1 for c in checkpoints if c.get("severity") == "CRITICAL")
    high_count = sum(1 for c in checkpoints if c.get("severity") == "HIGH")
    worst = min(checkpoints, key=lambda c: float(c.get("visibility_m", 9999)))

    return {
        "corridor_name": "NCR - Yamuna - Agra - Lucknow Winter Fog Corridor",
        "dynamodb_table": aws.DDB_TABLE_NAME,
        "aws_region": aws.AWS_REGION,
        "summary": {
            "avg_visibility_m": round(sum(vis_list) / max(1, len(vis_list)), 1),
            "min_visibility_m": round(min(vis_list), 1),
            "critical_zones": critical_count,
            "high_risk_zones": high_count,
            "worst_checkpoint": worst["name"],
            "recommended_corridor_cap_kmh": int(worst.get("safe_speed_kmh", 40)),
        },
        "checkpoints": checkpoints,
    }


@app.post("/api/reset-corridor")
def reset_corridor():
    checkpoints = aws.seed_corridor_if_needed(force=True)
    return {"status": "RESET_OK", "count": len(checkpoints)}


@app.post("/api/analyze")
async def analyze_road(
    checkpoint_id: str = Form("cp-02"),
    preset: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
):
    t_total = time.perf_counter()

    if file is not None:
        img_bytes = await file.read()
        input_source = file.filename or "uploaded_frame.jpg"
    elif preset in {"whiteout", "moderate", "clear"}:
        img_bytes = _generate_preset_road_png(preset)
        input_source = f"preset_{preset}.png"
    else:
        raise HTTPException(status_code=400, detail="Provide either an image file or preset (whiteout|moderate|clear).")

    cp = aws.CHECKPOINT_MAP.get(checkpoint_id, aws.CORRIDOR_CHECKPOINTS[1])

    # 1. Live Open-Meteo Weather Telemetry
    weather = await aws.fetch_live_weather(cp["lat"], cp["lon"])

    # 2. Core OpenCV Dark Channel Prior + Guided Filter + Stopping-Distance Physics
    try:
        cv_result = analyze_fog_image(
            img_bytes,
            weather_vis_m=weather["weather_visibility_m"],
            humidity_pct=weather["humidity_pct"],
            dew_spread_c=weather["dew_spread_c"],
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    metrics = cv_result["metrics"]
    imgs = cv_result["images"]

    # 3. Store Raw, Dehazed & Fog Heatmap images in Amazon S3 (Presigned URLs)
    run_id = aws.make_run_id()
    raw_key = f"runs/{checkpoint_id}/{run_id}/raw.png"
    dehazed_key = f"runs/{checkpoint_id}/{run_id}/dehazed.png"
    heatmap_key = f"runs/{checkpoint_id}/{run_id}/heatmap.png"

    from concurrent.futures import ThreadPoolExecutor
    t_s3 = time.perf_counter()
    with ThreadPoolExecutor(max_workers=5) as pool:
        f_raw = pool.submit(aws.upload_bytes_to_s3, raw_key, imgs["raw_png"], "image/png")
        f_deh = pool.submit(aws.upload_bytes_to_s3, dehazed_key, imgs["dehazed_png"], "image/png")
        f_hmp = pool.submit(aws.upload_bytes_to_s3, heatmap_key, imgs["heatmap_png"], "image/png")
        f_rek_raw = pool.submit(aws.detect_hazards_rekognition, imgs["raw_png"])
        f_rek_deh = pool.submit(aws.detect_hazards_sahi_rekognition, imgs["dehazed_png"])
        raw_url, dehazed_url, heatmap_url = f_raw.result(), f_deh.result(), f_hmp.result()
        rekog = aws.compute_rekognition_delta(f_rek_raw.result(), f_rek_deh.result())
    s3_latency_ms = round((time.perf_counter() - t_s3) * 1000.0, 1)

    # 5. Generate Multimodal AI Dispatch Advisory (Amazon Bedrock + auto-fallback)
    advisory = aws.generate_ai_advisory(cp, metrics, weather, rekog["labels"], imgs["dehazed_png"])

    # 6. Synthesize Spoken Driver Dispatch via Amazon Polly -> MP3 stored on S3
    polly = aws.synthesize_voice_polly(advisory["voice_script"], f"{checkpoint_id}/{run_id}")

    # 7. Persist live checkpoint state into Amazon DynamoDB
    t_ddb = time.perf_counter()
    updated_cp = aws.update_checkpoint_ddb(
        checkpoint_id=cp["checkpoint_id"],
        metrics=metrics,
        weather=weather,
        s3_keys={"raw": raw_key, "dehazed": dehazed_key, "heatmap": heatmap_key},
        advisory_headline=advisory["headline"],
    )
    ddb_latency_ms = round((time.perf_counter() - t_ddb) * 1000.0, 1)

    total_ms = round((time.perf_counter() - t_total) * 1000.0, 1)

    return {
        "run_id": run_id,
        "input_source": input_source,
        "checkpoint": updated_cp,
        "metrics": metrics,
        "weather": weather,
        "images": {
            "raw_url": raw_url,
            "dehazed_url": dehazed_url,
            "heatmap_url": heatmap_url,
        },
        "rekognition": rekog,
        "advisory": advisory,
        "voice_dispatch": polly,
        "aws_trace": {
            "region": aws.AWS_REGION,
            "s3_bucket": aws.S3_BUCKET,
            "s3_keys": [raw_key, dehazed_key, heatmap_key],
            "s3_latency_ms": s3_latency_ms,
            "dynamodb_table": aws.DDB_TABLE_NAME,
            "dynamodb_key": cp["checkpoint_id"],
            "dynamodb_latency_ms": ddb_latency_ms,
            "polly_status": polly["status"],
            "polly_voice": polly["voice"],
            "rekognition_status": rekog["status"],
            "bedrock_status": advisory["status"],
            "bedrock_engine": advisory["engine"],
            "total_pipeline_ms": total_ms,
        },
    }


@app.post("/api/alert")
def trigger_alert(req: AlertRequest):
    try:
        return aws.publish_sns_fog_alert(
            checkpoint_id=req.checkpoint_id,
            visibility_m=req.visibility_m,
            safe_speed_kmh=req.safe_speed_kmh,
            severity=req.severity,
            note=req.note or "",
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"SNS publish failed: {exc}")


class SubscribeRequest(BaseModel):
    email: str


@app.post("/api/subscribe")
def subscribe_email_alerts(req: SubscribeRequest):
    try:
        return aws.subscribe_sns_email(req.email)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"SNS subscribe failed: {exc}")

from fastapi.responses import HTMLResponse as _DrishtiHTMLResponse


@app.get("/api/unsubscribe", response_class=_DrishtiHTMLResponse)
def unsubscribe_email_alerts(email: str = ""):
    removed = aws.unsubscribe_html_email(email)
    label = removed or "your email"
    return f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>Unsubscribed | DrishtiFog</title></head>
    <body style="margin:0;background:#F3F4FC;font-family:-apple-system,Segoe UI,Roboto,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px;">
      <div style="background:#fff;border:1px solid #E8EBF6;border-radius:24px;padding:32px;max-width:420px;text-align:center;box-shadow:0 16px 38px -14px rgba(79,70,229,0.16);">
        <div style="font-size:20px;font-weight:800;color:#181A2A;">Unsubscribed from DrishtiFog Alerts</div>
        <p style="font-size:13px;color:#64748B;line-height:1.6;margin:12px 0 22px;">We removed <strong>{label}</strong> from DrishtiFog HTML dispatch alerts.</p>
        <a href="/" style="display:inline-block;background:#635BFF;color:#fff;text-decoration:none;font-size:13px;font-weight:700;padding:11px 22px;border-radius:999px;">Return to Dashboard</a>
      </div>
    </body></html>"""



@app.post("/api/analyze-frame")
async def analyze_video_frame(file: UploadFile = File(...)):
    """Fast CPU dehazing endpoint for Video Lab (MP4, Webcam, or live dashcam streams)."""
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty frame payload.")
    try:
        return analyze_fast_frame(raw_bytes)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Frame processing failed: {exc}")


@app.get("/api/incidents")
def get_incidents(limit: int = 30):
    """Fetch persisted highway fog incident audit logs from DynamoDB with fresh S3 URLs."""
    items = aws.list_incidents_ddb(limit=limit)
    return {
        "aws_region": aws.AWS_REGION,
        "dynamodb_table": aws.DDB_TABLE_NAME,
        "s3_bucket": aws.S3_BUCKET,
        "count": len(items),
        "incidents": items,
    }


class AskAIRequest(BaseModel):
    message: str
    checkpoint_id: str = "cp-02"
    history: list[dict] = []
    latest_analysis: dict | None = None


@app.post("/api/ask-ai")
def ask_ai_assistant(payload: AskAIRequest):
    """Interactive DrishtiAI Co-Pilot grounded in live DynamoDB telemetry & physics."""
    if not payload.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty.")
    return aws.ask_drishti_ai(
        message=payload.message,
        checkpoint_id=payload.checkpoint_id,
        history=payload.history,
        latest_analysis=payload.latest_analysis,
    )


# --- Single-Server Production Static Frontend Mount (serves frontend/dist) ---
from pathlib import Path as _SpaPath
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

_FRONTEND_DIST = _SpaPath(__file__).resolve().parent.parent / "frontend" / "dist"
if _FRONTEND_DIST.is_dir():
    _assets_dir = _FRONTEND_DIST / "assets"
    if _assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets_dir)), name="assets")

    @app.get("/", include_in_schema=False)
    def serve_spa_root():
        return FileResponse(str(_FRONTEND_DIST / "index.html"))

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa_fallback(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = _FRONTEND_DIST / full_path
        if candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(_FRONTEND_DIST / "index.html"))
@app.middleware("http")
async def _drishtifog_icon_cache_headers(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/icons/"):
        response.headers["Cache-Control"] = "public, max-age=604800"
    return response
