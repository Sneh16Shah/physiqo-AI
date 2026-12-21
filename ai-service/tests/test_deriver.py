import unittest
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

try:
    from app.pipelines.ocr.deriver import derive_missing_metrics, get_missing_mandatory
    from app.schemas.ocr import BodyCompositionMeasurementExtracted
    HAS_PYDANTIC = True
except ImportError:
    HAS_PYDANTIC = False


@unittest.skipUnless(HAS_PYDANTIC, "pydantic not installed in this Python environment")
class TestBodyCompDeriver(unittest.TestCase):
    def test_derives_core_metrics_from_weight_bf_and_height(self):
        m = BodyCompositionMeasurementExtracted(
            weight_kg=74.2,
            body_fat_percentage=18.5,
            skeletal_muscle_mass_kg=34.1,
        )
        derived = derive_missing_metrics(m, height_cm=175.0)
        self.assertIn("body_fat_kg", derived)
        self.assertIn("fat_free_mass_kg", derived)
        self.assertIn("bmi", derived)
        self.assertIn("bmr_kcal", derived)
        self.assertAlmostEqual(m.body_fat_kg, 13.73, places=2)
        self.assertAlmostEqual(m.fat_free_mass_kg, 60.47, places=2)
        self.assertAlmostEqual(m.bmi, 24.2, places=1)
        self.assertEqual(get_missing_mandatory(m), [])

    def test_preserves_already_extracted_values(self):
        m = BodyCompositionMeasurementExtracted(
            weight_kg=80.0,
            body_fat_percentage=20.0,
            body_fat_kg=16.5,  # explicitly extracted, must NOT be overwritten
            fat_free_mass_kg=63.5,
            bmi=25.0,
            skeletal_muscle_mass_kg=35.0,
        )
        derived = derive_missing_metrics(m, height_cm=175.0)
        self.assertNotIn("body_fat_kg", derived)
        self.assertNotIn("bmi", derived)
        self.assertEqual(m.body_fat_kg, 16.5)
        self.assertEqual(m.bmi, 25.0)

    def test_cross_derives_bf_percentage_from_fat_mass(self):
        m = BodyCompositionMeasurementExtracted(
            weight_kg=100.0,
            body_fat_kg=22.0,
            skeletal_muscle_mass_kg=40.0,
        )
        derived = derive_missing_metrics(m)
        self.assertIn("body_fat_percentage", derived)
        self.assertAlmostEqual(m.body_fat_percentage, 22.0, places=1)
        self.assertEqual(get_missing_mandatory(m), [])

    def test_reports_missing_mandatory_fields(self):
        m = BodyCompositionMeasurementExtracted(weight_kg=70.0)
        missing = get_missing_mandatory(m)
        self.assertIn("skeletal_muscle_mass_kg", missing)
        self.assertIn("body_fat_kg_or_percentage", missing)

    def test_handles_zero_weight_safely(self):
        m = BodyCompositionMeasurementExtracted(weight_kg=0.0, body_fat_kg=10.0)
        derived = derive_missing_metrics(m, height_cm=170.0)
        self.assertNotIn("body_fat_percentage", derived)
        self.assertIsNone(m.body_fat_percentage)


if __name__ == "__main__":
    unittest.main()
