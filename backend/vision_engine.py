import math
import time
from typing import Dict, Any, Tuple
import cv2
import numpy as np


def _fast_guided_filter(guide: np.ndarray, src: np.ndarray, radius: int = 36, eps: float = 0.02) -> np.ndarray:
    """Edge-preserving O(N) guided filter using OpenCV boxFilter."""
    ksize = (2 * radius + 1, 2 * radius + 1)
    mean_i = cv2.boxFilter(guide, cv2.CV_32F, ksize)
    mean_p = cv2.boxFilter(src, cv2.CV_32F, ksize)
    mean_ip = cv2.boxFilter(guide * src, cv2.CV_32F, ksize)
    cov_ip = mean_ip - mean_i * mean_p

    mean_ii = cv2.boxFilter(guide * guide, cv2.CV_32F, ksize)
    var_i = mean_ii - mean_i * mean_i

    a = cov_ip / (var_i + eps)
    b = mean_p - a * mean_i

    mean_a = cv2.boxFilter(a, cv2.CV_32F, ksize)
    mean_b = cv2.boxFilter(b, cv2.CV_32F, ksize)
    return mean_a * guide + mean_b


def compute_safe_speed_kmh(visibility_m: float, mu: float = 0.35, reaction_s: float = 2.0) -> Tuple[int, float]:
    """Invert Stopping Sight Distance (SSD) on wet winter asphalt."""
    g = 9.81
    safety_factor = 1.25
    effective_d = max(12.0, visibility_m / safety_factor)

    a = 1.0 / (2.0 * mu * g)
    b = reaction_s
    v_ms = (-b + math.sqrt(b * b + 4.0 * a * effective_d)) / (2.0 * a)
    raw_kmh = v_ms * 3.6
    clamped = max(15.0, min(100.0, raw_kmh))
    safe_kmh = int(5 * math.floor(clamped / 5.0))

    v80 = 80.0 / 3.6
    ssd_80 = v80 * reaction_s + (v80 * v80) / (2.0 * mu * g)
    return safe_kmh, round(ssd_80, 1)


def classify_severity(visibility_m: float) -> str:
    if visibility_m < 60:
        return "CRITICAL"
    if visibility_m < 150:
        return "HIGH"
    if visibility_m < 350:
        return "MODERATE"
    return "CLEAR"


def analyze_fog_image(
    image_bytes: bytes,
    weather_vis_m: float | None = None,
    humidity_pct: float | None = None,
    dew_spread_c: float | None = None,
) -> Dict[str, Any]:
    """
    Artifact-free DrishtiFog CV + Physics pipeline:
    1. Edge-preserving JPEG deblocking before radiance recovery
    2. Dark Channel Prior + Smooth Guided Filter dehazing (no sky/headlight mosaic blocks)
    3. Colorized Atmospheric Fog Heatmap
    4. Road-ROI Visibility Estimation + Safety-Conservative Weather Fusion
    5. Wet-Asphalt Stopping Sight Distance Safe Speed Calculation
    """
    t0_clock = time.perf_counter()

    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None:
        raise ValueError("Could not decode uploaded image.")

    # Resize smoothly up to 1120px width to preserve small distant vehicles
    h, w = bgr.shape[:2]
    if w > 1120:
        scale = 1120.0 / w
        bgr = cv2.resize(bgr, (1120, int(h * scale)), interpolation=cv2.INTER_AREA)
        h, w = bgr.shape[:2]

    # Gentle edge-preserving JPEG deblocking so distant haze doesn't amplify into 8x8 blocks
    clean_bgr = cv2.bilateralFilter(bgr, d=5, sigmaColor=24, sigmaSpace=24)
    img = clean_bgr.astype(np.float32) / 255.0

    # 1. Dark Channel (9x9 min filter reduces coarse patch halos around distant cars)
    min_ch = np.min(img, axis=2)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (9, 9))
    dark = cv2.erode(min_ch, kernel)

    # 2. Atmospheric Light A (top 0.1% brightest pixels in dark channel, capped cleanly)
    num_px = h * w
    top_k = max(1, int(num_px * 0.001))
    flat_dark = dark.ravel()
    flat_img = img.reshape(num_px, 3)
    top_idx = np.argpartition(flat_dark, -top_k)[-top_k:]
    atmo = np.median(flat_img[top_idx], axis=0)
    atmo = np.clip(atmo, 0.35, 0.94)

    # 3. Raw transmission & Smooth Guided Filter refinement (eps=0.02 prevents JPEG block amplification)
    norm_img = img / atmo[None, None, :]
    dark_norm = cv2.erode(np.min(norm_img, axis=2), kernel)
    t_raw = np.clip(1.0 - 0.85 * dark_norm, 0.08, 1.0)

    gray_guide = cv2.cvtColor(clean_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
    t_refined = _fast_guided_filter(gray_guide, t_raw, radius=36, eps=0.02)
    t_refined = np.clip(t_refined, 0.15, 1.0)

    # 4. Recover scene radiance J(x) with safe floor (0.28 prevents headlight/block blowup)
    t_floor = np.maximum(t_refined, 0.28)[:, :, None]
    dehazed = (img - atmo[None, None, :]) / t_floor + atmo[None, None, :]
    dehazed_u8 = np.clip(dehazed * 255.0, 0, 255).astype(np.uint8)

    # Mild blended LAB CLAHE polish (crisp distant cars without mosaic artifacts)
    lab = cv2.cvtColor(dehazed_u8, cv2.COLOR_BGR2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=1.45, tileGridSize=(8, 8))
    l_eq = clahe.apply(l_ch)
    clahe_bgr = cv2.cvtColor(cv2.merge((l_eq, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
    dehazed_final = cv2.addWeighted(dehazed_u8, 0.45, clahe_bgr, 0.55, 0)

    # Subtle sharpening on distant features
    blur_s = cv2.GaussianBlur(dehazed_final, (0, 0), 1.2)
    dehazed_final = cv2.addWeighted(dehazed_final, 1.18, blur_s, -0.18, 0)

    # 5. Colorized Fog Density Heatmap
    fog_density_map = np.clip(1.0 - t_refined, 0.0, 1.0)
    fog_u8 = (fog_density_map * 255.0).astype(np.uint8)
    heatmap_bgr = cv2.applyColorMap(fog_u8, cv2.COLORMAP_INFERNO)
    heatmap_overlay = cv2.addWeighted(bgr, 0.35, heatmap_bgr, 0.65, 0)

    # 6. Road-ROI Visibility Scoring (lower 55% avoids bright-sky bias)
    roi_start = int(h * 0.45)
    roi_t = t_refined[roi_start:, :]
    raw_gray_roi = cv2.cvtColor(bgr[roi_start:, :], cv2.COLOR_BGR2GRAY)

    mean_t = float(np.mean(roi_t))
    horizon_t = float(np.mean(t_refined[roi_start : int(h * 0.68), :]))
    haze_index = float(np.clip(1.0 - mean_t, 0.0, 1.0))

    lap_var = float(cv2.Laplacian(raw_gray_roi, cv2.CV_64F).var())
    contrast_score = min(1.0, math.log1p(lap_var) / 6.5)

    clarity = np.clip(0.65 * mean_t + 0.15 * horizon_t + 0.20 * contrast_score, 0.0, 1.0)
    vis_cv_m = float(20.0 * math.exp(3.68 * clarity))

    # 7. Safety-conservative sensor fusion
    fused_vis_m = vis_cv_m
    fog_prob_weather = None
    if weather_vis_m is not None:
        w_vis = float(weather_vis_m)
        if w_vis < vis_cv_m:
            fused_vis_m = 0.70 * vis_cv_m + 0.30 * w_vis
        elif vis_cv_m < 150.0:
            fused_vis_m = vis_cv_m
        else:
            fused_vis_m = min(vis_cv_m * 1.15, 0.85 * vis_cv_m + 0.15 * min(w_vis, 900.0))

    if humidity_pct is not None and dew_spread_c is not None:
        dew_factor = max(0.0, min(1.0, (4.0 - dew_spread_c) / 4.0))
        rh_factor = max(0.0, min(1.0, (humidity_pct - 65.0) / 35.0))
        fog_prob_weather = round(100.0 * (0.6 * dew_factor + 0.4 * rh_factor), 1)

    fused_vis_m = round(max(15.0, min(900.0, fused_vis_m)), 1)
    safe_speed_kmh, ssd_80_m = compute_safe_speed_kmh(fused_vis_m)
    severity = classify_severity(fused_vis_m)

    # Quantify dehazing clarity restoration on road ROI
    deh_gray_roi = cv2.cvtColor(dehazed_final[roi_start:, :], cv2.COLOR_BGR2GRAY)
    lap_var_deh = float(cv2.Laplacian(deh_gray_roi, cv2.CV_64F).var())
    contrast_gain_pct = round(min(450.0, max(0.0, ((lap_var_deh - lap_var) / max(lap_var, 1.0)) * 100.0)), 1)

    _, raw_png = cv2.imencode(".png", bgr)
    _, dehazed_png = cv2.imencode(".png", dehazed_final)
    _, heatmap_png = cv2.imencode(".png", heatmap_overlay)

    elapsed_ms = round((time.perf_counter() - t0_clock) * 1000.0, 1)

    return {
        "metrics": {
            "visibility_m": fused_vis_m,
            "visual_visibility_m": round(vis_cv_m, 1),
            "haze_density_pct": round(haze_index * 100.0, 1),
            "road_transmission_mean": round(mean_t, 3),
            "road_contrast_score": round(contrast_score, 3),
            "contrast_gain_pct": contrast_gain_pct,
            "safe_speed_kmh": safe_speed_kmh,
            "stopping_dist_at_80kmh_m": ssd_80_m,
            "severity": severity,
            "weather_fog_probability_pct": fog_prob_weather,
            "cv_latency_ms": elapsed_ms,
        },
        "images": {
            "raw_png": raw_png.tobytes(),
            "dehazed_png": dehazed_png.tobytes(),
            "heatmap_png": heatmap_png.tobytes(),
        },
    }


def analyze_fast_frame(image_bytes: bytes) -> Dict[str, Any]:
    """Low-latency OpenCV DCP dehazing for live video / webcam streams (~60-110ms CPU)."""
    import base64

    t0_clock = time.perf_counter()
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None:
        raise ValueError("Could not decode video frame.")

    h, w = bgr.shape[:2]
    if w > 640:
        scale = 640.0 / w
        bgr = cv2.resize(bgr, (640, int(h * scale)), interpolation=cv2.INTER_AREA)
        h, w = bgr.shape[:2]

    img = bgr.astype(np.float32) / 255.0
    min_ch = np.min(img, axis=2)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (7, 7))
    dark = cv2.erode(min_ch, kernel)

    num_px = h * w
    top_k = max(1, int(num_px * 0.002))
    flat_dark = dark.ravel()
    flat_img = img.reshape(num_px, 3)
    top_idx = np.argpartition(flat_dark, -top_k)[-top_k:]
    atmo = np.clip(np.median(flat_img[top_idx], axis=0), 0.35, 0.94)

    norm_img = img / atmo[None, None, :]
    dark_norm = cv2.erode(np.min(norm_img, axis=2), kernel)
    t_raw = np.clip(1.0 - 0.85 * dark_norm, 0.08, 1.0)

    gray_guide = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
    t_refined = np.clip(_fast_guided_filter(gray_guide, t_raw, radius=20, eps=0.02), 0.16, 1.0)

    t_floor = np.maximum(t_refined, 0.28)[:, :, None]
    dehazed = np.clip(((img - atmo[None, None, :]) / t_floor + atmo[None, None, :]) * 255.0, 0, 255).astype(np.uint8)

    lab = cv2.cvtColor(dehazed, cv2.COLOR_BGR2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)
    l_eq = cv2.createCLAHE(clipLimit=1.4, tileGridSize=(8, 8)).apply(l_ch)
    dehazed_final = cv2.addWeighted(dehazed, 0.45, cv2.cvtColor(cv2.merge((l_eq, a_ch, b_ch)), cv2.COLOR_LAB2BGR), 0.55, 0)

    roi_start = int(h * 0.45)
    roi_t = t_refined[roi_start:, :]
    raw_gray_roi = cv2.cvtColor(bgr[roi_start:, :], cv2.COLOR_BGR2GRAY)
    deh_gray_roi = cv2.cvtColor(dehazed_final[roi_start:, :], cv2.COLOR_BGR2GRAY)

    mean_t = float(np.mean(roi_t))
    horizon_t = float(np.mean(t_refined[roi_start : int(h * 0.68), :]))
    haze_index = float(np.clip(1.0 - mean_t, 0.0, 1.0))

    lap_var = float(cv2.Laplacian(raw_gray_roi, cv2.CV_64F).var())
    lap_var_deh = float(cv2.Laplacian(deh_gray_roi, cv2.CV_64F).var())
    contrast_score = min(1.0, math.log1p(lap_var) / 6.5)
    contrast_gain_pct = round(min(450.0, max(0.0, ((lap_var_deh - lap_var) / max(lap_var, 1.0)) * 100.0)), 1)

    clarity = np.clip(0.65 * mean_t + 0.15 * horizon_t + 0.20 * contrast_score, 0.0, 1.0)
    vis_m = round(max(15.0, min(900.0, float(20.0 * math.exp(3.68 * clarity)))), 1)
    safe_speed_kmh, _ = compute_safe_speed_kmh(vis_m)
    severity = classify_severity(vis_m)

    _, enc = cv2.imencode(".jpg", dehazed_final, [int(cv2.IMWRITE_JPEG_QUALITY), 84])
    dehazed_b64 = "data:image/jpeg;base64," + base64.b64encode(enc.tobytes()).decode("ascii")

    return {
        "visibility_m": vis_m,
        "haze_density_pct": round(haze_index * 100.0, 1),
        "safe_speed_kmh": safe_speed_kmh,
        "severity": severity,
        "contrast_gain_pct": contrast_gain_pct,
        "cv_latency_ms": round((time.perf_counter() - t0_clock) * 1000.0, 1),
        "dehazed_data_url": dehazed_b64,
    }
