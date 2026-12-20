import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { mensajeMesCerrado, mesCerrado } from '../modules/cierres/periodo';

/**
 * Traduce errores conocidos de Prisma a respuestas HTTP sin revelar el esquema (hallazgo 20):
 * nombres de columnas, índices o restricciones van solo al log.
 */
@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientUnknownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private log = new Logger('Prisma');

  catch(e: Prisma.PrismaClientKnownRequestError | Prisma.PrismaClientUnknownRequestError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    // SPEC-003: la invariante de meses cerrados informa el período, nunca el esquema.
    const mes = mesCerrado(e);
    if (mes) {
      this.log.warn('MES_CERRADO');
      res.status(HttpStatus.CONFLICT).json({ statusCode: HttpStatus.CONFLICT, message: mensajeMesCerrado(mes) });
      return;
    }
    if (!('code' in e)) {
      this.log.error('Error de base de datos sin código');
      res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Error de base de datos' });
      return;
    }
    const map: Record<string, [number, string]> = {
      P2004: [HttpStatus.CONFLICT, 'Revise fechas, carga horaria y referencias de la operación'],
      P2002: [HttpStatus.CONFLICT, 'El registro ya existe'],
      P2025: [HttpStatus.NOT_FOUND, 'Registro no encontrado'],
      P2003: [HttpStatus.CONFLICT, 'El registro está referenciado por otros datos'],
    };
    const [status, message] = map[e.code] ?? [HttpStatus.INTERNAL_SERVER_ERROR, 'Error de base de datos'];
    this.log.warn(e.code);
    res.status(status).json({ statusCode: status, message });
  }
}
