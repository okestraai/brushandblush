import { Global, Logger, Module } from '@nestjs/common';
import { ENV, type Env } from '../config/env.module';
import { SettingsService } from '../settings/settings.service';
import { createLlmClient } from './create-llm-client';
import { LLM_CLIENT, type LlmClient } from './llm-client';

export { createLlmClient };

@Global()
@Module({
  providers: [
    {
      provide: LLM_CLIENT,
      inject: [ENV, SettingsService],
      useFactory: (env: Env, settings: SettingsService): LlmClient => {
        const client = createLlmClient(env, () => settings.get('LLM_MODEL'), { log: (m) => new Logger('LlmClient').warn(m) });
        new Logger('LlmClient').log(`LLM driver: ${client.name}`);
        return client;
      },
    },
  ],
  exports: [LLM_CLIENT],
})
export class LlmModule {}
