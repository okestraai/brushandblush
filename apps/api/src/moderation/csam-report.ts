import { Injectable, Logger } from '@nestjs/common';

/**
 * MOD-10 report hook. In the United States a report goes to NCMEC's CyberTipline; the written procedure is
 * drafted with legal counsel before launch (DECISIONS 2026-12-13, D7). This is the seam: the real implementation
 * files through the vendor/NCMEC API and returns the report reference. It receives references and metadata only,
 * never the image: the evidence stays in the private `uploads` container under legal hold.
 */
export const CSAM_REPORT_HOOK = Symbol('CSAM_REPORT_HOOK');

export interface CsamEvidence {
  caseId: string;
  uploadId: string;
  userId: string;
  /** Where the suspicion came from. */
  source: 'hash_match' | 'classifier' | 'moderator' | 'outline_rescan' | 'review_photo';
  sha256: string;
  storageKey: string;
  matchRef?: string;
  detectedAt: string;
  uploaderIp?: string | null;
}

export interface CsamReportResult {
  status: 'queued_for_counsel' | 'filed';
  reference: string;
}

export interface CsamReportHook {
  readonly name: string;
  file(evidence: CsamEvidence): Promise<CsamReportResult>;
}

/** Dev/test hook: records the evidence package and files nothing. */
@Injectable()
export class MockCsamReportHook implements CsamReportHook {
  readonly name = 'mock';
  readonly filed: CsamEvidence[] = [];
  private readonly log = new Logger('CsamReportHook');

  async file(evidence: CsamEvidence): Promise<CsamReportResult> {
    this.filed.push(evidence);
    this.log.warn(`[MOD-10] legal hold case ${evidence.caseId} queued for the reporting procedure (mock; nothing filed)`);
    return { status: 'queued_for_counsel', reference: `mock-report-${evidence.caseId}` };
  }
}
