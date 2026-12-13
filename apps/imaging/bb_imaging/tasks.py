"""Imaging task handlers. Payload shape = `ImagingJob` in packages/contracts/src/jobs.ts.

M1: every task validates its payload and returns a stub result. M7 (admin-pipeline-engineer) implements
the real work: line-art clean-up, closed-region / line-weight checks, watermarked low-res previews (CAT-5),
per-size masters and vector tracing.
"""
from __future__ import annotations

from typing import Any, Callable, Dict

TASKS = ("clean_lineart", "quality_check", "watermark_preview", "render_master", "vector_trace")


class InvalidJob(ValueError):
    pass


def validate(data: Dict[str, Any]) -> Dict[str, Any]:
    """Mirror of the zod `ImagingJob` schema (keep in sync with packages/contracts/src/jobs.ts)."""
    if not isinstance(data, dict):
        raise InvalidJob("payload must be an object")
    task = data.get("task")
    if task not in TASKS:
        raise InvalidJob(f"unknown task {task!r}")
    for field in ("sourceKey", "container"):
        if not isinstance(data.get(field), str) or not data[field]:
            raise InvalidJob(f"{field} is required")
    data.setdefault("params", {})
    return data


def _stub(job: Dict[str, Any]) -> Dict[str, Any]:
    return {"status": "stub", "task": job["task"], "sourceKey": job["sourceKey"], "designId": job.get("designId")}


HANDLERS: Dict[str, Callable[[Dict[str, Any]], Dict[str, Any]]] = {task: _stub for task in TASKS}


def handle(data: Dict[str, Any]) -> Dict[str, Any]:
    job = validate(data)
    return HANDLERS[job["task"]](job)


# ── custom outlines (PRD §6). Payload = `CustomOutlineJob` in packages/contracts/src/jobs.ts ──
CUSTOM_STEPS = ("scan", "convert")


def handle_custom(data: Dict[str, Any]) -> Dict[str, Any]:
    """M1 stub. custom-outline-engineer implements: scan = HashMatcher then ContentClassifier (via the API's
    provider interfaces, MOD-8/9) BEFORE any conversion; convert = photo -> outline variants."""
    if not isinstance(data, dict) or data.get("step") not in CUSTOM_STEPS:
        raise InvalidJob(f"unknown step {data.get('step') if isinstance(data, dict) else data!r}")
    if not isinstance(data.get("uploadId"), str) or not data["uploadId"]:
        raise InvalidJob("uploadId is required")
    return {"status": "stub", "step": data["step"], "uploadId": data["uploadId"]}
