import { api } from '@/services/api';
import type { TipoLicencia } from '@/types';

export function esTipoSimulacion(tipo: TipoLicencia) {
  return tipo.activo === false && tipo.codigo === 'DEMO-SIN-NORMA' && tipo.regimen?.codigo === 'PRUEBA';
}

export async function tiposBorrador(fecha?: string) {
  const { data: vigentes } = await api.get<TipoLicencia[]>('/tipos-licencia', { params: { vigentes: true, fecha } });
  if (vigentes.length || !['127.0.0.1', 'localhost'].includes(window.location.hostname)) return vigentes;

  // El ejemplo local no tiene normativa acreditada. Su tipo sigue inactivo para la presentación.
  const { data: institucion } = await api.get<{ codigo: string }>('/institucion');
  if (institucion.codigo !== 'MANTODEMO') return vigentes;
  const { data } = await api.get<TipoLicencia[]>('/tipos-licencia');
  return data.filter(esTipoSimulacion);
}
