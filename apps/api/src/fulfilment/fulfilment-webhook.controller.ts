import { Controller, Headers, HttpCode, Post, Req, type RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { FulfilmentService } from './fulfilment.service';

/** FUL-3: partner status webhook, HMAC-SHA256 of the raw body in `x-partner-signature`. */
@Controller()
export class FulfilmentWebhookController {
  constructor(private readonly fulfilment: FulfilmentService) {}

  @Post('webhooks/fulfilment')
  @HttpCode(200)
  webhook(@Req() req: RawBodyRequest<Request>, @Headers('x-partner-signature') signature?: string) {
    return this.fulfilment.handleWebhook(req.rawBody, signature);
  }
}
