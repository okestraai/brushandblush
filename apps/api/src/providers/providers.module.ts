import { Global, Module } from '@nestjs/common';
import { ENV, type Env } from '../config/env.module';
import { DisabledPaymentProvider, MockPaymentProvider, PAYMENT_PROVIDER, type PaymentProvider } from './payment/payment-provider';
import { FULFILMENT_PROVIDER, MockFulfilmentProvider } from './fulfilment/fulfilment-provider';
import { IMAGE_GENERATOR, MockImageGenerator } from './image/image-generator';
import { EMAIL_SENDER, MockEmailSender, SmtpEmailSender, type EmailSender } from './email/email-sender';
import { STORAGE_SERVICE, type StorageService } from './storage/storage-service';
import { LocalStorageService } from './storage/local-storage.service';
import { AzureStorageService } from './storage/azure-storage.service';
import { LocalStorageController } from './storage/local-storage.controller';
import { CONTENT_CLASSIFIER, MockContentClassifier } from './safety/content-classifier';
import { HASH_MATCHER, MockHashMatcher } from './safety/hash-matcher';
import { StripePaymentProvider } from '../checkout/stripe-payment-provider';

/**
 * Every external dependency behind an interface, chosen by env (PRD §12, §15: build against mocks,
 * plug real partners in later without changing order logic). Inject by token, e.g.
 * `@Inject(PAYMENT_PROVIDER) payments: PaymentProvider`.
 */
@Global()
@Module({
  controllers: [LocalStorageController],
  providers: [
    {
      provide: PAYMENT_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env): PaymentProvider => {
        if (env.PAYMENT_DRIVER === 'stripe') {
          // commerce (PAY-1): the only place a Stripe client is built. Keys come from env, never from settings.
          return StripePaymentProvider.fromKeys(env.STRIPE_SECRET_KEY, env.STRIPE_WEBHOOK_SECRET);
        }
        if (env.PAYMENT_DRIVER === 'none') return new DisabledPaymentProvider();
        return new MockPaymentProvider();
      },
    },
    { provide: FULFILMENT_PROVIDER, useClass: MockFulfilmentProvider },
    { provide: IMAGE_GENERATOR, useClass: MockImageGenerator },
    // MOD-8 / MOD-9: real vendors replace these before CUSTOM_OUTLINES_ENABLED is turned on in production.
    { provide: CONTENT_CLASSIFIER, useClass: MockContentClassifier },
    { provide: HASH_MATCHER, useClass: MockHashMatcher },
    {
      provide: EMAIL_SENDER,
      inject: [ENV],
      useFactory: (env: Env): EmailSender =>
        env.EMAIL_DRIVER === 'smtp' ? new SmtpEmailSender(env) : new MockEmailSender(env.NODE_ENV === 'test' ? null : env.MAIL_OUTBOX_DIR, env.EMAIL_FROM),
    },
    {
      provide: STORAGE_SERVICE,
      inject: [ENV],
      useFactory: async (env: Env): Promise<StorageService> => {
        const storage =
          env.STORAGE_DRIVER === 'azure'
            ? new AzureStorageService(env.AZURE_STORAGE_CONNECTION_STRING, env.AZURE_STORAGE_PUBLIC_ENDPOINT)
            : new LocalStorageService(env.STORAGE_LOCAL_DIR, env.STORAGE_SIGNING_SECRET, env.API_PUBLIC_URL);
        await storage.ensureContainers().catch((e: unknown) => console.warn(`storage: could not ensure containers: ${String(e)}`));
        return storage;
      },
    },
  ],
  exports: [PAYMENT_PROVIDER, FULFILMENT_PROVIDER, IMAGE_GENERATOR, EMAIL_SENDER, STORAGE_SERVICE, CONTENT_CLASSIFIER, HASH_MATCHER],
})
export class ProvidersModule {}
