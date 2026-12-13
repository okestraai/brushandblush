"""Run inside the container: docker compose run --rm imaging python -m unittest bb_imaging.test_tasks"""
import unittest

from .tasks import InvalidJob, handle, handle_custom


class TasksTest(unittest.TestCase):
    def test_valid_job_returns_stub(self):
        out = handle({"task": "quality_check", "sourceKey": "designs/x/master.svg", "container": "masters"})
        self.assertEqual(out["status"], "stub")
        self.assertEqual(out["task"], "quality_check")

    def test_rejects_unknown_task(self):
        with self.assertRaises(InvalidJob):
            handle({"task": "delete_everything", "sourceKey": "x", "container": "masters"})

    def test_requires_source(self):
        with self.assertRaises(InvalidJob):
            handle({"task": "quality_check", "container": "masters"})


    def test_custom_scan_stub(self):
        self.assertEqual(handle_custom({"step": "scan", "uploadId": "u1"})["status"], "stub")
        with self.assertRaises(InvalidJob):
            handle_custom({"step": "convert"})


if __name__ == "__main__":
    unittest.main()
