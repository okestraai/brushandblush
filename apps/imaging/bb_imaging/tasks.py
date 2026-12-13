"""Imaging task handlers. Payload shape = `ImagingJob` in packages/contracts/src/jobs.ts.

M1: every task validates its payload and returns a stub result. M7 (admin-pipeline-engineer) implements
the real work: line-art clean-up, closed-region / line-weight checks, watermarked low-res previews (CAT-5),
per-size masters and vector tracing.
"""
from __future__ import annotations

from typing import Any, Callable, Dict

TASKS = ("clean_lineart", "quality_check", "watermark_preview", "render_master", "vector_trace", "coloured_example")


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

# M7 catalog tasks (admin-pipeline-engineer): bb_imaging/catalog.py. Images travel inline in params.
from .catalog import CATALOG_HANDLERS, TaskError  # noqa: E402

HANDLERS.update(CATALOG_HANDLERS)

# commerce-engineer: print files (FUL-1) and downloads (DIG-2) from the stored SVG master, see print_file.py.
from .print_file import PrintFileError, render_print_file  # noqa: E402

TASKS = TASKS + ("render_print_file",)


def _render_print_file(job: Dict[str, Any]) -> Dict[str, Any]:
    try:
        return render_print_file(job)
    except PrintFileError as exc:
        raise TaskError(str(exc)) from exc


HANDLERS["render_print_file"] = _render_print_file


def handle(data: Dict[str, Any]) -> Dict[str, Any]:
    job = validate(data)
    try:
        return HANDLERS[job["task"]](job)
    except TaskError as exc:
        raise InvalidJob(str(exc)) from exc


# ── custom outlines (PRD §6). Payload = `CustomOutlineJob` in packages/contracts/src/jobs.ts ──
CUSTOM_STEPS = ("scan", "convert")


def handle_custom(data: Dict[str, Any], progress=None) -> Dict[str, Any]:  # noqa: ANN001
    """Custom outlines (custom-outline-engineer): see bb_imaging/custom/handlers.py. Safety scans (MOD-8/9)
    run in the API around these steps; this worker only normalises, measures and converts pixels."""
    from .custom.handlers import InvalidCustomJob, handle as custom_handle

    try:
        return custom_handle(data, progress=progress)
    except InvalidCustomJob as exc:
        raise InvalidJob(str(exc)) from exc
