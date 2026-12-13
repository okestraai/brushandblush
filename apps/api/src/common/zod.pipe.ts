import { HttpStatus, PipeTransform } from '@nestjs/common';
import type { ZodTypeAny, z } from 'zod';
import { ApiException } from './api-exception';

/** `@Body(new ZodPipe(SignInRequest))` — validates against the shared contract schema. */
export class ZodPipe<S extends ZodTypeAny> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}
  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'validation_failed', 'Some fields need attention', result.error.flatten());
    }
    return result.data;
  }
}
