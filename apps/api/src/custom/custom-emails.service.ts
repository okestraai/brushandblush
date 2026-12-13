import { Inject, Injectable, Logger } from '@nestjs/common';
import { CUSTOM_WEB, type CustomRefusalCode } from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { EMAIL_SENDER, type EmailSender } from '../providers/email/email-sender';
import { PrismaService } from '../prisma/prisma.service';

/** Plain-words refusal copy (custom.md §6). `policy` never names what was detected; `generic` says nothing. */
export const REFUSAL_COPY: Record<CustomRefusalCode, string> = {
  too_small: "This photo is too small to print. Try the original photo rather than a screenshot or a copy from a chat app.",
  no_subject: "We couldn't find a clear subject. Photos in good light with a clear subject work best.",
  blurry: 'It looks a little blurry. Photos in good light with a clear subject work best.',
  too_dark: "It's quite dark. Photos in good light with a clear subject work best.",
  screenshot: 'Screenshots don’t convert well. Use the original photo from your camera roll instead.',
  public_figure: "Photos of famous people, logos, cartoon characters and other people's artwork can't be turned into outlines.",
  logo_or_character: "Photos of famous people, logos, cartoon characters and other people's artwork can't be turned into outlines.",
  artwork: "Photos of famous people, logos, cartoon characters and other people's artwork can't be turned into outlines.",
  policy: "This photo doesn't meet our photo rules, so we haven't converted it. We only make outlines from everyday, non-sexual photos.",
  generic: "We're not able to make an outline from it. If you think that's a mistake, contact us.",
  rate_limited: "You've tried several photos that we couldn't use. You can try again tomorrow, or contact us if you need help.",
};

/**
 * Custom-outline emails (MOD-13 outcome inside one business day; EC-CUS-09 "emailed when service returns").
 * They never contain the photo, the outline or a signed URL: only a link back into the signed-in flow.
 */
@Injectable()
export class CustomEmailsService {
  private readonly log = new Logger(CustomEmailsService.name);

  constructor(
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
  ) {}

  private async send(userId: string, tag: string, subject: string, text: string, meta: Record<string, unknown>): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, disabledAt: true } });
    if (!user || user.disabledAt) return; // never email a frozen account about its upload
    try {
      await this.email.send({ to: user.email, tag, subject, text, meta });
    } catch (e) {
      this.log.error(`email ${tag} failed: ${String(e)}`);
    }
  }

  private link(uploadId: string): string {
    return `${this.env.PUBLIC_URL}${CUSTOM_WEB.upload(uploadId)}`;
  }

  inReview(userId: string, uploadId: string, replyBy: Date): Promise<void> {
    const day = replyBy.toUTCString().slice(0, 16);
    return this.send(
      userId,
      'custom.in_review',
      "We're taking a closer look at your photo",
      `Our system wasn't sure about your photo, so a person on our team will check it. You'll hear from us by ${day}.\n\nOnly trained moderators see photos in review, and every view is logged.\n\n${this.link(uploadId)}`,
      { uploadId, replyBy: replyBy.toISOString() },
    );
  }

  approved(userId: string, uploadId: string): Promise<void> {
    return this.send(userId, 'custom.review_approved', 'Your photo is ready to draw', `Good news: your photo passed our check. Pick a style and see your outline in about a minute.\n\nContinue: ${this.link(uploadId)}`, { uploadId });
  }

  refused(userId: string, uploadId: string, code: CustomRefusalCode): Promise<void> {
    return this.send(userId, 'custom.review_refused', 'About the photo you uploaded', `${REFUSAL_COPY[code]}\n\n${this.env.PUBLIC_URL}${CUSTOM_WEB.guide}`, { uploadId, refusalCode: code });
  }

  outlineReady(userId: string, uploadId: string): Promise<void> {
    return this.send(userId, 'custom.outline_ready', 'Your outline is ready', `Our drawing tool is back and your outline is ready to pick.\n\n${this.link(uploadId)}`, { uploadId });
  }

  outlineFailed(userId: string, uploadId: string): Promise<void> {
    return this.send(userId, 'custom.outline_failed', 'Your outline needs another try', `Our drawing tool is back, but your outline didn't finish. Tap below to try again; it won't use one of your tries.\n\n${this.link(uploadId)}`, { uploadId });
  }
}
