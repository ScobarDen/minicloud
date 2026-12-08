// Global exception filter: the single place that turns any thrown error into
// the ApiError envelope from @minicloud/contracts. Registered in
// configure-app.ts. Clients never have to guess the error shape, whether the
// error came from class-validator, a guard, the state machine or a bug.
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { InvalidStatusTransitionError, type ApiError } from '@minicloud/contracts';
import type { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const body: ApiError = {
      ...this.describe(exception),
      path: request.url,
      timestamp: new Date().toISOString(),
    };

    if (body.statusCode >= 500) {
      this.logger.error(exception instanceof Error ? exception.stack : exception);
    }
    response.status(body.statusCode).json(body);
  }

  private describe(
    exception: unknown,
  ): Pick<ApiError, 'statusCode' | 'error' | 'message' | 'details'> {
    // Domain rule broken: the state machine said "no". 409 Conflict means
    // "the request is valid, but not in the resource's current state".
    if (exception instanceof InvalidStatusTransitionError) {
      return { statusCode: HttpStatus.CONFLICT, error: 'Conflict', message: exception.message };
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        return { statusCode, error: exception.name, message: res };
      }
      // ValidationPipe puts an array of per-field messages into `message`.
      const { message, error } = res as { message?: string | string[]; error?: string };
      if (Array.isArray(message)) {
        return {
          statusCode,
          error: error ?? 'Bad Request',
          message: 'Validation failed',
          details: message,
        };
      }
      return { statusCode, error: error ?? exception.name, message: message ?? exception.message };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Something went wrong',
    };
  }
}
