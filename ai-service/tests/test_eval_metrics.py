import unittest
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.confidence import calculate_confidence_category
from app.core.pricing import estimate_cost_usd
from eval.metrics import evaluate_predictions, format_comparison_markdown, percentile


class TestConfidenceAndPricing(unittest.TestCase):
    def test_confidence_categories(self):
        self.assertEqual(calculate_confidence_category(0.95), "high")
        self.assertEqual(calculate_confidence_category(0.85), "high")
        self.assertEqual(calculate_confidence_category(0.70), "medium")
        self.assertEqual(calculate_confidence_category(0.60), "medium")
        self.assertEqual(calculate_confidence_category(0.45), "low")
        self.assertEqual(calculate_confidence_category(0.39), "rejected")

    def test_estimate_cost_usd(self):
        cost = estimate_cost_usd("gemini-2.5-flash", prompt_tokens=1000, completion_tokens=200)
        # (1000/1e6)*0.30 + (200/1e6)*2.50 = 0.0003 + 0.0005 = 0.0008
        self.assertAlmostEqual(cost, 0.0008, places=6)

        # Unknown model or missing token counts return None (never fabricate)
        self.assertIsNone(estimate_cost_usd("unknown-model-x", 1000, 200))
        self.assertIsNone(estimate_cost_usd("gemini-2.5-flash", None, 200))
        self.assertIsNone(estimate_cost_usd("gemini-2.5-flash", 1000, None))


class TestEvalMetrics(unittest.TestCase):
    def setUp(self):
        self.cases = [
            {
                "id": "c1",
                "ground_truth": {
                    "weight_kg": 74.2,
                    "body_fat_percentage": 18.5,
                    "fat_free_mass_kg": 60.5,
                },
            },
            {
                "id": "c2",
                "ground_truth": {
                    "weight_kg": 68.4,
                    "body_fat_percentage": 29.1,
                    "fat_free_mass_kg": 48.5,
                },
            },
        ]

    def test_percentile_interpolation(self):
        self.assertIsNone(percentile([], 95))
        self.assertEqual(percentile([100.0], 95), 100.0)
        self.assertAlmostEqual(percentile([100.0, 200.0, 300.0, 400.0], 50), 250.0)
        self.assertAlmostEqual(percentile([100.0, 200.0, 300.0, 400.0], 95), 385.0)

    def test_perfect_model_metrics_and_calibration(self):
        preds = {
            "c1": {
                "measurement": {"weight_kg": 74.2, "body_fat_percentage": 18.5, "fat_free_mass_kg": 60.5},
                "confidence": 1.0,
                "latency_ms": 800,
                "estimated_cost_usd": 0.0005,
            },
            "c2": {
                "measurement": {"weight_kg": 68.5, "body_fat_percentage": 29.0, "fat_free_mass_kg": 48.4},
                "confidence": 1.0,
                "latency_ms": 1200,
                "estimated_cost_usd": 0.0007,
            },
        }
        report = evaluate_predictions(self.cases, preds, model_label="gemini:test-a")
        self.assertEqual(report["fields"]["weight_kg"]["accuracy"], 1.0)
        self.assertEqual(report["fields"]["body_fat_percentage"]["accuracy"], 1.0)
        self.assertEqual(report["fields"]["fat_free_mass_kg"]["accuracy"], 1.0)
        self.assertEqual(report["calibration"]["brier_score"], 0.0)
        self.assertEqual(report["calibration"]["ece"], 0.0)
        self.assertEqual(report["latency"]["mean_ms"], 1000.0)
        self.assertAlmostEqual(report["cost"]["mean_usd_per_report"], 0.0006, places=6)

    def test_overconfident_errors_increase_brier_and_ece(self):
        preds = {
            "c1": {
                "measurement": {"weight_kg": 79.0, "body_fat_percentage": 25.0, "fat_free_mass_kg": None},
                "confidence": 0.90,
                "latency_ms": 1500,
                "estimated_cost_usd": 0.001,
            },
            "c2": {
                "measurement": {"weight_kg": 68.4, "body_fat_percentage": 29.1, "fat_free_mass_kg": 48.5},
                "confidence": 0.90,
                "latency_ms": 1100,
                "estimated_cost_usd": 0.001,
            },
        }
        report = evaluate_predictions(self.cases, preds, model_label="gemini:test-b")
        # 3 correct, 3 incorrect (weight err, bf% err, missed ffm) -> 50% observed accuracy at 0.90 conf
        self.assertAlmostEqual(report["calibration"]["ece"], 0.40, places=4)
        self.assertGreater(report["calibration"]["brier_score"], 0.30)

        md = format_comparison_markdown([report])
        self.assertIn("gemini:test-b", md)
        self.assertIn("50.0%", md)

    def test_false_positive_lowers_precision(self):
        cases = [{"id": "c1", "ground_truth": {"weight_kg": 70.0, "skeletal_muscle_mass_kg": None}}]
        preds = {
            "c1": {
                "measurement": {"weight_kg": 70.0, "skeletal_muscle_mass_kg": 30.0},
                "confidence": 0.85,
            }
        }
        report = evaluate_predictions(cases, preds, model_label="mock")
        self.assertEqual(report["fields"]["skeletal_muscle_mass_kg"]["false_positives"], 1)
        self.assertEqual(report["fields"]["skeletal_muscle_mass_kg"]["precision"], 0.0)


if __name__ == "__main__":
    unittest.main()
