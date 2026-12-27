import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const logMessage =
      exception instanceof HttpException
        ? exception.getResponse()
        : {
            message: (exception as Error)?.message || 'Internal server error occurred',
            details: String(exception),
          };

    const clientMessage =
      exception instanceof HttpException
        ? exception.getResponse()
        : { message: 'Internal server error occurred' };

    this.logger.error(
      `HTTP Status ${status} Error on ${request.method} ${request.url} - ${JSON.stringify(logMessage)}`,
    );

    response.status(status).json({
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      error: typeof clientMessage === 'string' ? { message: clientMessage } : clientMessage,
    });
  }
}
