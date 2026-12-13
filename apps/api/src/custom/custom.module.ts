import { Module } from '@nestjs/common';
import { CSAM_REPORT_HOOK, MockCsamReportHook } from '../moderation/csam-report';
import { ImageSafetyService } from '../moderation/image-safety.service';
import { LegalHoldService } from '../moderation/legal-hold.service';
import { UploadModerationController } from '../moderation/upload-moderation.controller';
import { UploadModerationService } from '../moderation/upload-moderation.service';
import { CustomController } from './custom.controller';
import { CustomEmailsService } from './custom-emails.service';
import { CustomLimitsService } from './custom-limits.service';
import { CustomPipelineService } from './custom-pipeline.service';
import { CustomQueueService } from './custom-queue.service';
import { CustomRetentionService } from './custom-retention.service';
import { CustomService } from './custom.service';

/**
 * Custom outlines (PRD §6) and the upload side of moderation (MOD-9..MOD-14, ADM-8).
 * CUS-9: nothing here imports the image-generation or LLM providers; customer photos never leave our own storage and worker
 * (guarded by test/custom-privacy.e2e.test.ts). The CSAM report hook is a mock until the vendor is chosen (D7).
 * ImageSafetyService and LegalHoldService are exported for review photos (QA M2-F01).
 */
@Module({
  controllers: [CustomController, UploadModerationController],
  providers: [
    { provide: CSAM_REPORT_HOOK, useClass: MockCsamReportHook },
    ImageSafetyService,
    LegalHoldService,
    CustomLimitsService,
    CustomEmailsService,
    CustomQueueService,
    CustomPipelineService,
    CustomService,
    CustomRetentionService,
    UploadModerationService,
  ],
  exports: [ImageSafetyService, LegalHoldService, CustomService],
})
export class CustomModule {}
