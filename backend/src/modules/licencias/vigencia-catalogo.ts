import { UnprocessableEntityException } from '@nestjs/common';

type Vigencia = { activo: boolean; vigenteDesde: Date; vigenteHasta: Date | null };
export function vigente(v: Vigencia, dia: Date) {
  return v.activo && v.vigenteDesde <= dia && (!v.vigenteHasta || v.vigenteHasta >= dia);
}

export function esEnsayo(codigo: string) {
  return codigo === 'DEMO-008' && process.env.NODE_ENV === 'test' && process.env.MODO === 'DEMO'
    && /^127\.0\.0\.1:55458\/impulso_mantovani_demo008(_copia_[a-f0-9]{8})?$/.test(process.env.CONFIRMAR_DESTINO ?? '');
}

export function exigirVigencia(tipo: Vigencia, regimen: Vigencia & { codigo: string }, dia: Date) {
  if (regimen.codigo === 'DEMO-008' && !esEnsayo(regimen.codigo))
    throw new UnprocessableEntityException('El catálogo de práctica solo se admite en la demo aislada');
  if (!regimen.activo || !tipo.activo) throw new UnprocessableEntityException('El tipo de licencia o su régimen está retirado');
  if (!vigente(regimen, dia) || !vigente(tipo, dia)) throw new UnprocessableEntityException('El tipo o régimen no tiene vigencia en la fecha de inicio');
}
