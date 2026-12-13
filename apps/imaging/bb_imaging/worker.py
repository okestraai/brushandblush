"""BullMQ consumer for the `imaging` queue, using the official BullMQ Python client so jobs enqueued
by the Node API (QueueService.enqueue('imaging', ...)) are consumed here unchanged."""
from __future__ import annotations

import asyncio
import os
import signal

from bullmq import Worker

from .tasks import InvalidJob, handle, handle_custom

QUEUE = "imaging"
CUSTOM_QUEUE = "custom-outlines"


async def process(job, job_token):  # noqa: ANN001 - signature defined by bullmq
    try:
        # CPU-bound: run off the event loop so BullMQ can keep renewing the job lock.
        result = await asyncio.to_thread(handle, job.data)
    except InvalidJob as exc:
        # Bad payloads are a producer bug; fail the job without retry noise.
        print(f"[imaging] job {job.id} invalid: {exc}", flush=True)
        raise
    print(f"[imaging] job {job.id} {result['task']} -> {result['status']}", flush=True)
    return result


async def process_custom(job, job_token):  # noqa: ANN001
    # CPU-bound conversion runs in a thread; progress (CUS-6) is posted back onto the event loop.
    loop = asyncio.get_running_loop()

    def progress(pct: int) -> None:
        asyncio.run_coroutine_threadsafe(job.updateProgress(pct), loop)

    try:
        result = await asyncio.to_thread(handle_custom, job.data, progress)
    except InvalidJob as exc:
        print(f"[imaging] custom job {job.id} invalid: {exc}", flush=True)
        raise
    print(f"[imaging] custom job {job.id} {result['step']} -> {result['status']}", flush=True)
    return result


async def main() -> None:
    redis_url = os.environ.get("REDIS_URL", "redis://localhost:6390/0")
    workers = [
        Worker(QUEUE, process, {"connection": redis_url, "concurrency": 2}),
        Worker(CUSTOM_QUEUE, process_custom, {"connection": redis_url, "concurrency": 1}),
    ]
    print(f"[imaging] consuming queues '{QUEUE}', '{CUSTOM_QUEUE}' on {redis_url.split('@')[-1]}", flush=True)

    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:  # Windows
            pass
    await stop.wait()
    for w in workers:
        await w.close()


if __name__ == "__main__":
    asyncio.run(main())
