import { Controller, Headers, HttpCode, NotFoundException, Param, Post, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createHash, timingSafeEqual } from 'crypto';
import { Publico } from '../../common/decoradores';
import { LIMITES } from '../../common/throttling';
import { entorno } from '../../config/entorno';
import { esNombreTarea } from './calendario-tareas';
import { TareasService } from './tareas.service';

const resumen = (x: string) => createHash('sha256').update(x).digest();

/**
 * SPEC-007 · INF-005: disparo por un planificador externo autorizado (runtime que duerme o serverless).
 * No es un endpoint público de cron: sin TAREAS_TOKEN configurado no existe (404) y exige la credencial de servicio
 * en Authorization (comparación en tiempo constante). No usa sesión de usuario ni cookies.
 */
@Controller('tareas')
export class TareasController {
  constructor(private tareas: TareasService) {}

  @Publico()
  @Throttle({ default: LIMITES.loginPorIp })
  @Post(':nombre/ejecutar')
  @HttpCode(200)
  async ejecutar(@Param('nombre') nombre: string, @Headers('authorization') authorization?: string) {
    const token = entorno().TAREAS_TOKEN;
    if (!token) throw new NotFoundException();
    const dado = /^Bearer (.+)$/.exec(authorization ?? '')?.[1] ?? '';
    if (!timingSafeEqual(resumen(dado), resumen(token))) throw new UnauthorizedException();
    if (!esNombreTarea(nombre)) throw new NotFoundException('Tarea inexistente');
    const r = await this.tareas.ejecutar(nombre, 'externo');
    if (r.estado === 'fallida') throw new ServiceUnavailableException({ estado: r.estado, tarea: r.tarea, ventana: r.ventana });
    return { tarea: r.tarea, ventana: r.ventana, estado: r.estado };
  }
}
