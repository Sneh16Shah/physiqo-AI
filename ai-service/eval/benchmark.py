"""CLI harness for benchmarking OCR extraction models on the same dataset.

Modes:
  1. Offline (zero API calls, deterministic):
       python -m eval.benchmark --dataset eval/synthetic_dataset.json --predictions eval/sample_preds.json
  2. Live provider comparison (run locally with API keys; do NOT run in CI):
       python -m eval.benchmark --dataset path/to/consented_dataset.json --providers gemini:gemini-2.5-flash,gemini:gemini-2.0-flash
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eval.metrics import evaluate_predictions, format_comparison_markdown


def _load_json(path: str) -> Any:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _build_provider(provider_spec: str):
    """Instantiate provider from 'provider:model' spec."""
    if ":" in provider_spec:
        provider_name, model_name = provider_spec.split(":", 1)
    else:
        provider_name, model_name = provider_spec, ""

    pname = provider_name.strip().lower()
    if pname == "gemini":
        from app.core.gemini_provider import GeminiProvider
        return GeminiProvider(), model_name.strip() or "gemini-2.5-flash", "gemini"
    if pname == "openai":
        from app.core.openai_provider import OpenAIProvider
        return OpenAIProvider(), model_name.strip() or "gpt-4o-mini", "openai"
    if pname == "nvidia":
        from app.core.nvidia_provider import NvidiaProvider
        return NvidiaProvider(), model_name.strip(), "nvidia"
    raise ValueError(f"Unsupported provider spec: {provider_spec}")


async def _run_live_provider(dataset: dict[str, Any], provider_spec: str) -> dict[str, Any]:
    from app.pipelines.ocr.body_comp import BodyCompOCRPipeline
    from app.pipelines.ocr.deriver import derive_missing_metrics

    provider, model_name, provider_name = _build_provider(provider_spec)
    pipeline = BodyCompOCRPipeline(
        provider=provider,
        model_name=model_name,
        provider_name=provider_name,
    )

    predictions: dict[str, dict[str, Any]] = {}
    for case in dataset.get("cases", []):
        img_path = case.get("image_path")
        if not img_path:
            continue
        image_bytes = Path(img_path).read_bytes()
        result = await pipeline.extract(image_bytes)
        measurement_dict: dict[str, Any] = {}
        if result.data and result.data.measurement:
            derive_missing_metrics(result.data.measurement, height_cm=case.get("height_cm"))
            measurement_dict = result.data.measurement.model_dump()
        tel = result.telemetry or {}
        predictions[case["id"]] = {
            "measurement": measurement_dict,
            "confidence": result.confidence_score,
            "latency_ms": tel.get("latencyMs"),
            "estimated_cost_usd": tel.get("estimatedCostUsd"),
        }

    return evaluate_predictions(
        cases=dataset.get("cases", []),
        predictions_by_id=predictions,
        model_label=f"{provider_name}:{model_name}",
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="PhysiqO OCR evaluation & model benchmark harness")
    parser.add_argument("--dataset", required=True, help="Path to evaluation dataset JSON")
    parser.add_argument("--predictions", help="Offline predictions JSON mapping model -> {case_id: prediction}")
    parser.add_argument("--providers", help="Comma-separated provider:model specs for live runs (local only)")
    parser.add_argument("--output", help="Optional path to write JSON benchmark report")
    args = parser.parse_args()

    dataset = _load_json(args.dataset)
    cases = dataset.get("cases", [])
    reports: list[dict[str, Any]] = []

    if args.predictions:
        preds_bundle = _load_json(args.predictions)
        for model_label, preds_by_id in preds_bundle.items():
            reports.append(evaluate_predictions(cases, preds_by_id, model_label=model_label))
    elif args.providers:
        for spec in [s.strip() for s in args.providers.split(",") if s.strip()]:
            reports.append(asyncio.run(_run_live_provider(dataset, spec)))
    else:
        parser.error("Provide either --predictions (offline) or --providers (live local benchmark)")

    print(format_comparison_markdown(reports))
    print()
    print(reports[0]["disclaimer"] if reports else "")

    if args.output:
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps({
            "dataset_name": dataset.get("dataset_name"),
            "synthetic": dataset.get("synthetic"),
            "reports": reports,
        }, indent=2), encoding="utf-8")
        print(f"Wrote benchmark report to {out_path}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
