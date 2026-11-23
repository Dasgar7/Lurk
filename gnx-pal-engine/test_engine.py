import unittest
from app import dimensions, promptcraft


class GnxPalEngineTests(unittest.TestCase):
    def test_portrait_dimensions(self):
        width, height = dimensions("4:5", "high")
        self.assertLess(width, height)
        self.assertEqual(width % 16, 0)
        self.assertEqual(height % 16, 0)

    def test_landscape_dimensions(self):
        width, height = dimensions("16:9", "standard")
        self.assertGreater(width, height)
        self.assertEqual(width % 16, 0)
        self.assertEqual(height % 16, 0)

    def test_promptcraft_preserves_subject(self):
        result = promptcraft("emerald forest beside a quiet lake")
        self.assertTrue(result.startswith("emerald forest beside a quiet lake"))
        self.assertIn("intentional lighting", result)

    def test_promptcraft_rejects_empty_prompt(self):
        from fastapi import HTTPException
        with self.assertRaises(HTTPException):
            promptcraft("   ")


if __name__ == "__main__":
    unittest.main()
