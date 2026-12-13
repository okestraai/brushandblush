# apps/imaging

Python worker for the `imaging` BullMQ queue (official `bullmq` Python client). Runs in Docker only;
host Python is not required.

- Run: `docker compose up -d imaging`
- Unit tests: `docker compose run --rm imaging python -m unittest bb_imaging.test_tasks`
- Payload contract: `ImagingJob` in `packages/contracts/src/jobs.ts` (mirrored in `bb_imaging/tasks.py`).
