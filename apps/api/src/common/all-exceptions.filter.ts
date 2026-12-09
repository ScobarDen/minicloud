// Глобальный фильтр исключений: единственное место, которое превращает любую
// брошенную ошибку в обёртку ApiError из @minicloud/contracts. Регистрируется
// в configure-app.ts. Клиентам не приходится гадать о форме ошибки, откуда бы
// она ни пришла: из class-validator, guard, машины состояний или бага.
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
    // Нарушено доменное правило: машина состояний сказала "нет". 409 Conflict
    // означает "запрос корректен, но не в текущем состоянии ресурса".
    if (exception instanceof InvalidStatusTransitionError) {
      return { statusCode: HttpStatus.CONFLICT, error: 'Conflict', message: exception.message };
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        return { statusCode, error: exception.name, message: res };
      }
      // ValidationPipe кладёт в `message` массив сообщений по каждому полю.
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
