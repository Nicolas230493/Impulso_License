import { Controller, Get, Header, Res } from '@nestjs/common';
import { Response } from 'express';
import { Publico } from '../../common/decoradores';
import { SaludService } from './salud.service';

/** Sondas públicas y redactadas para balanceador/orquestador/CI. Sin sesión, sin datos internos. */
@Controller('salud')
export class SaludController {
  constructor(private salud: SaludService) {}

  @Publico()
  @Get('vivo')
  @Header('Cache-Control', 'no-store')
  vivo() {
    return { estado: 'vivo' };
  }

  /** 200 con estado listo o degradado (tareas atrasadas); 503 si falta una dependencia esencial o el proceso se está cerrando. */
  @Publico()
  @Get('listo')
  @Header('Cache-Control', 'no-store')
  async listo(@Res({ passthrough: true }) res: Response) {
    const r = await this.salud.listo();
    if (r.estado === 'no_listo') res.status(503);
    return r;
  }
}
