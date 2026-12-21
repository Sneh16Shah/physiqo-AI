# OCR Quality Evaluation & Benchmarking

This directory holds a **lightweight, stdlib-only** evaluation harness for measuring body-composition OCR quality across synthetic or consented, de-identified DEXA / InBody reports.

## Policy (Do Not Claim Before Measuring)
- **No medical-grade claims.** PhysiqO-AI is a fitness tracking tool, not a medical device.
- **No published accuracy numbers** until measured on a consented, de-identified real-world evaluation set with disclosed sample size, dataset split, and model version.
- **Render free-tier friendly.** Live multi-model benchmarking runs offline/locally, never inside the Render web service or on every CI push.

## What Is Measured
1. **Field-level accuracy** (`weight_kg`, `body_fat_percentage`, `fat_free_mass_kg`, `skeletal_muscle_mass_kg`, `body_fat_kg`, `bmi`, `bmr_kcal`): exactness within practical tolerances, MAE, RMSE, precision, and recall.
2. **Confidence calibration**: bucketed reliability (`0.00-0.39`, `0.40-0.59`, `0.60-0.84`, `0.85-1.00`), Brier score, and Expected Calibration Error (ECE).
3. **Model comparison**: side-by-side Markdown/JSON table comparing Gemini models or other providers on the exact same dataset.
4. **Human-review feedback (live app)**: `GET /api/v1/body-composition/ocr-quality` reports per-field correction rate, mean absolute delta, latency (`avg` / `p95`), and estimated cost per report using preserved `original_ai_value` (never hardcoded `user_corrected = true`).
5. **Latency & cost**: end-to-end extraction duration (`ms`) and indicative USD cost estimated from returned token metadata (`None` when unavailable).

## Running Offline (No API Calls)
```bash
cd ai-service
python -m unittest discover -s tests -v
```

## Running a Live Benchmark (Local Only, Uses API Quota)
```bash
cd ai-service
python -m eval.benchmark \
  --dataset path/to/consented_deidentified_dataset.json \
  --providers gemini:gemini-2.5-flash,gemini:gemini-2.0-flash \
  --output eval/reports/latest.json
```

Dataset entries follow `eval/dataset_schema.json`. Do not commit real patient images or PHI to the repository.
