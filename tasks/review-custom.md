# Review: custom photo-to-outline (custom-outline lane) — started

Reviewer: qa-safety-reviewer · Started 2026-12-13 against the uncommitted working tree.
Landed so far: the conversion algorithm `apps/imaging/bb_imaging/custom/converter.py` (and the shared vector code
in `bb_imaging/vector/`, admin-pipeline). Not landed: `apps/api/src/custom/` (upload intake, scans, preview,
regenerate, private designs), moderation upload side, retention jobs, web `custom/` pages.

Pre-existing findings that this lane inherits (from review-M1 / review-M2):

| ID | Sev | Finding | Where |
|----|-----|---------|-------|
| M1-F02 | 1 | Account deletion cascades away frozen (legal-hold) uploads | `uploads.user_id ON DELETE CASCADE` |
| M1-F07 | 2 | `CUSTOM_OUTLINES_ENABLED` is guarded on write only; must read as off in production while vendors are mocks | `SettingsService.get` |
| M2-F01 | 1 | Review photos skip hash matching (shared scan pipeline should serve both uploads and review photos) | `ReviewsService.submit` |
| M2-F04 | 2 | Store-owner staff role can sign custom masters (G-36) | `AssetService.designAssetUrl` |
| M1-F03a | 2 | Deleting a customer with a custom design fails on a CHECK | `designs.owner_user_id SET NULL` vs `designs_custom_has_owner` |

## What QA will attack when the API lands (EC-CUS-01..13, EC-MVP-02/08/09, gate plan §4.2)

1. **Order of operations (MOD-8, MOD-9):** no conversion job is enqueued, and no image is shown to anyone (including
   the uploader's own preview), before both the classifier and the hash matcher return; a matched upload is frozen,
   preserved, reported (MOD-10) and the customer sees a generic error (EC-CUS-06). The worker refuses any job whose
   upload status isn't `accepted` (defence in depth: re-check status in the worker, not only in the API).
2. **Content type from bytes (NFR-7):** polyglots (JPEG+ZIP, SVG with script, HEIC), oversize dimensions
   (decompression bombs), EXIF orientation and GPS stripped from anything stored after intake.
3. **Privacy (C-01..C-03):** customer B / anon / support / content manager cannot read A's upload, variants, design,
   preview or SAS (404 identical to never-existed); signed URLs short and only for `accepted` uploads.
4. **Switch (C-10):** every custom endpoint 404/403 with `CUSTOM_OUTLINES_ENABLED` off; home tile `available:false`.
5. **Rate limits (NFR-6):** uploads and conversions per account and per address; regeneration cap (CUS-5).
6. **Retention (CUS-8, EC-CUS-10, ACC-4):** photo + variants deleted on schedule; print file kept until delivery +
   claim window (30 days default, G-21); frozen uploads never deleted (M1-F02).
7. **Kids photos (EC-CUS-04):** a child in an ordinary family photo is accepted, general rating only (CHECK
   `designs_custom_general_only`); child + nudity always refused (classifier policy test exists).
8. **Logs and jobs (C-09):** job payloads carry IDs only; no SAS, no photo bytes, nothing sent to Together AI.

## Notes on the converter (algorithm only, no privacy surface)
- Pure numpy/scikit-image on an in-memory array; no temp files, no logging of image data: fine.
- Quality checks (`check_line_art`: line width, min region) match the DECISIONS vector rule; EC-CUS-02 (no clear
  subject / blur / dark) refusals still need a pre-conversion check before any job runs.
