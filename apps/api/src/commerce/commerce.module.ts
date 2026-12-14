import { Module } from '@nestjs/common';
import type { Env } from '@bb/config';
import { ENV } from '../config/env.module';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../providers/payment/payment-provider';
import { PricingService } from '../pricing/pricing.service';
import { PricingController } from '../pricing/pricing.controller';
import { CartService } from '../cart/cart.service';
import { CartController } from '../cart/cart.controller';
import { CheckoutService, TAX_CALCULATOR } from '../checkout/checkout.service';
import { CheckoutController } from '../checkout/checkout.controller';
import { PaymentWebhookService } from '../checkout/payment-webhook.service';
import { StripePaymentProvider } from '../checkout/stripe-payment-provider';
import { StripeTaxCalculator, TableTaxCalculator, type TaxCalculator } from '../checkout/tax';
import { JobsService } from '../orders/jobs.service';
import { EmailService } from '../orders/email.service';
import { OrderStateService } from '../orders/order-state.service';
import { OrdersService } from '../orders/orders.service';
import { OrdersController } from '../orders/orders.controller';
import { DownloadsService } from '../downloads/downloads.service';
import { DownloadsController } from '../downloads/downloads.controller';
import { PrintFilesService } from '../fulfilment/print-files.service';
import { FulfilmentService } from '../fulfilment/fulfilment.service';
import { JobRunner } from '../fulfilment/job-runner.service';
import { InternalJobsController } from '../fulfilment/internal-jobs.controller';
import { FulfilmentWebhookController } from '../fulfilment/fulfilment-webhook.controller';
import { CatalogModule } from '../catalog/catalog.module';
import { KitsService } from '../kits/kits.service';
import { KitsController } from '../kits/kits.controller';

/** commerce-engineer lane: pricing, cart, checkout, orders, downloads, fulfilment (M3, M4, M8). */
@Module({
  imports: [CatalogModule],
  controllers: [KitsController, PricingController, CartController, CheckoutController, OrdersController, DownloadsController, InternalJobsController, FulfilmentWebhookController],
  providers: [
    PricingService,
    KitsService,
    CartService,
    CheckoutService,
    PaymentWebhookService,
    JobsService,
    EmailService,
    OrderStateService,
    OrdersService,
    DownloadsService,
    PrintFilesService,
    FulfilmentService,
    JobRunner,
    {
      provide: TAX_CALCULATOR,
      inject: [PAYMENT_PROVIDER, ENV],
      useFactory: (payments: PaymentProvider, env: Env): TaxCalculator =>
        payments instanceof StripePaymentProvider && env.STRIPE_TAX_ENABLED ? new StripeTaxCalculator(payments.client) : new TableTaxCalculator(),
    },
  ],
  exports: [PricingService, KitsService, CartService, OrdersService, OrderStateService, EmailService, JobsService, PrintFilesService],
})
export class CommerceModule {}
