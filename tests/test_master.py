import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from server import ApiError, ResumeApp


class MasterTests(unittest.TestCase):
    def setUp(self):
        output = tempfile.TemporaryDirectory()
        self.addCleanup(output.cleanup)
        with patch("server.FontCatalog.start"):
            self.app = ResumeApp(Path(output.name))
        self.master = {"sections": [{"title": "Projects", "entries": [{"hidden": True}]}]}

    def test_master_is_separate_from_autosaved_resume(self):
        self.assertEqual(self.app.load_master(), {"resume": None})
        self.app.save_resume(self.master, master=True)
        copy = {"sections": []}
        self.app.save_resume(copy)
        self.assertEqual(self.app.load_resume()["resume"], copy)
        self.assertEqual(self.app.load_master()["resume"], self.master)
        with self.assertRaises(ApiError) as error:
            self.app.save_resume(copy, master=True)
        self.assertEqual(error.exception.status, 409)
        self.assertEqual(self.app.load_master()["resume"], self.master)
        self.app.save_resume(copy, master=True, overwrite=True)
        self.assertEqual(self.app.load_master()["resume"], copy)

    def test_invalid_master_does_not_fall_back_to_sample_or_get_replaced(self):
        self.app.master_path.write_text("invalid")
        with self.assertRaises(ApiError):
            self.app.load_master()
        with self.assertRaises(ApiError):
            self.app.save_resume(self.master, master=True)
        self.assertEqual(self.app.master_path.read_text(), "invalid")
