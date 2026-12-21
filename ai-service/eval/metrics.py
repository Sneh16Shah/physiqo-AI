"""Pure-stdlib OCR evaluation, confidence calibration, and model comparison metrics.

Zero external ML dependencies so it runs cleanly in CI and on constrained
environments (such as Render free tier) with negligible memory footprint.

IMPORTANT: Metrics produced by this module must ONLY be quoted alongside their
sample size, dataset provenance (synthetic vs consented de-identified real scans),
and model version. Do NOT present synthetic results as medical-grade accuracy.
"""

from __future__ import annotations

import math
from typing import Any, Optional

# Default practical tolerances for field-level exactness checks.
DEFAULT_FIELD_TOLERANCES: dict[str, float] = {
    "weight_kg": 0.2,
    "body_fat_percentage": 0.5,
    "fat_free_mass_kg": 0.3,
    "skeletal_muscle_mass_kg": 0.3,
    "body_fat_kg": 0.3,
    "bmi": 0.2,
    "bmr_kcal": 25.0,
}

CORE_FIELDS: tuple[str, ...] = (
    "weight_kg",
    "body_fat_percentage",
    "fat_free_mass_kg",
    "skeletal_muscle_mass_kg",
    "body_fat_kg",
    "bmi",
    "bmr_kcal",
)

CONFIDENCE_BUCKETS: tuple[tuple[str, float, float], ...] = (
    ("0.00-0.39", 0.0, 0.40),
    ("0.40-0.59", 0.40, 0.60),
    ("0.60-0.84", 0.60, 0.85),
    ("0.85-1.00", 0.85, 1.01),
)


def percentile(values: list[float], p: float) -> Optional[float]:
    """Linear-interpolated percentile (p in [0, 100])."""
    if not values:
        return None
    s = sorted(values)
    if len(s) == 1:
        return float(s[0])
    rank = (p / 100.0) * (len(s) - 1)
    lo = math.floor(rank)
    hi = math.ceil(rank)
    if lo == hi:
        return float(s[lo])
    frac = rank - lo
    return float(s[lo] + frac * (s[hi] - s[lo]))


def evaluate_predictions(
    cases: list[dict[str, Any]],
    predictions_by_id: dict[str, dict[str, Any]],
    model_label: str,
    tolerances: Optional[dict[str, float]] = None,
    fields: tuple[str, ...] = CORE_FIELDS,
) -> dict[str, Any]:
    """Evaluate a model's predictions against ground truth cases.

    Each entry in predictions_by_id should have the shape:
        {
            "measurement": {"weight_kg": 74.2, ...},
            "confidence": 0.91,
            "latency_ms": 1234,         # optional
            "estimated_cost_usd": 0.001 # optional
        }
    """
    tols = tolerances if tolerances is not None else DEFAULT_FIELD_TOLERANCES

    field_metrics: dict[str, dict[str, Any]] = {}
    all_conf_pairs: list[tuple[float, int]] = []  # (confidence, is_correct_0_or_1)
    latencies: list[float] = []
    costs: list[float] = []

    for case in cases:
        cid = case["id"]
        pred = predictions_by_id.get(cid)
        if not pred:
            continue
        if isinstance(pred.get("latency_ms"), (int, float)):
            latencies.append(float(pred["latency_ms"]))
        if isinstance(pred.get("estimated_cost_usd"), (int, float)):
            costs.append(float(pred["estimated_cost_usd"]))

    for field in fields:
        tol = tols.get(field, 0.2)
        gt_present = 0
        pred_present = 0
        true_positives = 0
        false_positives = 0
        correct_within_tol = 0
        abs_errors: list[float] = []
        sq_errors: list[float] = []

        for case in cases:
            cid = case["id"]
            gt_val = (case.get("ground_truth") or {}).get(field)
            pred = predictions_by_id.get(cid) or {}
            pred_val = (pred.get("measurement") or {}).get(field)
            conf = float(pred.get("confidence", 0.0) or 0.0)
            conf = max(0.0, min(1.0, conf))

            if gt_val is not None:
                gt_present += 1
                if pred_val is not None:
                    pred_present += 1
                    true_positives += 1
                    err = abs(float(pred_val) - float(gt_val))
                    abs_errors.append(err)
                    sq_errors.append(err * err)
                    is_ok = 1 if err <= tol else 0
                    if is_ok:
                        correct_within_tol += 1
                    all_conf_pairs.append((conf, is_ok))
                else:
                    # Missed a ground-truth field counts as incorrect for calibration.
                    all_conf_pairs.append((conf, 0))
            elif pred_val is not None:
                pred_present += 1
                false_positives += 1

        accuracy = (correct_within_tol / gt_present) if gt_present > 0 else None
        recall = (true_positives / gt_present) if gt_present > 0 else None
        precision = (true_positives / (true_positives + false_positives)) if (true_positives + false_positives) > 0 else None
        mae = (sum(abs_errors) / len(abs_errors)) if abs_errors else None
        rmse = math.sqrt(sum(sq_errors) / len(sq_errors)) if sq_errors else None

        field_metrics[field] = {
            "tolerance": tol,
            "ground_truth_count": gt_present,
            "predicted_count": pred_present,
            "correct_within_tolerance": correct_within_tol,
            "false_positives": false_positives,
            "accuracy": round(accuracy, 4) if accuracy is not None else None,
            "precision": round(precision, 4) if precision is not None else None,
            "recall": round(recall, 4) if recall is not None else None,
            "mae": round(mae, 4) if mae is not None else None,
            "rmse": round(rmse, 4) if rmse is not None else None,
        }

    # Confidence calibration: Brier score, ECE, and per-bucket reliability
    brier_score: Optional[float] = None
    ece: Optional[float] = None
    calibration_buckets: list[dict[str, Any]] = []

    if all_conf_pairs:
        n_total = len(all_conf_pairs)
        brier_score = round(sum((c - y) ** 2 for c, y in all_conf_pairs) / n_total, 4)
        ece_acc = 0.0
        for label, lo, hi in CONFIDENCE_BUCKETS:
            bucket_items = [(c, y) for c, y in all_conf_pairs if lo <= c < hi]
            if not bucket_items:
                calibration_buckets.append({
                    "bucket": label,
                    "count": 0,
                    "avg_confidence": None,
                    "observed_accuracy": None,
                    "calibration_gap": None,
                })
                continue
            avg_c = sum(c for c, _ in bucket_items) / len(bucket_items)
            obs_acc = sum(y for _, y in bucket_items) / len(bucket_items)
            gap = avg_c - obs_acc
            ece_acc += (len(bucket_items) / n_total) * abs(gap)
            calibration_buckets.append({
                "bucket": label,
                "count": len(bucket_items),
                "avg_confidence": round(avg_c, 4),
                "observed_accuracy": round(obs_acc, 4),
                "calibration_gap": round(gap, 4),
            })
        ece = round(ece_acc, 4)

    latency_summary = {
        "samples": len(latencies),
        "mean_ms": round(sum(latencies) / len(latencies), 1) if latencies else None,
        "p50_ms": round(percentile(latencies, 50) or 0.0, 1) if latencies else None,
        "p95_ms": round(percentile(latencies, 95) or 0.0, 1) if latencies else None,
    }
    cost_summary = {
        "samples": len(costs),
        "total_usd": round(sum(costs), 6) if costs else None,
        "mean_usd_per_report": round(sum(costs) / len(costs), 6) if costs else None,
    }

    return {
        "model": model_label,
        "total_cases": len(cases),
        "evaluated_cases": sum(1 for c in cases if c["id"] in predictions_by_id),
        "fields": field_metrics,
        "calibration": {
            "total_field_observations": len(all_conf_pairs),
            "brier_score": brier_score,
            "ece": ece,
            "buckets": calibration_buckets,
        },
        "latency": latency_summary,
        "cost": cost_summary,
        "disclaimer": (
            "Benchmark output only. Do not claim medical-grade accuracy or publish performance numbers "
            "without a sufficiently large, consented, de-identified real-world evaluation set."
        ),
    }


def format_comparison_markdown(reports: list[dict[str, Any]]) -> str:
    """Render a side-by-side Markdown comparison table across models."""
    lines = [
        "| Model | Weight Acc | BF% Acc | Lean Mass Acc | Brier | ECE | p95 Latency (ms) | Mean Cost (USD) |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]

    def _pct(val: Optional[float]) -> str:
        return "n/a" if val is None else f"{val * 100:.1f}%"

    def _num(val: Optional[float], fmt: str = ".4f") -> str:
        return "n/a" if val is None else format(val, fmt)

    for r in reports:
        f = r["fields"]
        cal = r["calibration"]
        lat = r["latency"]
        cost = r["cost"]
        lines.append(
            f"| {r['model']} "
            f"| {_pct(f.get('weight_kg', {}).get('accuracy'))} "
            f"| {_pct(f.get('body_fat_percentage', {}).get('accuracy'))} "
            f"| {_pct(f.get('fat_free_mass_kg', {}).get('accuracy'))} "
            f"| {_num(cal.get('brier_score'))} "
            f"| {_num(cal.get('ece'))} "
            f"| {_num(lat.get('p95_ms'), '.1f')} "
            f"| {_num(cost.get('mean_usd_per_report'), '.6f')} |"
        )
    return "\n".join(lines)
