"""Run inside the container: docker compose run --rm imaging python -m unittest bb_imaging.test_tasks"""
import unittest

from .tasks import InvalidJob, handle, handle_custom


class TasksTest(unittest.TestCase):
    def test_catalog_task_without_image_is_invalid(self):
        # M7: catalog tasks are real now; a payload without the inline image is a producer bug.
        with self.assertRaises(InvalidJob):
            handle({"task": "quality_check", "sourceKey": "inline", "container": "masters"})

    def test_rejects_unknown_task(self):
        with self.assertRaises(InvalidJob):
            handle({"task": "delete_everything", "sourceKey": "x", "container": "masters"})

    def test_requires_source(self):
        with self.assertRaises(InvalidJob):
            handle({"task": "quality_check", "container": "masters"})


    def test_custom_rejects_bad_payloads(self):
        # Real behaviour is covered in bb_imaging.custom.test_custom.
        with self.assertRaises(InvalidJob):
            handle_custom({"step": "scan", "uploadId": "u1"})  # no params
        with self.assertRaises(InvalidJob):
            handle_custom({"step": "convert"})


if __name__ == "__main__":
    unittest.main()
