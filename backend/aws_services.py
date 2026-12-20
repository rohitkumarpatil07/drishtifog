import base64
import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, List

from concurrent.futures import ThreadPoolExecutor
import boto3
import cv2
import numpy as np
import httpx
from botocore.config import Config
from dotenv import load_dotenv

load_dotenv()

AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
IST = timezone(timedelta(hours=5, minutes=30))
S3_BUCKET = os.getenv("S3_BUCKET_NAME", "")
DDB_TABLE_NAME = os.getenv("DYNAMODB_TABLE", "DrishtiFogCheckpoints")
SNS_TOPIC_ARN = os.getenv("SNS_TOPIC_ARN", "")
BEDROCK_MODEL_ID = os.getenv("BEDROCK_MODEL_ID", "global.amazon.nova-2-lite-v1:0")

s3_client = boto3.client(
    "s3",
    region_name=AWS_REGION,
    endpoint_url=f"https://s3.{AWS_REGION}.amazonaws.com",
    config=Config(signature_version="s3v4"),
)
ddb_table = boto3.resource("dynamodb", region_name=AWS_REGION).Table(DDB_TABLE_NAME)
sns_client = boto3.client("sns", region_name=AWS_REGION)
polly_client = boto3.client("polly", region_name=AWS_REGION)
rekog_client = boto3.client("rekognition", region_name=AWS_REGION)

CORRIDOR_CHECKPOINTS: List[Dict[str, Any]] = [
    {"checkpoint_id": "cp-01", "name": "Jewar Toll Plaza", "highway": "Yamuna Expy KM 38", "lat": 28.1289, "lon": 77.5567, "visibility_m": 210.0, "safe_speed_kmh": 70, "severity": "MODERATE", "haze_density_pct": 41.2},
    {"checkpoint_id": "cp-02", "name": "Mathura Interchange", "highway": "Yamuna Expy KM 104", "lat": 27.4924, "lon": 77.6737, "visibility_m": 85.0, "safe_speed_kmh": 40, "severity": "HIGH", "haze_density_pct": 68.5},
    {"checkpoint_id": "cp-03", "name": "Agra Ring Entry", "highway": "Yamuna Expy KM 165", "lat": 27.1767, "lon": 78.0081, "visibility_m": 48.0, "safe_speed_kmh": 25, "severity": "CRITICAL", "haze_density_pct": 81.4},
    {"checkpoint_id": "cp-04", "name": "Firozabad Cut", "highway": "Agra-Lucknow KM 52", "lat": 27.1591, "lon": 78.3957, "visibility_m": 125.0, "safe_speed_kmh": 50, "severity": "HIGH", "haze_density_pct": 57.0},
    {"checkpoint_id": "cp-05", "name": "Etawah-Saifai Stretch", "highway": "Agra-Lucknow KM 118", "lat": 26.9600, "lon": 78.9600, "visibility_m": 390.0, "safe_speed_kmh": 90, "severity": "CLEAR", "haze_density_pct": 22.8},
    {"checkpoint_id": "cp-06", "name": "Kannauj River Crossing", "highway": "Agra-Lucknow KM 195", "lat": 27.0514, "lon": 79.9137, "visibility_m": 55.0, "safe_speed_kmh": 30, "severity": "CRITICAL", "haze_density_pct": 78.9},
    {"checkpoint_id": "cp-07", "name": "Unnao Fog Belt", "highway": "Agra-Lucknow KM 254", "lat": 26.5393, "lon": 80.4878, "visibility_m": 165.0, "safe_speed_kmh": 60, "severity": "MODERATE", "haze_density_pct": 48.6},
    {"checkpoint_id": "cp-08", "name": "Lucknow Outer Ring", "highway": "Agra-Lucknow KM 302", "lat": 26.8467, "lon": 80.9462, "visibility_m": 440.0, "safe_speed_kmh": 95, "severity": "CLEAR", "haze_density_pct": 19.3},
]

CHECKPOINT_MAP = {c["checkpoint_id"]: c for c in CORRIDOR_CHECKPOINTS}

FALLBACK_HOURLY = [
    {"time": "00:00", "visibility_m": 110, "humidity_pct": 95},
    {"time": "02:00", "visibility_m": 75, "humidity_pct": 97},
    {"time": "04:00", "visibility_m": 55, "humidity_pct": 98},
    {"time": "06:00", "visibility_m": 48, "humidity_pct": 98},
    {"time": "08:00", "visibility_m": 120, "humidity_pct": 93},
    {"time": "10:00", "visibility_m": 420, "humidity_pct": 80},
    {"time": "12:00", "visibility_m": 780, "humidity_pct": 66},
    {"time": "14:00", "visibility_m": 860, "humidity_pct": 61},
    {"time": "16:00", "visibility_m": 690, "humidity_pct": 68},
    {"time": "18:00", "visibility_m": 340, "humidity_pct": 82},
    {"time": "20:00", "visibility_m": 170, "humidity_pct": 90},
    {"time": "22:00", "visibility_m": 125, "humidity_pct": 94},
]


def _to_ddb(val: Any) -> Any:
    if isinstance(val, float):
        return Decimal(str(round(val, 4)))
    if isinstance(val, dict):
        return {k: _to_ddb(v) for k, v in val.items() if v is not None}
    if isinstance(val, list):
        return [_to_ddb(v) for v in val]
    return val


def _from_ddb(val: Any) -> Any:
    if isinstance(val, Decimal):
        return int(val) if val % 1 == 0 else float(val)
    if isinstance(val, dict):
        return {k: _from_ddb(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_from_ddb(v) for v in val]
    return val


async def fetch_live_weather(lat: float, lon: float) -> Dict[str, Any]:
    url = (
        "https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat}&longitude={lon}"
        "&current=temperature_2m,relative_humidity_2m,dew_point_2m,visibility,wind_speed_10m"
        "&hourly=visibility,relative_humidity_2m"
        "&forecast_days=1&timezone=Asia%2FKolkata"
    )
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get(url)
            r.raise_for_status()
            data = r.json()

        cur = data.get("current", {})
        temp_c = float(cur.get("temperature_2m", 11.0))
        dew_c = float(cur.get("dew_point_2m", 9.5))
        rh = float(cur.get("relative_humidity_2m", 88.0))
        vis_m = float(cur.get("visibility", 400.0))
        wind_kmh = float(cur.get("wind_speed_10m", 6.0))
        dew_spread = round(max(0.0, temp_c - dew_c), 2)

        hourly = data.get("hourly", {})
        times = hourly.get("time", [])
        h_vis = hourly.get("visibility", [])
        h_rh = hourly.get("relative_humidity_2m", [])

        forecast_pts = []
        best_vis = -1.0
        best_time = None
        for idx in range(0, min(len(times), len(h_vis)), 2):
            ts = times[idx]
            hh = ts.split("T")[1][:5] if "T" in ts else ts[-5:]
            v = float(h_vis[idx]) if h_vis[idx] is not None else 400.0
            hum = float(h_rh[idx]) if idx < len(h_rh) and h_rh[idx] is not None else 80.0
            forecast_pts.append({"time": hh, "visibility_m": round(min(v, 1500.0), 0), "humidity_pct": round(hum, 0)})
            if v > best_vis:
                best_vis = v
                best_time = hh

        safe_window = (
            f"Peak clarity near {best_time} IST ({int(min(best_vis, 9999))}m forecast)"
            if best_time
            else "09:30 - 15:00 IST"
        )
        return {
            "source": "Open-Meteo Live API",
            "temp_c": round(temp_c, 1),
            "dew_point_c": round(dew_c, 1),
            "dew_spread_c": dew_spread,
            "humidity_pct": round(rh, 1),
            "weather_visibility_m": round(vis_m, 1),
            "wind_kmh": round(wind_kmh, 1),
            "safe_departure_window": safe_window,
            "hourly_forecast": forecast_pts or FALLBACK_HOURLY,
        }
    except Exception as exc:
        return {
            "source": "North India Winter Baseline",
            "temp_c": 9.4,
            "dew_point_c": 8.6,
            "dew_spread_c": 0.8,
            "humidity_pct": 94.0,
            "weather_visibility_m": 180.0,
            "wind_kmh": 4.2,
            "safe_departure_window": "10:00 - 15:30 IST (post-inversion lifting)",
            "hourly_forecast": FALLBACK_HOURLY,
            "note": str(exc)[:100],
        }


def upload_bytes_to_s3(key: str, data: bytes, content_type: str) -> str:
    s3_client.put_object(Bucket=S3_BUCKET, Key=key, Body=data, ContentType=content_type)
    return s3_client.generate_presigned_url(
        "get_object",
        Params={"Bucket": S3_BUCKET, "Key": key},
        ExpiresIn=3600,
    )


def _box_iou(a: Dict[str, Any], b: Dict[str, Any]) -> float:
    ax1, ay1 = a["left"], a["top"]
    ax2, ay2 = ax1 + a["width"], ay1 + a["height"]
    bx1, by1 = b["left"], b["top"]
    bx2, by2 = bx1 + b["width"], by1 + b["height"]
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return 0.0
    area_a = max(1e-6, a["width"] * a["height"])
    area_b = max(1e-6, b["width"] * b["height"])
    return inter / (area_a + area_b - inter)


def _nms_boxes(boxes: List[Dict[str, Any]], iou_thresh: float = 0.45, max_boxes: int = 35) -> List[Dict[str, Any]]:
    """Prefer specific vehicle classes (Car/Truck/Bus/Motorcycle/Person) over generic Vehicle."""
    generic = {"Vehicle", "Automobile", "Transportation"}
    ranked = sorted(
        boxes,
        key=lambda b: (0 if b["label"] not in generic else 1, -b["confidence"]),
    )
    kept: List[Dict[str, Any]] = []
    for cand in ranked:
        if cand["width"] * cand["height"] > 0.65:
            continue
        if any(_box_iou(cand, k) > iou_thresh for k in kept):
            continue
        kept.append(cand)
        if len(kept) >= max_boxes:
            break
    return kept


def detect_hazards_rekognition(
    image_bytes: bytes,
    min_conf: float = 45.0,
    max_labels: int = 35,
    zone: str = "foreground",
) -> Dict[str, Any]:
    road_keywords = {
        "Car", "Vehicle", "Transportation", "Truck", "Bus", "Motorcycle", "Bicycle",
        "Person", "Pedestrian", "Road", "Highway", "Freeway", "Traffic Light",
        "Headlight", "Fog", "Mist", "Smog", "Weather", "Bridge", "Sign", "Automobile",
        "Van", "Suv", "Street", "Lane", "Auto Rickshaw", "Scooter",
    }
    hazard_box_classes = {
        "Car", "Vehicle", "Truck", "Bus", "Motorcycle", "Bicycle", "Person",
        "Pedestrian", "Traffic Light", "Van", "Suv", "Automobile", "Sign", "Scooter",
    }
    try:
        t0 = time.perf_counter()
        resp = rekog_client.detect_labels(
            Image={"Bytes": image_bytes},
            MaxLabels=max_labels,
            MinConfidence=min_conf,
        )
        labels = []
        boxes = []
        conf_map = {}

        for lbl in resp.get("Labels", []):
            name = lbl["Name"]
            conf = round(float(lbl["Confidence"]), 1)
            conf_map[name] = conf
            if name in road_keywords or len(labels) < 10:
                labels.append({"name": name, "confidence": conf})

            if name in hazard_box_classes:
                for inst in lbl.get("Instances", []):
                    bb = inst.get("BoundingBox")
                    ic = round(float(inst.get("Confidence", conf)), 1)
                    if bb and ic >= min_conf:
                        boxes.append(
                            {
                                "label": name,
                                "confidence": ic,
                                "left": round(float(bb["Left"]), 4),
                                "top": round(float(bb["Top"]), 4),
                                "width": round(float(bb["Width"]), 4),
                                "height": round(float(bb["Height"]), 4),
                                "zone": zone,
                            }
                        )

        return {
            "status": "LIVE",
            "service": "Amazon Rekognition",
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
            "labels": labels[:10],
            "conf_map": conf_map,
            "boxes": _nms_boxes(boxes, iou_thresh=0.45, max_boxes=30),
            "instance_count": len(boxes),
        }
    except Exception as exc:
        return {
            "status": "PENDING_AWS_VERIFICATION",
            "service": "Amazon Rekognition",
            "latency_ms": 0.0,
            "labels": [],
            "conf_map": {},
            "boxes": [],
            "instance_count": 0,
            "note": str(exc)[:140],
        }


def detect_hazards_sahi_rekognition(dehazed_png: bytes) -> Dict[str, Any]:
    """
    SAHI Multi-Scale Horizon Tiling for Amazon Rekognition:
    1. Full-frame pass catches foreground & large midground vehicles.
    2. Two overlapping upscaled upper-horizon tiles recover small distant vehicles in the back.
    3. Coordinates remap cleanly into full-frame normalized [0,1] space + IoU NMS deduplication.
    """
    t0 = time.perf_counter()
    arr = np.frombuffer(dehazed_png, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        return detect_hazards_rekognition(dehazed_png)

    h, w = img.shape[:2]
    # Overlapping mid-to-far horizon crops (covers top/middle traffic lanes with 20% center overlap)
    tile_specs = [
        (0.00, 0.03, 0.58, 0.64),  # Far-Left + Center Horizon
        (0.42, 0.03, 1.00, 0.64),  # Far-Right + Center Horizon
    ]

    tile_payloads = []
    for (x1f, y1f, x2f, y2f) in tile_specs:
        x1, y1 = int(w * x1f), int(h * y1f)
        x2, y2 = int(w * x2f), int(h * y2f)
        crop = img[y1:y2, x1:x2]
        if crop.size == 0:
            continue
        # Upscale 1.6x so distant small vehicles become large enough for Rekognition
        ch, cw = crop.shape[:2]
        scale = min(1.6, 1100.0 / max(cw, 1))
        up = cv2.resize(crop, (int(cw * scale), int(ch * scale)), interpolation=cv2.INTER_CUBIC)
        _, enc = cv2.imencode(".jpg", up, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
        tile_payloads.append(((x1f, y1f, x2f - x1f, y2f - y1f), enc.tobytes()))

    with ThreadPoolExecutor(max_workers=3) as pool:
        f_full = pool.submit(detect_hazards_rekognition, dehazed_png, 44.0, 40, "foreground")
        f_tiles = [
            (rect, pool.submit(detect_hazards_rekognition, payload, 40.0, 35, "horizon"))
            for rect, payload in tile_payloads
        ]
        full_res = f_full.result()
        tile_results = [(rect, fut.result()) for rect, fut in f_tiles]

    merged_boxes = list(full_res.get("boxes", []))
    merged_conf = dict(full_res.get("conf_map", {}))
    label_dict = {l["name"]: l["confidence"] for l in full_res.get("labels", [])}

    for (ox, oy, tw, th), tres in tile_results:
        for k, v in tres.get("conf_map", {}).items():
            merged_conf[k] = max(merged_conf.get(k, 0.0), v)
        for l in tres.get("labels", []):
            label_dict[l["name"]] = max(label_dict.get(l["name"], 0.0), l["confidence"])
        for b in tres.get("boxes", []):
            # Remap tile-relative bbox into full-image normalized coordinates
            merged_boxes.append(
                {
                    "label": b["label"],
                    "confidence": b["confidence"],
                    "left": round(ox + b["left"] * tw, 4),
                    "top": round(oy + b["top"] * th, 4),
                    "width": round(b["width"] * tw, 4),
                    "height": round(b["height"] * th, 4),
                    "zone": "horizon",
                }
            )

    deduped = _nms_boxes(merged_boxes, iou_thresh=0.45, max_boxes=35)
    horizon_count = sum(1 for b in deduped if b.get("zone") == "horizon")
    merged_labels = [
        {"name": n, "confidence": c}
        for n, c in sorted(label_dict.items(), key=lambda x: -x[1])[:10]
    ]

    return {
        "status": full_res.get("status", "LIVE"),
        "service": "Amazon Rekognition (SAHI Horizon)",
        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
        "labels": merged_labels,
        "conf_map": merged_conf,
        "boxes": deduped,
        "instance_count": len(deduped),
        "horizon_recovered_count": horizon_count,
    }


def compute_rekognition_delta(raw_res: Dict[str, Any], deh_res: Dict[str, Any]) -> Dict[str, Any]:
    raw_map = raw_res.get("conf_map", {})
    deh_map = deh_res.get("conf_map", {})

    recovered = []
    for name, d_conf in deh_map.items():
        r_conf = raw_map.get(name, 0.0)
        gain = round(d_conf - r_conf, 1)
        if r_conf == 0.0 or gain >= 2.0:
            recovered.append(
                {
                    "name": name,
                    "raw_conf": r_conf,
                    "dehazed_conf": d_conf,
                    "gain": gain,
                    "is_new": r_conf == 0.0,
                }
            )
    recovered.sort(key=lambda x: (not x["is_new"], -x["gain"], -x["dehazed_conf"]))

    return {
        "status": deh_res.get("status", "LIVE"),
        "service": "Amazon Rekognition (Dual-Pass SAHI)",
        "latency_ms": deh_res.get("latency_ms", 0.0),
        "labels": deh_res.get("labels", []),
        "raw_labels": raw_res.get("labels", []),
        "boxes": deh_res.get("boxes", []),
        "raw_instances": raw_res.get("instance_count", 0),
        "dehazed_instances": deh_res.get("instance_count", 0),
        "horizon_recovered_count": deh_res.get("horizon_recovered_count", 0),
        "raw_label_count": len(raw_map),
        "dehazed_label_count": len(deh_map),
        "recovered_labels": recovered[:6],
    }


def synthesize_voice_polly(text: str, run_id: str) -> Dict[str, Any]:
    voice_attempts = [
        ("Kajal", "neural", "en-IN"),
        ("Aditi", "standard", "en-IN"),
        ("Joanna", "standard", "en-US"),
    ]
    t0 = time.perf_counter()
    last_err = ""
    for voice_id, engine, lang in voice_attempts:
        try:
            resp = polly_client.synthesize_speech(
                Text=text[:500],
                OutputFormat="mp3",
                VoiceId=voice_id,
                Engine=engine,
                LanguageCode=lang,
            )
            audio_bytes = resp["AudioStream"].read()
            s3_key = f"audio/{run_id}/dispatch_{voice_id.lower()}.mp3"
            url = upload_bytes_to_s3(s3_key, audio_bytes, "audio/mpeg")
            return {
                "status": "LIVE",
                "service": "Amazon Polly",
                "voice": f"{voice_id} ({engine})",
                "s3_key": s3_key,
                "audio_url": url,
                "audio_data_url": "data:audio/mpeg;base64," + base64.b64encode(audio_bytes).decode("ascii"),
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
            }
        except Exception as exc:
            last_err = str(exc)
            if "AccessDeniedException" in last_err:
                break
    return {
        "status": "UNAVAILABLE",
        "service": "Amazon Polly",
        "voice": "None",
        "s3_key": None,
        "audio_url": None,
        "audio_data_url": None,
        "note": last_err[:140],
    }


def build_vms_lines(checkpoint: Dict[str, Any], metrics: Dict[str, Any]) -> List[str]:
    sev = metrics["severity"]
    vis = int(round(metrics["visibility_m"]))
    spd = metrics["safe_speed_kmh"]
    if sev == "CRITICAL":
        return [
            f"ALERT: DENSE WHITEOUT - {checkpoint['name'].upper()}",
            f"VISIBILITY {vis}M | USE LOW-BEAM FOG LAMPS",
            f"ENFORCED MAX SPEED: {spd} KM/H | NO OVERTAKING",
        ]
    if sev == "HIGH":
        return [
            f"CAUTION: HEAVY FOG - {checkpoint['name'].upper()}",
            f"VISIBILITY {vis}M | KEEP 4-SEC BRAKING GAP",
            f"ADVISORY MAX SPEED: {spd} KM/H",
        ]
    if sev == "MODERATE":
        return [
            f"WINTER MIST - {checkpoint['name'].upper()}",
            f"VISIBILITY {vis}M | WATCH OVERPASS PATCHES",
            f"RECOMMENDED SPEED CAP: {spd} KM/H",
        ]
    return [
        f"CORRIDOR CLEAR - {checkpoint['name'].upper()}",
        f"VISIBILITY {vis}M | NORMAL WINTER FLOW",
        f"EXPRESSWAY LIMIT: {spd} KM/H",
    ]


def generate_ai_advisory(
    checkpoint: Dict[str, Any],
    metrics: Dict[str, Any],
    weather: Dict[str, Any],
    rekog_labels: List[Dict[str, Any]],
    dehazed_png: bytes,
) -> Dict[str, Any]:
    label_str = ", ".join(f"{l['name']} ({l['confidence']}%)" for l in rekog_labels) or "None detected"
    vms_lines = build_vms_lines(checkpoint, metrics)

    prompt = (
        f"You are DrishtiFog Highway Control AI for North India winter fog management.\n"
        f"Checkpoint: {checkpoint['name']} ({checkpoint['highway']})\n"
        f"Measured Fused Visibility: {metrics['visibility_m']} meters (Severity: {metrics['severity']})\n"
        f"Haze Density: {metrics['haze_density_pct']}% | Physics Safe Speed Cap: {metrics['safe_speed_kmh']} km/h\n"
        f"Wet-Asphalt Stopping Distance at 80 km/h: {metrics['stopping_dist_at_80kmh_m']} meters\n"
        f"Live Weather: Temp {weather['temp_c']}C, Humidity {weather['humidity_pct']}%, Dew Spread {weather['dew_spread_c']}C, Window: {weather['safe_departure_window']}\n"
        f"Objects detected after dehazing: {label_str}\n\n"
        "Respond strictly in valid JSON with keys:\n"
        '{"headline": "<max 12 words urgent verdict>", "driver_action": "<2 concise sentences with speed & lane guidance>", '
        '"departure_recommendation": "<1 sentence on whether to depart now or wait>", '
        '"voice_script": "<1 crisp 25-word radio alert suitable for spoken dispatch>"}'
    )

    candidates = [(AWS_REGION, BEDROCK_MODEL_ID)]
    t0 = time.perf_counter()
    last_err = ""
    for region, model_id in candidates:
        try:
            br = boto3.client("bedrock-runtime", region_name=region)
            resp = br.converse(
                modelId=model_id,
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {"image": {"format": "png", "source": {"bytes": dehazed_png}}},
                            {"text": prompt},
                        ],
                    }
                ],
                inferenceConfig={"maxTokens": 260, "temperature": 0.2},
            )
            raw_text = resp["output"]["message"]["content"][0]["text"].strip()
            if "{" in raw_text and "}" in raw_text:
                raw_text = raw_text[raw_text.find("{") : raw_text.rfind("}") + 1]
            parsed = json.loads(raw_text)
            return {
                "status": "LIVE",
                "engine": f"Amazon Bedrock ({model_id})",
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
                "headline": parsed.get("headline", "Fog Hazard Advisory"),
                "driver_action": parsed.get("driver_action", ""),
                "departure_recommendation": parsed.get("departure_recommendation", weather["safe_departure_window"]),
                "voice_script": parsed.get("voice_script", ""),
                "vms_lines": vms_lines,
            }
        except Exception as exc:
            last_err = str(exc)

    sev = metrics["severity"]
    vis = metrics["visibility_m"]
    spd = metrics["safe_speed_kmh"]
    ssd = metrics["stopping_dist_at_80kmh_m"]

    if sev == "CRITICAL":
        headline = f"CRITICAL WHITEOUT: Cap Speed at {spd} km/h Near {checkpoint['name']}"
        action = (
            f"Effective visibility has collapsed to {vis}m - well below the {ssd}m stopping distance required at 80 km/h on wet winter asphalt. "
            f"Drop immediately to {spd} km/h, switch to low-beam fog lamps, avoid overtaking, and follow left lane reflectors."
        )
        depart = f"HOLD DEPARTURE if possible. {weather['safe_departure_window']}."
    elif sev == "HIGH":
        headline = f"DENSE FOG WARNING: Slow to {spd} km/h on {checkpoint['highway']}"
        action = (
            f"Heavy haze ({metrics['haze_density_pct']}% density) restricts clear sightlines to {vis}m across {checkpoint['name']}. "
            f"Maintain a 4-second gap from vehicles ahead, stay under {spd} km/h, and keep hazard lights off while moving."
        )
        depart = f"Expect 35-50% travel delay. Better window: {weather['safe_departure_window']}."
    elif sev == "MODERATE":
        headline = f"MODERATE WINTER HAZE: Recommended Cap {spd} km/h"
        action = (
            f"Patchy mist reduces sight distance to {vis}m with {weather['humidity_pct']}% relative humidity. "
            f"Stay within {spd} km/h and watch for sudden visibility drops near overpasses and river crossings."
        )
        depart = f"Safe to travel with caution. {weather['safe_departure_window']}."
    else:
        headline = f"CLEAR CORRIDOR: Normal Winter Cruise Up to {spd} km/h"
        action = (
            f"Road visibility is strong at {vis}m with low atmospheric attenuation ({metrics['haze_density_pct']}% haze). "
            f"Standard wet-road margins apply; monitor upcoming checkpoints ahead."
        )
        depart = f"Good departure window now. {weather['safe_departure_window']}."

    voice_script = (
        f"DrishtiFog alert for {checkpoint['name']}. Visibility is {int(vis)} meters, "
        f"severity {sev}. Reduce speed to {spd} kilometers per hour and use low-beam fog lights."
    )

    return {
        "status": "FALLBACK_PHYSICS_ENGINE",
        "engine": "Physics+Weather Dispatch (Bedrock auto-enables post-verification)",
        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
        "headline": headline,
        "driver_action": action,
        "departure_recommendation": depart,
        "voice_script": voice_script,
        "vms_lines": vms_lines,
        "bedrock_note": last_err[:140],
    }


def seed_corridor_if_needed(force: bool = False) -> List[Dict[str, Any]]:
    now = int(time.time())
    if not force:
        resp = ddb_table.scan()
        existing = [
            _from_ddb(it)
            for it in resp.get("Items", [])
            if str(it.get("checkpoint_id", "")).startswith("cp-")
        ]
        if len(existing) >= len(CORRIDOR_CHECKPOINTS):
            existing.sort(key=lambda x: x["checkpoint_id"])
            return existing

    seeded = []
    for cp in CORRIDOR_CHECKPOINTS:
        item = {
            **cp,
            "updated_at": now,
            "expires_at": now + 86400 * 7,
            "source": "Corridor Sensor Baseline",
        }
        ddb_table.put_item(Item=_to_ddb(item))
        seeded.append(item)
    seeded.sort(key=lambda x: x["checkpoint_id"])
    return seeded


def update_checkpoint_ddb(
    checkpoint_id: str,
    metrics: Dict[str, Any],
    weather: Dict[str, Any],
    s3_keys: Dict[str, str],
    advisory_headline: str,
) -> Dict[str, Any]:
    base = CHECKPOINT_MAP.get(checkpoint_id, CORRIDOR_CHECKPOINTS[1])
    now = int(time.time())
    item = {
        "checkpoint_id": base["checkpoint_id"],
        "name": base["name"],
        "highway": base["highway"],
        "lat": base["lat"],
        "lon": base["lon"],
        "visibility_m": metrics["visibility_m"],
        "safe_speed_kmh": metrics["safe_speed_kmh"],
        "severity": metrics["severity"],
        "haze_density_pct": metrics["haze_density_pct"],
        "temp_c": weather["temp_c"],
        "humidity_pct": weather["humidity_pct"],
        "dew_spread_c": weather["dew_spread_c"],
        "raw_s3_key": s3_keys.get("raw", ""),
        "dehazed_s3_key": s3_keys.get("dehazed", ""),
        "heatmap_s3_key": s3_keys.get("heatmap", ""),
        "advisory_headline": advisory_headline,
        "updated_at": now,
        "expires_at": now + 86400 * 7,
        "source": "Live DrishtiFog CV Analysis",
    }
    ddb_table.put_item(Item=_to_ddb(item))
    return item


import html as _html
import json as _json
import os as _os
import smtplib as _smtplib
from email.mime.image import MIMEImage as _MIMEImage
from email.mime.multipart import MIMEMultipart as _MIMEMultipart
from email.mime.text import MIMEText as _MIMEText
from email.utils import formataddr as _formataddr, formatdate as _formatdate, make_msgid as _make_msgid
from pathlib import Path as _Path
from typing import Optional as _Optional

APP_PUBLIC_URL = _os.getenv(
    "APP_PUBLIC_URL",
    "https://dr-d30821e59d7c41c6a645d907232cdea2.ecs.ap-south-1.on.aws",
).rstrip("/")
_SUBSCRIBERS_S3_KEY = "config/drishtifog_html_subscribers.json"
_HTML_SUBSCRIBERS: set[str] = set()
_HTML_UNSUBSCRIBED: set[str] = set()


def _get_s3_bucket() -> str:
    for key in ("S3_BUCKET", "AWS_S3_BUCKET", "BUCKET_NAME", "DRISHTIFOG_S3_BUCKET"):
        val = globals().get(key) or _os.getenv(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return ""


def _load_persisted_subscribers() -> set[str]:
    s3 = globals().get("s3_client")
    bucket = _get_s3_bucket()
    if not s3 or not bucket:
        return set()
    try:
        obj = s3.get_object(Bucket=bucket, Key=_SUBSCRIBERS_S3_KEY)
        data = _json.loads(obj["Body"].read().decode("utf-8"))
        return {e.strip().lower() for e in data.get("emails", []) if isinstance(e, str) and "@" in e}
    except Exception:
        return set()


def _save_persisted_subscribers(emails: set[str]) -> None:
    s3 = globals().get("s3_client")
    bucket = _get_s3_bucket()
    if not s3 or not bucket:
        return
    try:
        payload = _json.dumps({"emails": sorted(emails)}).encode("utf-8")
        s3.put_object(Bucket=bucket, Key=_SUBSCRIBERS_S3_KEY, Body=payload, ContentType="application/json")
    except Exception:
        pass


def _find_icons_dir() -> _Optional[_Path]:
    here = _Path(__file__).resolve().parent
    for candidate in (
        here.parent / "frontend" / "dist" / "icons",
        here.parent / "frontend" / "public" / "icons",
        _Path("frontend/dist/icons"),
        _Path("frontend/public/icons"),
        _Path("/app/frontend/dist/icons"),
        _Path("/app/frontend/public/icons"),
    ):
        if candidate.is_dir():
            return candidate
    return None


def unsubscribe_html_email(email: str) -> str:
    clean = (email or "").strip().lower()
    if clean:
        _HTML_SUBSCRIBERS.discard(clean)
        _HTML_UNSUBSCRIBED.add(clean)
        persisted = _load_persisted_subscribers()
        if clean in persisted:
            persisted.discard(clean)
            _save_persisted_subscribers(persisted)
    return clean


def _collect_alert_recipients() -> list[str]:
    recipients: set[str] = set(_HTML_SUBSCRIBERS) | _load_persisted_subscribers()
    for raw in (_os.getenv("SMTP_DEFAULT_TO", ""),):
        for addr in raw.split(","):
            clean = addr.strip().lower()
            if "@" in clean:
                recipients.add(clean)
    smtp_user = (_os.getenv("SMTP_USER") or "").strip().lower()
    if not recipients and "@" in smtp_user:
        recipients.add(smtp_user)
    return sorted(e for e in recipients if e not in _HTML_UNSUBSCRIBED)


def _severity_theme(severity: str) -> Dict[str, str]:
    sev = (severity or "HIGH").upper()
    if "CRIT" in sev or "WHITE" in sev or "EXTREME" in sev:
        return {
            "icon_file": "whiteout-alert.png",
            "pill_bg": "#FFF1F2",
            "pill_border": "#FECDD3",
            "pill_text": "#E11D48",
            "dot": "#E11D48",
            "vis_color": "#FB7185",
            "sev_color": "#FB7185",
            "pill_label": "Critical Whiteout",
            "headline": "Dense Fog Corridor Advisory",
        }
    if "HIGH" in sev or "DENSE" in sev:
        return {
            "icon_file": "whiteout-alert.png",
            "pill_bg": "#FFF1F2",
            "pill_border": "#FECDD3",
            "pill_text": "#E11D48",
            "dot": "#F97316",
            "vis_color": "#FB7185",
            "sev_color": "#FBBF24",
            "pill_label": "High Fog",
            "headline": "Dense Fog Corridor Advisory",
        }
    if "MOD" in sev or "HAZE" in sev or "MIST" in sev:
        return {
            "icon_file": "moderate-haze.png",
            "pill_bg": "#FFFBEB",
            "pill_border": "#FDE68A",
            "pill_text": "#D97706",
            "dot": "#F59E0B",
            "vis_color": "#FBBF24",
            "sev_color": "#FCD34D",
            "pill_label": "Moderate Haze",
            "headline": "Winter Haze Corridor Advisory",
        }
    return {
        "icon_file": "clear-winter.png",
        "pill_bg": "#ECFDF5",
        "pill_border": "#A7F3D0",
        "pill_text": "#059669",
        "dot": "#10B981",
        "vis_color": "#34D399",
        "sev_color": "#34D399",
        "pill_label": "Clear Winter",
        "headline": "Expressway Visibility Update",
    }


def _resolve_inline_icons(icon_specs: Dict[str, str]) -> tuple[Dict[str, str], list[tuple[str, str, bytes]]]:
    icons_dir = _find_icons_dir()
    srcs: Dict[str, str] = {}
    attachments: list[tuple[str, str, bytes]] = []
    for cid, fname in icon_specs.items():
        loaded = False
        if icons_dir is not None:
            fpath = icons_dir / fname
            if fpath.is_file():
                attachments.append((cid, fname, fpath.read_bytes()))
                srcs[cid] = f"cid:{cid}"
                loaded = True
        if not loaded:
            srcs[cid] = f"{APP_PUBLIC_URL}/icons/{fname}"
    return srcs, attachments


def _build_drishtifog_alert_email(
    cp: Dict[str, Any],
    visibility_m: float,
    safe_speed_kmh: int,
    severity: str,
    note: str,
    ts_ist: str,
    smtp_user: str,
) -> tuple[str, list[tuple[str, str, bytes]]]:
    theme = _severity_theme(severity)
    srcs, attachments = _resolve_inline_icons({
        "drishtifog_logo": "drishtifog-logo.png",
        "hero_icon": theme["icon_file"],
        "sns_icon": "sns-broadcast.png",
        "vision_icon": "vision-lab.png",
        "trip_icon": "trip-planner.png",
    })

    cp_label = _html.escape(f"{cp['name']} ({cp['highway']})")
    coords = _html.escape(f"{cp['lat']}, {cp['lon']}")
    sev_upper = _html.escape((severity or "HIGH").upper())
    vis_str = _html.escape(f"{round(float(visibility_m), 1)}m")
    speed_str = _html.escape(f"{int(safe_speed_kmh)} km/h")
    note_safe = _html.escape(
        note.strip()
        if note and note.strip()
        else f"Cap speed to {int(safe_speed_kmh)} km/h, keep low-beam fog lamps active, and maintain safe following distance."
    )
    ts_safe = _html.escape(ts_ist)
    unsub_mailto = f"mailto:{smtp_user}?subject=Unsubscribe%20DrishtiFog"

    html_doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DrishtiFog Live Corridor Dispatch</title>
</head>
<body style="margin:0;padding:0;background-color:#F3F4FC;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#181A2A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F3F4FC;padding:28px 12px 40px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;">
          <tr>
            <td style="padding:0 6px 14px 6px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="left" valign="middle">
                    <img src="{srcs['drishtifog_logo']}" alt="DrishtiFog" width="28" height="28" style="display:inline-block;width:28px;height:28px;border-radius:8px;vertical-align:middle;margin-right:8px;" />
                    <span style="font-size:18px;font-weight:800;letter-spacing:-0.4px;color:#181A2A;vertical-align:middle;">DrishtiFog</span>
                    <span style="display:inline-block;margin-left:8px;padding:3px 9px;border-radius:999px;background-color:#EEF0FF;border:1px solid #D9DDFF;color:#4F46E5;font-size:10px;font-weight:700;vertical-align:middle;letter-spacing:0.4px;">LIVE</span>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:{theme['pill_bg']};border:1px solid {theme['pill_border']};color:{theme['pill_text']};font-size:11px;font-weight:700;">
                      {theme['pill_label']} &middot; {vis_str}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="background-color:#FFFFFF;border-radius:26px;padding:26px 26px 28px 26px;border:1px solid #E8EBF6;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center" style="padding-bottom:14px;">
                    <img src="{srcs['hero_icon']}" alt="{theme['pill_label']}" width="64" height="64" style="display:block;width:64px;height:64px;object-fit:contain;" />
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom:14px;">
                    <span style="display:inline-block;padding:7px 14px;border-radius:999px;background-color:#F6F7FD;border:1px solid #E4E7F5;color:#181A2A;font-size:12px;font-weight:700;">
                      <span style="color:{theme['dot']};font-size:13px;">&#9679;</span>&nbsp;&nbsp;{cp_label}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding:0 10px 20px 10px;">
                    <div style="font-size:21px;font-weight:800;letter-spacing:-0.4px;color:#181A2A;line-height:1.25;">
                      {theme['headline']}
                    </div>
                    <div style="margin-top:8px;font-size:13px;line-height:1.6;color:#64748B;">
                      {note_safe}
                    </div>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-radius:20px;background-color:#171C2E;border:1px solid #2A3354;">
                <tr>
                  <td style="padding:20px 20px 22px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td width="33.3%" align="center" style="padding:6px 4px;border-right:1px solid #2B3556;">
                          <div style="font-size:10px;font-weight:700;color:#94A3B8;text-transform:uppercase;letter-spacing:0.6px;">Visibility</div>
                          <div style="margin-top:5px;font-size:20px;font-weight:800;color:{theme['vis_color']};">{vis_str}</div>
                        </td>
                        <td width="33.3%" align="center" style="padding:6px 4px;border-right:1px solid #2B3556;">
                          <div style="font-size:10px;font-weight:700;color:#94A3B8;text-transform:uppercase;letter-spacing:0.6px;">Speed Cap</div>
                          <div style="margin-top:5px;font-size:20px;font-weight:800;color:#FFFFFF;">{speed_str}</div>
                        </td>
                        <td width="33.3%" align="center" style="padding:6px 4px;">
                          <div style="font-size:10px;font-weight:700;color:#94A3B8;text-transform:uppercase;letter-spacing:0.6px;">Severity</div>
                          <div style="margin-top:5px;font-size:15px;font-weight:800;color:{theme['sev_color']};">{sev_upper}</div>
                        </td>
                      </tr>
                    </table>

                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td align="center" style="padding-top:18px;">
                          <a href="{APP_PUBLIC_URL}" target="_blank" style="display:inline-block;background-color:#635BFF;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:700;padding:12px 26px;border-radius:999px;">
                            Open Live Corridor Map &nbsp;&rarr;
                          </a>
                        </td>
                      </tr>
                      <tr>
                        <td align="center" style="padding-top:12px;font-size:11px;color:#94A3B8;">
                          Coords: {coords} &nbsp;&bull;&nbsp; {ts_safe}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;background-color:#F6F7FD;border:1px solid #E6E9F7;border-radius:18px;">
                <tr>
                  <td style="padding:16px 18px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td width="40" valign="top">
                          <img src="{srcs['sns_icon']}" alt="Safety Advisory" width="32" height="32" style="display:block;width:32px;height:32px;object-fit:contain;" />
                        </td>
                        <td valign="top">
                          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                            <tr>
                              <td align="left" style="font-size:13px;font-weight:800;color:#181A2A;">Live Safety Advisories</td>
                              <td align="right">
                                <span style="display:inline-block;padding:2px 8px;border-radius:999px;background-color:#EEF0FF;color:#4F46E5;font-size:10px;font-weight:700;">Physics+AI</span>
                              </td>
                            </tr>
                          </table>
                          <div style="margin-top:6px;font-size:12px;line-height:1.55;color:#475569;">
                            &bull;&nbsp; Cap cruising speed to <strong>{speed_str}</strong> and switch on low-beam fog lamps.<br />
                            &bull;&nbsp; Maintain <strong>4&times; stopping distance</strong> on wet winter asphalt.<br />
                            &bull;&nbsp; Stay in the center/left lane and avoid sudden overtaking maneuvers.
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:14px;">
                <tr>
                  <td width="48.5%" valign="top" style="background-color:#FFFFFF;border:1px solid #E6E9F7;border-radius:18px;padding:14px 14px;">
                    <img src="{srcs['vision_icon']}" alt="Vision Lab" width="36" height="36" style="display:block;width:36px;height:36px;object-fit:contain;margin-bottom:10px;" />
                    <div style="font-size:12px;font-weight:800;color:#181A2A;">Optical Dehazing Lab</div>
                    <div style="margin-top:3px;font-size:11px;line-height:1.45;color:#64748B;">Fog recovery &amp; SAHI vehicle detection active on dashboard</div>
                  </td>
                  <td width="3%"></td>
                  <td width="48.5%" valign="top" style="background-color:#FFFFFF;border:1px solid #E6E9F7;border-radius:18px;padding:14px 14px;">
                    <img src="{srcs['trip_icon']}" alt="Trip Planner" width="36" height="36" style="display:block;width:36px;height:36px;object-fit:contain;margin-bottom:10px;" />
                    <div style="font-size:12px;font-weight:800;color:#181A2A;">Corridor Trip Planner</div>
                    <div style="margin-top:3px;font-size:11px;line-height:1.45;color:#64748B;">Live visibility telemetry across all 8 expressway checkpoints</div>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:18px;">
                <tr>
                  <td align="center">
                    <span style="display:inline-block;padding:9px 18px;border-radius:999px;background-color:#181A2A;color:#FFFFFF;font-size:12px;font-weight:700;">
                      <span style="color:#34D399;">&#9679;</span>&nbsp;&nbsp;&#10024;&nbsp;Ask DrishtiAI available on the live map
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:18px 16px 6px 16px;font-size:11px;line-height:1.65;color:#64748B;">
              Sent by <strong>DrishtiFog Highway Safety Team</strong> &bull; You received this because you subscribed to corridor updates.<br />
              <a href="{unsub_mailto}" style="color:#64748B;text-decoration:underline;">Unsubscribe</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""
    return html_doc, attachments


def _build_welcome_email(smtp_user: str) -> tuple[str, list[tuple[str, str, bytes]]]:
    srcs, attachments = _resolve_inline_icons({
        "drishtifog_logo": "drishtifog-logo.png",
        "sns_icon": "sns-broadcast.png",
    })
    unsub_mailto = f"mailto:{smtp_user}?subject=Unsubscribe%20DrishtiFog"
    html_doc = f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background-color:#F3F4FC;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#181A2A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F3F4FC;padding:28px 12px 40px 12px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background-color:#FFFFFF;border-radius:26px;padding:28px;border:1px solid #E8EBF6;">
        <tr><td align="center" style="padding-bottom:14px;">
          <img src="{srcs['drishtifog_logo']}" alt="DrishtiFog" width="44" height="44" style="display:inline-block;width:44px;height:44px;border-radius:12px;vertical-align:middle;margin-right:10px;" />
          <img src="{srcs['sns_icon']}" alt="DrishtiFog Alerts" width="44" height="44" style="display:inline-block;width:44px;height:44px;object-fit:contain;vertical-align:middle;" />
        </td></tr>
        <tr><td align="center">
          <span style="display:inline-block;padding:4px 12px;border-radius:999px;background-color:#ECFDF5;border:1px solid #A7F3D0;color:#059669;font-size:11px;font-weight:700;">Alerts Active</span>
          <div style="margin-top:12px;font-size:20px;font-weight:800;color:#181A2A;">Subscribed to DrishtiFog Highway Alerts</div>
          <div style="margin-top:8px;font-size:13px;line-height:1.6;color:#64748B;">
            You are all set to receive real-time expressway visibility updates, safe speed caps, and AI corridor advisories directly in your inbox.
          </div>
          <div style="margin-top:20px;">
            <a href="{APP_PUBLIC_URL}" target="_blank" style="display:inline-block;background-color:#635BFF;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:700;padding:12px 26px;border-radius:999px;">
              Open Live Corridor Map &nbsp;&rarr;
            </a>
          </div>
          <div style="margin-top:18px;font-size:11px;color:#64748B;">
            DrishtiFog Highway Safety Team &bull; <a href="{unsub_mailto}" style="color:#64748B;text-decoration:underline;">Unsubscribe</a>
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"""
    return html_doc, attachments


def _send_branded_html_emails(
    recipients: list[str],
    subject: str,
    plain_text: str,
    email_builder,
) -> Dict[str, Any]:
    smtp_user = (_os.getenv("SMTP_USER") or "").strip()
    smtp_pass = (_os.getenv("SMTP_APP_PASSWORD") or "").replace(" ", "").strip()
    smtp_host = (_os.getenv("SMTP_HOST") or "smtp.gmail.com").strip()
    smtp_port = int(_os.getenv("SMTP_PORT", "465"))
    sender_name = (_os.getenv("SMTP_SENDER_NAME") or "DrishtiFog Highway Alerts").strip()

    if not smtp_user or not smtp_pass:
        return {"status": "SKIPPED", "reason": "SMTP_USER/SMTP_APP_PASSWORD not configured", "sent_count": 0}
    if not recipients:
        return {"status": "SKIPPED", "reason": "No email recipients registered", "sent_count": 0}

    domain = smtp_user.split("@")[-1] if "@" in smtp_user else "gmail.com"
    html_body, inline_attachments = email_builder(smtp_user)

    sent = []
    failed = []
    try:
        with _smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=15) as server:
            server.login(smtp_user, smtp_pass)
            for to_addr in recipients:
                try:
                    msg = _MIMEMultipart("related")
                    msg["Subject"] = subject
                    msg["From"] = _formataddr((sender_name, smtp_user))
                    msg["To"] = to_addr
                    msg["Reply-To"] = smtp_user
                    msg["Date"] = _formatdate(localtime=True)
                    msg["Message-ID"] = _make_msgid(domain=domain)
                    msg["List-Unsubscribe"] = f"<mailto:{smtp_user}?subject=Unsubscribe>"

                    alt = _MIMEMultipart("alternative")
                    alt.attach(_MIMEText(plain_text, "plain", "utf-8"))
                    alt.attach(_MIMEText(html_body, "html", "utf-8"))
                    msg.attach(alt)

                    for cid, fname, raw_bytes in inline_attachments:
                        img_part = _MIMEImage(raw_bytes, _subtype="png")
                        img_part.add_header("Content-ID", f"<{cid}>")
                        img_part.add_header("Content-Disposition", "inline", filename=fname)
                        msg.attach(img_part)

                    server.sendmail(smtp_user, [to_addr], msg.as_string())
                    sent.append(to_addr)
                except Exception as exc:
                    failed.append({"email": to_addr, "error": str(exc)})
        return {"status": "SENT" if sent else "FAILED", "sent_count": len(sent), "failed": failed}
    except Exception as exc:
        return {"status": "FAILED", "sent_count": len(sent), "error": str(exc)}


def publish_sns_fog_alert(checkpoint_id: str, visibility_m: float, safe_speed_kmh: int, severity: str, note: str = "") -> Dict[str, Any]:
    cp = CHECKPOINT_MAP.get(checkpoint_id, CORRIDOR_CHECKPOINTS[1])
    ts_ist = datetime.now(IST).strftime('%a, %d %b %Y, %I:%M:%S %p IST')
    subject = f"DrishtiFog Corridor Advisory: {cp['name']} ({int(visibility_m)}m visibility)"
    advisory_line = note.strip() if note and note.strip() else "Cap speed, use low-beam fog lamps, and maintain 4x braking distance."
    message = "\n".join([
        f"DrishtiFog Corridor Advisory ? {cp['name']} ({cp['highway']})",
        f"Severity: {severity} | Visibility: {visibility_m} meters | Safe Speed Cap: {safe_speed_kmh} km/h",
        f"Coordinates: {cp['lat']}, {cp['lon']} | Issued: {ts_ist}",
        "",
        f"Advisory: {advisory_line}",
        f"Live Corridor Map: {APP_PUBLIC_URL}",
    ])
    t0 = time.perf_counter()
    resp = sns_client.publish(
        TopicArn=SNS_TOPIC_ARN,
        Subject=subject[:100],
        Message=message,
    )
    recipients = _collect_alert_recipients()
    html_status = _send_branded_html_emails(
        recipients=recipients,
        subject=subject,
        plain_text=message,
        email_builder=lambda smtp_user: _build_drishtifog_alert_email(
            cp=cp,
            visibility_m=visibility_m,
            safe_speed_kmh=safe_speed_kmh,
            severity=severity,
            note=note,
            ts_ist=ts_ist,
            smtp_user=smtp_user,
        ),
    )
    return {
        "status": "DISPATCHED",
        "service": "Amazon SNS + DrishtiFog Branded Mailer" if html_status.get("status") == "SENT" else "Amazon SNS",
        "topic": SNS_TOPIC_ARN.split(":")[-1],
        "message_id": resp.get("MessageId"),
        "html_email": html_status,
        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
    }


def make_run_id() -> str:
    return f"{datetime.now(IST).strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:6]}"


def _presign_s3_key(key: str) -> str | None:
    if not key:
        return None
    try:
        return s3_client.generate_presigned_url(
            "get_object",
            Params={"Bucket": S3_BUCKET, "Key": key},
            ExpiresIn=3600,
        )
    except Exception:
        return None


def save_incident_ddb(
    run_id: str,
    checkpoint: Dict[str, Any],
    input_source: str,
    metrics: Dict[str, Any],
    weather: Dict[str, Any],
    s3_keys: Dict[str, str],
    rekog: Dict[str, Any],
    advisory: Dict[str, Any],
    voice_dispatch: Dict[str, Any],
    total_pipeline_ms: float,
) -> Dict[str, Any]:
    """Persist each completed scan as an immutable audit incident in DynamoDB."""
    now = int(time.time())
    item = {
        "checkpoint_id": f"inc#{run_id}",
        "record_type": "INCIDENT",
        "run_id": run_id,
        "target_checkpoint_id": checkpoint["checkpoint_id"],
        "checkpoint_name": checkpoint["name"],
        "highway": checkpoint["highway"],
        "input_source": input_source,
        "visibility_m": metrics["visibility_m"],
        "safe_speed_kmh": metrics["safe_speed_kmh"],
        "severity": metrics["severity"],
        "haze_density_pct": metrics["haze_density_pct"],
        "contrast_gain_pct": metrics.get("contrast_gain_pct", 0.0),
        "cv_latency_ms": metrics.get("cv_latency_ms", 0.0),
        "temp_c": weather.get("temp_c", 10.0),
        "humidity_pct": weather.get("humidity_pct", 90.0),
        "dew_spread_c": weather.get("dew_spread_c", 1.0),
        "raw_s3_key": s3_keys.get("raw", ""),
        "dehazed_s3_key": s3_keys.get("dehazed", ""),
        "heatmap_s3_key": s3_keys.get("heatmap", ""),
        "audio_s3_key": voice_dispatch.get("s3_key") or "",
        "polly_voice": voice_dispatch.get("voice", "None"),
        "rekognition_boxes": rekog.get("dehazed_instances", 0),
        "rekognition_horizon": rekog.get("horizon_recovered_count", 0),
        "rekognition_labels": [l["name"] for l in rekog.get("labels", [])[:6]],
        "advisory_headline": advisory.get("headline", ""),
        "driver_action": advisory.get("driver_action", ""),
        "voice_script": advisory.get("voice_script", ""),
        "total_pipeline_ms": total_pipeline_ms,
        "created_at": now,
        "created_at_ist": datetime.fromtimestamp(now, tz=IST).strftime("%a, %d %b %Y, %I:%M %p IST"),
        "expires_at": now + 86400 * 30,
    }
    ddb_table.put_item(Item=_to_ddb(item))
    return item


def list_incidents_ddb(limit: int = 30) -> List[Dict[str, Any]]:
    """Load persisted audit incidents from DynamoDB with fresh S3 presigned URLs."""
    resp = ddb_table.scan()
    all_items = [_from_ddb(it) for it in resp.get("Items", [])]

    incidents = [it for it in all_items if str(it.get("checkpoint_id", "")).startswith("inc#")]

    # Include any previously analyzed checkpoints that have S3 imagery if no inc# records exist yet
    if not incidents:
        for cp in all_items:
            if str(cp.get("checkpoint_id", "")).startswith("cp-") and cp.get("raw_s3_key"):
                ts = int(cp.get("updated_at", int(time.time())))
                incidents.append(
                    {
                        "run_id": f"cp-latest-{cp['checkpoint_id']}",
                        "target_checkpoint_id": cp["checkpoint_id"],
                        "checkpoint_name": cp.get("name", cp["checkpoint_id"]),
                        "highway": cp.get("highway", ""),
                        "input_source": cp.get("source", "Live CV Analysis"),
                        "visibility_m": cp.get("visibility_m", 100),
                        "safe_speed_kmh": cp.get("safe_speed_kmh", 50),
                        "severity": cp.get("severity", "MODERATE"),
                        "haze_density_pct": cp.get("haze_density_pct", 50),
                        "contrast_gain_pct": 0.0,
                        "temp_c": cp.get("temp_c", 10.0),
                        "humidity_pct": cp.get("humidity_pct", 90.0),
                        "dew_spread_c": cp.get("dew_spread_c", 1.0),
                        "raw_s3_key": cp.get("raw_s3_key", ""),
                        "dehazed_s3_key": cp.get("dehazed_s3_key", ""),
                        "heatmap_s3_key": cp.get("heatmap_s3_key", ""),
                        "audio_s3_key": "",
                        "polly_voice": "Kajal (neural)",
                        "rekognition_boxes": 0,
                        "rekognition_horizon": 0,
                        "rekognition_labels": ["Highway", "Road"],
                        "advisory_headline": cp.get("advisory_headline", "Corridor Fog Record"),
                        "driver_action": f"Recorded visibility {cp.get('visibility_m')}m; enforced cap {cp.get('safe_speed_kmh')} km/h.",
                        "voice_script": "",
                        "total_pipeline_ms": 0,
                        "created_at": ts,
                        "created_at_ist": datetime.fromtimestamp(ts, tz=IST).strftime("%a, %d %b %Y, %I:%M %p IST"),
                    }
                )

    incidents.sort(key=lambda x: int(x.get("created_at", 0)), reverse=True)
    trimmed = incidents[:limit]

    for inc in trimmed:
        inc["raw_url"] = _presign_s3_key(inc.get("raw_s3_key", ""))
        inc["dehazed_url"] = _presign_s3_key(inc.get("dehazed_s3_key", ""))
        inc["heatmap_url"] = _presign_s3_key(inc.get("heatmap_s3_key", ""))
        inc["audio_url"] = _presign_s3_key(inc.get("audio_s3_key", ""))
        inc["s3_bucket"] = S3_BUCKET
        inc["aws_region"] = AWS_REGION

    return trimmed


def _calc_stop_dist(speed_kmh: float, mu: float = 0.35, reaction_s: float = 2.0) -> tuple[float, float, float]:
    v_ms = speed_kmh / 3.6
    react = v_ms * reaction_s
    brake = (v_ms * v_ms) / (2.0 * mu * 9.81)
    return round(react, 1), round(brake, 1), round(react + brake, 1)


def _safe_speed_for_vis(vis_m: float, mu: float = 0.35, reaction_s: float = 2.0) -> int:
    import math
    eff_d = max(12.0, vis_m / 1.25)
    a = 1.0 / (2.0 * mu * 9.81)
    v_ms = (-reaction_s + math.sqrt(reaction_s * reaction_s + 4.0 * a * eff_d)) / (2.0 * a)
    clamped = max(15.0, min(100.0, v_ms * 3.6))
    return int(5 * math.floor(clamped / 5.0))


def ask_drishti_ai(
    message: str,
    checkpoint_id: str = "cp-02",
    history: List[Dict[str, str]] | None = None,
    latest_analysis: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """
    Context-aware DrishtiFog AI Co-Pilot:
    1. Tries Amazon Bedrock Converse with live DynamoDB corridor state + latest CV scan.
    2. Falls back cleanly to a deterministic Physics & Telemetry Co-Pilot so answers stay
       accurate, fast, and actionable even before Bedrock model access activates.
    """
    import re

    t0 = time.perf_counter()
    q_clean = (message or "").strip()
    q = q_clean.lower()

    checkpoints = seed_corridor_if_needed(force=False)
    active_cp = next((c for c in checkpoints if c["checkpoint_id"] == checkpoint_id), checkpoints[0])
    sorted_by_vis = sorted(checkpoints, key=lambda c: float(c.get("visibility_m", 999)))
    worst_cp = sorted_by_vis[0]
    best_cp = sorted_by_vis[-1]
    critical_cps = [c for c in checkpoints if c.get("severity") in ("CRITICAL", "HIGH")]
    avg_vis = round(sum(float(c.get("visibility_m", 0)) for c in checkpoints) / max(1, len(checkpoints)), 1)
    now_ist = datetime.now(IST).strftime("%a, %d %b %Y, %I:%M %p IST")

    # Build compact telemetry context for Bedrock
    corridor_lines = "\n".join(
        f"- {c['name']} ({c['highway']}, id={c['checkpoint_id']}): {c['visibility_m']}m, cap {c['safe_speed_kmh']} km/h, {c['severity']}"
        for c in checkpoints
    )
    scan_summary = "No frame scanned in this session yet."
    if latest_analysis:
        scan_summary = (
            f"Latest scan at {latest_analysis.get('checkpoint_name', active_cp['name'])}: "
            f"visibility={latest_analysis.get('visibility_m')}m, severity={latest_analysis.get('severity')}, "
            f"safe_speed={latest_analysis.get('safe_speed_kmh')} km/h, haze={latest_analysis.get('haze_density_pct')}%, "
            f"contrast_gain=+{latest_analysis.get('contrast_gain_pct', 0)}%, "
            f"SAHI_boxes={latest_analysis.get('boxes_count', 0)} (horizon_zoom={latest_analysis.get('horizon_count', 0)}), "
            f"labels={', '.join(latest_analysis.get('labels', [])[:6]) or 'None'}."
        )

    # Smart contextual action chips based on query
    actions: List[Dict[str, str]] = []
    followups: List[str] = [
        "Which checkpoint is most dangerous right now?",
        "Stopping distance at 90 km/h on wet road?",
        "Best time to drive Yamuna Expy today?",
    ]

    mentioned_cp = None
    for cp in checkpoints:
        tokens = [t for t in re.split(r"[\s\-]+", cp["name"].lower()) if len(t) >= 4]
        if cp["checkpoint_id"].lower() in q or any(t in q for t in tokens):
            mentioned_cp = cp
            break

    if mentioned_cp:
        actions.append({"label": f"Select {mentioned_cp['name']}", "type": "select_checkpoint", "value": mentioned_cp["checkpoint_id"]})
    if any(k in q for k in ("worst", "danger", "critical", "hotspot", "foggiest")):
        actions.append({"label": f"Jump to {worst_cp['name']}", "type": "select_checkpoint", "value": worst_cp["checkpoint_id"]})
        actions.append({"label": "Broadcast SNS Alert", "type": "trigger_sns", "value": worst_cp["checkpoint_id"]})
    if any(k in q for k in ("trip", "depart", "leave", "plan", "route", "when", "time", "tomorrow", "lucknow", "delhi", "truck")):
        actions.append({"label": "Open Trip Planner", "type": "navigate", "value": "trip"})
    if any(k in q for k in ("video", "dashcam", "webcam", "mp4", "stream", "cctv")):
        actions.append({"label": "Open Video Lab", "type": "navigate", "value": "video"})
    if any(k in q for k in ("incident", "report", "audit", "pdf", "print", "history", "log")):
        actions.append({"label": "Open Incidents Ledger", "type": "navigate", "value": "incidents"})
    if any(k in q for k in ("map", "corridor", "location")):
        actions.append({"label": "View Corridor Map", "type": "navigate", "value": "map"})
    if any(k in q for k in ("whiteout", "demo", "simulate", "test", "dehaze")):
        actions.append({"label": "Run Whiteout Scan", "type": "run_preset", "value": "whiteout"})

    # Deduplicate actions (max 3)
    seen_act = set()
    unique_actions = []
    for a in actions:
        key = (a["type"], a["value"])
        if key not in seen_act:
            seen_act.add(key)
            unique_actions.append(a)
        if len(unique_actions) >= 3:
            break

    # --- Tier 1: Try Amazon Bedrock Live ---
    system_prompt = (
        "You are DrishtiAI, the concise, helpful highway fog safety assistant built into the DrishtiFog platform "
        "(Yamuna & Agra-Lucknow Expressways, India). Answer in 2-4 crisp, natural sentences using the exact live numbers "
        "provided below. Use metric units (m, km/h) and IST time. Never invent data not present in the context.\n\n"
        f"Current Time: {now_ist}\n"
        f"Active Checkpoint: {active_cp['name']} ({active_cp['highway']}) - {active_cp['visibility_m']}m, cap {active_cp['safe_speed_kmh']} km/h, {active_cp['severity']}\n"
        f"Corridor Average Visibility: {avg_vis}m | Worst: {worst_cp['name']} ({worst_cp['visibility_m']}m) | Clearest: {best_cp['name']} ({best_cp['visibility_m']}m)\n"
        f"All 8 Checkpoints (DynamoDB):\n{corridor_lines}\n"
        f"Latest Vision Analysis: {scan_summary}"
    )

    try:
        br = boto3.client("bedrock-runtime", region_name=AWS_REGION)
        br_messages = []
        for turn in (history or [])[-4:]:
            role = "user" if turn.get("role") == "user" else "assistant"
            txt = str(turn.get("text", "")).strip()
            if txt:
                br_messages.append({"role": role, "content": [{"text": txt[:500]}]})
        br_messages.append({"role": "user", "content": [{"text": q_clean[:700]}]})

        resp = br.converse(
            modelId=BEDROCK_MODEL_ID,
            system=[{"text": system_prompt}],
            messages=br_messages,
            inferenceConfig={"maxTokens": 240, "temperature": 0.25},
        )
        reply_text = resp["output"]["message"]["content"][0]["text"].strip()
        return {
            "reply": reply_text,
            "engine": f"Amazon Bedrock ({BEDROCK_MODEL_ID})",
            "status": "LIVE",
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
            "actions": unique_actions,
            "followups": followups,
        }
    except Exception:
        pass

    # --- Tier 2: Intelligent Telemetry & Physics Co-Pilot Fallback ---
    speed_match = re.search(r"(\d{2,3})\s*(?:km/h|kmph|kph|km)?", q)
    target_cp = mentioned_cp or active_cp
    target_vis = float(target_cp.get("visibility_m", 85))
    target_cap = int(target_cp.get("safe_speed_kmh", 40))

    if any(k in q for k in ("stop", "braking", "brake", "speed", "physics", "ssd", "km/h", "kmph", "fast", "collision", "overshoot")):
        test_speed = float(speed_match.group(1)) if speed_match else 80.0
        test_speed = max(20.0, min(140.0, test_speed))
        mu = 0.22 if "dew" in q or "ice" in q or "slick" in q else (0.65 if "dry" in q else 0.35)
        surf_name = "heavy dew/slick asphalt" if mu == 0.22 else ("dry expressway" if mu == 0.65 else "wet winter asphalt")
        r_m, b_m, tot_m = _calc_stop_dist(test_speed, mu=mu)
        margin = round(target_vis - tot_m, 1)
        safe_cap = _safe_speed_for_vis(target_vis, mu=mu)
        verdict = (
            f"That overshoots visibility by {abs(margin)} m (high pile-up risk) - drop to {safe_cap} km/h."
            if margin < 0
            else f"That leaves a +{margin} m safe braking margin."
        )
        reply = (
            f"At {int(test_speed)} km/h on {surf_name} (mu={mu}), total stopping distance is {tot_m} m "
            f"({r_m} m reaction + {b_m} m braking). At {target_cp['name']} ({target_vis} m visibility), {verdict}"
        )
        if not unique_actions:
            unique_actions.append({"label": "Open Physics Simulator", "type": "navigate", "value": "physics"})
        followups = [
            f"What about {int(test_speed)} km/h on heavy dew?",
            "Which checkpoint is most dangerous right now?",
            "Best departure window today?",
        ]

    elif any(k in q for k in ("worst", "danger", "critical", "hotspot", "foggiest", "alert", "severe")):
        top_bad = ", ".join(f"{c['name']} ({c['visibility_m']}m, cap {c['safe_speed_kmh']} km/h)" for c in sorted_by_vis[:3])
        reply = (
            f"Right now ({now_ist}), {len(critical_cps)} of 8 corridor nodes are in Critical/High fog. "
            f"The worst hotspot is {worst_cp['name']} on {worst_cp['highway']} at {worst_cp['visibility_m']} m visibility "
            f"(enforced cap: {worst_cp['safe_speed_kmh']} km/h). Top 3 low-visibility zones: {top_bad}."
        )
        followups = [
            f"Stopping distance at 80 km/h near {worst_cp['name']}?",
            "Which stretch is clearest right now?",
            "Best time to travel Yamuna Expy today?",
        ]

    elif any(k in q for k in ("clear", "safest", "best stretch", "best road", "cleanest")):
        reply = (
            f"The clearest stretch right now is {best_cp['name']} ({best_cp['highway']}) with {best_cp['visibility_m']} m visibility "
            f"and a {best_cp['safe_speed_kmh']} km/h speed limit. Corridor-wide average visibility is {avg_vis} m."
        )
        unique_actions.append({"label": f"Select {best_cp['name']}", "type": "select_checkpoint", "value": best_cp["checkpoint_id"]})
        followups = ["Which checkpoint is most dangerous right now?", "Plan a safe trip to Lucknow", "Summarize latest scan"]

    elif mentioned_cp is not None:
        r_m, b_m, stop80 = _calc_stop_dist(80.0)
        reply = (
            f"{mentioned_cp['name']} ({mentioned_cp['highway']}) currently reports {mentioned_cp['visibility_m']} m visibility "
            f"({mentioned_cp['severity']}) with {mentioned_cp.get('haze_density_pct', 50)}% haze density. "
            f"Enforced safe speed cap is {mentioned_cp['safe_speed_kmh']} km/h (vs. {stop80} m needed to stop from 80 km/h on wet asphalt)."
        )
        followups = [
            f"Stopping distance at 70 km/h near {mentioned_cp['name']}?",
            "Open Trip Planner for this route",
            "Which checkpoint is most dangerous right now?",
        ]

    elif any(k in q for k in ("trip", "depart", "leave", "when", "time", "window", "plan", "route", "lucknow", "delhi", "tomorrow")):
        reply = (
            f"As of {now_ist}, avoid the 02:00-08:00 IST winter inversion window when fog density peaks along Yamuna & Agra-Lucknow Expressways. "
            f"Peak highway clarity typically opens between 11:00 and 15:30 IST. Open Trip Planner to pick your origin, destination, vehicle class (Hatchback/SUV/Truck), and travel date for leg-by-leg braking margins."
        )
        followups = ["Which checkpoint is most dangerous right now?", "Stopping distance for 80 km/h on wet road?", "How does Video Lab work?"]

    elif any(k in q for k in ("scan", "dehaze", "latest", "rekognition", "vehicle", "car", "truck", "hazard", "hud", "sahi")):
        if latest_analysis:
            reply = (
                f"Latest Optical Lab scan ({latest_analysis.get('checkpoint_name')}): fused visibility is {latest_analysis.get('visibility_m')} m "
                f"({latest_analysis.get('severity')}) with +{latest_analysis.get('contrast_gain_pct', 0)}% edge contrast restored. "
                f"SAHI Dual-Pass Rekognition locked {latest_analysis.get('boxes_count', 0)} targets "
                f"({latest_analysis.get('horizon_count', 0)} recovered from far-horizon zoom tiles)."
            )
            unique_actions.append({"label": "Open Vision Lab", "type": "navigate", "value": "vision"})
        else:
            reply = (
                "No road frame has been analyzed in this session yet. Upload any foggy highway photo or tap Dense Whiteout "
                "in the Dashboard to run Dark Channel Prior dehazing, SAHI Far-Horizon Rekognition, and Amazon Polly voice synthesis."
            )
            unique_actions.append({"label": "Run Whiteout Scan", "type": "run_preset", "value": "whiteout"})

    elif any(k in q for k in ("video", "dashcam", "webcam", "mp4", "stream", "cctv")):
        reply = (
            "Video Lab runs fast OpenCV Dark Channel Prior dehazing frame-by-frame (~70-110 ms/frame) on uploaded MP4/WebM clips, "
            "a live webcam, or the built-in foggy dashcam simulator. Click any dip on the rolling visibility timeline to freeze that frame "
            "and escalate it directly to S3, SAHI Rekognition, Polly, and DynamoDB."
        )

    elif any(k in q for k in ("incident", "report", "audit", "pdf", "print", "history", "log")):
        reply = (
            "Every completed scan is logged to DynamoDB with S3 presigned URLs for the raw frame, dehazed output, fog heatmap, and Polly MP3. "
            "Open the Incidents tab to filter by severity, download JSON evidence, or print an official Highway Fog Safety Report."
        )

    elif any(k in q for k in ("aws", "architecture", "tech", "how", "stack", "service", "polly", "sns", "s3", "dynamodb", "bedrock")):
        reply = (
            "DrishtiFog pairs local OpenCV Dark Channel Prior + Guided Filter dehazing and wet-asphalt SSD physics with live AWS services in ap-south-1: "
            "Amazon S3 (media/audio), DynamoDB (8 corridor sensors + incident ledger), Dual-Pass SAHI Amazon Rekognition (foreground + far-horizon zoom), "
            "Amazon Polly (Kajal neural en-IN voice), Amazon SNS (instant email/dispatch alerts), and Bedrock-ready advisories."
        )
        unique_actions.append({"label": "Inspect AWS Trace", "type": "navigate", "value": "cloud"})

    elif any(k in q for k in ("hi", "hello", "hey", "help", "what can you do")):
        reply = (
            f"Hi! I'm DrishtiAI, synced to all 8 Yamuna & Agra-Lucknow Expressway sensors ({now_ist}). "
            f"Ask me about the worst fog hotspot, stopping distance at any speed, safe departure windows, your latest SAHI vehicle scan, or jump straight to any module."
        )
        unique_actions = [
            {"label": f"Inspect {worst_cp['name']}", "type": "select_checkpoint", "value": worst_cp["checkpoint_id"]},
            {"label": "Open Trip Planner", "type": "navigate", "value": "trip"},
        ]

    else:
        reply = (
            f"Live corridor snapshot ({now_ist}): average visibility is {avg_vis} m across 8 sensors. "
            f"Active station {active_cp['name']} is at {active_cp['visibility_m']} m (cap {active_cp['safe_speed_kmh']} km/h), "
            f"and the worst hotspot is {worst_cp['name']} at {worst_cp['visibility_m']} m. "
            "Ask me for stopping distance at a specific speed, best departure timing, or details on any checkpoint!"
        )
        if not unique_actions:
            unique_actions.append({"label": "Open Trip Planner", "type": "navigate", "value": "trip"})

    return {
        "reply": reply,
        "engine": "DrishtiAI Telemetry Engine (Bedrock-ready)",
        "status": "FALLBACK_TELEMETRY",
        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
        "actions": unique_actions,
        "followups": followups,
    }


def subscribe_sns_email(email: str) -> Dict[str, Any]:
    """Subscribe a public user's email address to the Amazon SNS fog-alert topic."""
    import re
    import time

    cleaned = (email or "").strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", cleaned):
        raise ValueError("Please enter a valid email address.")
    if not SNS_TOPIC_ARN:
        raise ValueError("SNS_TOPIC_ARN is not configured on the server.")

    t0 = time.perf_counter()
    resp = sns_client.subscribe(
        TopicArn=SNS_TOPIC_ARN,
        Protocol="email",
        Endpoint=cleaned,
        ReturnSubscriptionArn=True,
    )
    latency_ms = int((time.perf_counter() - t0) * 1000)
    return {
        "status": "pending_confirmation",
        "service": "Amazon SNS",
        "protocol": "email",
        "email": cleaned,
        "topic": SNS_TOPIC_ARN.split(":")[-1],
        "subscription_arn": resp.get("SubscriptionArn", "pending confirmation"),
        "latency_ms": latency_ms,
        "message": "Confirmation email sent by AWS SNS. Open your inbox and click 'Confirm subscription' to receive live fog alerts.",
    }
if "subscribe_sns_email" in globals() and "_orig_subscribe_sns_email" not in globals():
    _orig_subscribe_sns_email = subscribe_sns_email

    def subscribe_sns_email(email: str) -> Dict[str, Any]:
        clean = (email or "").strip().lower()
        if "@" not in clean or "." not in clean.split("@")[-1]:
            raise ValueError("Please enter a valid email address.")
        _HTML_UNSUBSCRIBED.discard(clean)
        _HTML_SUBSCRIBERS.add(clean)
        persisted = _load_persisted_subscribers()
        persisted.add(clean)
        _save_persisted_subscribers(persisted)
        welcome_res = _send_branded_html_emails(
            recipients=[clean],
            subject="Welcome to DrishtiFog Highway Alerts",
            plain_text=f"You are now subscribed to DrishtiFog Highway Alerts. Open the live corridor map: {APP_PUBLIC_URL}",
            email_builder=_build_welcome_email,
        )
        return {
            "status": "SUBSCRIBED",
            "service": "DrishtiFog Branded Alerts",
            "email": clean,
            "html_email": welcome_res,
            "message": f"Subscribed {clean} to DrishtiFog HTML highway alerts.",
        }
