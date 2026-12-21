import { BeforeApplicationShutdown, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { PrismaService } from '../../prisma/prisma.service';
import { entorno } from '../../config/entorno';
import { ArchivosService } from '../archivos/archivos.service';
import { TareasService } from '../tareas/tareas.service';

export const TIEMPO_LIMITE_MS = 2_000;
type Estado = 'ok' | 'falla' | 'no_configurado';

/** Promesa con tiempo límite: un componente colgado cuenta como falla, no bloquea la sonda. */
async function conLimite<T>(p: Promise<T>, ms = TIEMPO_LIMITE_MS): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error('tiempo agotado')), ms); })]);
  } finally {
    clearTimeout(t);
  }
}

/**
 * SPEC-006 · CAL-001 (H-016) y SPEC-007 · INF-002: sondas de salud.
 * - vivo: el proceso responde (sin tocar dependencias).
 * - listo: base, Redis (si está configurado) y almacenamiento responden en ≤ 2 s; «degradado» si hay tareas atrasadas.
 * Nunca devuelve configuración, versiones, URLs, mensajes de error ni datos.
 */
@Injectable()
export class SaludService implements BeforeApplicationShutdown, OnModuleDestroy {
  private log = new Logger('Salud');
  private cerrando = false;
  private redis?: Redis;

  constructor(private prisma: PrismaService, private archivos: ArchivosService, private tareas: TareasService) {}

  beforeApplicationShutdown() {
    this.cerrando = true;
  }

  onModuleDestroy() {
    this.redis?.disconnect();
  }

  private async comprobar(nombre: string, fn: () => Promise<unknown>): Promise<Estado> {
    try {
      await conLimite(fn());
      return 'ok';
    } catch (e) {
      this.log.warn(`Readiness: ${nombre} no responde (${(e as Error).message.split('\n')[0].slice(0, 120)})`);
      return 'falla';
    }
  }

  async listo() {
    if (this.cerrando) return { estado: 'no_listo' as const, componentes: {}, tareasAtrasadas: [] as string[] };
    const url = entorno().REDIS_URL;
    const [baseDatos, redis, almacenamiento] = await Promise.all([
      this.comprobar('base de datos', () => this.prisma.$queryRaw`SELECT 1`),
      url
        ? this.comprobar('redis', async () => {
            this.redis ??= new Redis(url, { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 0, connectTimeout: TIEMPO_LIMITE_MS });
            if (this.redis.status === 'wait' || this.redis.status === 'end') await this.redis.connect();
            await this.redis.ping();
          })
        : Promise.resolve<Estado>('no_configurado'),
      this.comprobar('almacenamiento', () => this.archivos.almacenamiento.verificar()),
    ]);
    let tareasAtrasadas: string[] = [];
    if (baseDatos === 'ok') {
      tareasAtrasadas = await conLimite(this.tareas.estado()).then((e) => e.filter((x) => x.atrasada).map((x) => x.tarea)).catch(() => []);
    }
    const esencialFalla = [baseDatos, redis, almacenamiento].includes('falla');
    const estado = esencialFalla ? 'no_listo' : tareasAtrasadas.length ? 'degradado' : 'listo';
    return {
      estado: estado as 'listo' | 'degradado' | 'no_listo',
      componentes: { baseDatos, redis, almacenamiento, tareas: tareasAtrasadas.length ? 'atrasadas' : baseDatos === 'ok' ? 'ok' : 'desconocido' },
      tareasAtrasadas,
    };
  }
}
