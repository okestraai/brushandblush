import { HttpException, HttpStatus } from '@nestjs/common';

/** Throw this for every expected error so the body always matches the `ApiError` contract. */
export class ApiException extends HttpException {
  constructor(status: HttpStatus, public readonly code: string, message: string, public readonly details?: unknown) {
    super({ statusCode: status, code, message, details }, status);
  }
}
