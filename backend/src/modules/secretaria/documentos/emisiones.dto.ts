import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

/** Pedido de emisión: la clave (generada por el cliente) hace idempotentes los reintentos. */
export class EmisionBaseDto {
  @Matches(/^[\w-]{8,100}$/, { message: 'Clave de emisión inválida' }) clave: string;
  @IsOptional() @IsUUID() rectificaId?: string;
  @IsOptional() @IsString() @MinLength(5) @MaxLength(500) motivo?: string;
}

export class EmisionILDto extends EmisionBaseDto {
  @IsInt() @Min(2000) @Max(2100) anio: number;
  @IsInt() @Min(1) @Max(12) mes: number;
}

export class EmisionConstanciaDto extends EmisionBaseDto {
  @IsOptional() @IsDateString() fecha?: string;
  @IsOptional() @IsDateString() corte?: string;
}

export class AnulacionDto {
  @IsString() @MinLength(5) @MaxLength(500) motivo: string;
}

export class ArticuloILDto {
  @IsIn(['IL1', 'IL2']) planilla: string;
  @Matches(/^\d{1,2}(\.\d{1,3}){1,3}$/, { message: 'Código del nomenclador inválido' }) codigo: string;
  @IsString() @MinLength(1) @MaxLength(30) articulo: string;
  @IsDateString() vigenciaDesde: string;
  /** Instrumento normativo, versión y fecha de la fuente cotejada (p. ej. "Ley 647-E art. 331 · texto cotejado 03/2026"). */
  @IsString() @MinLength(5) @MaxLength(300) fuente: string;
}

export class CierreVigenciaDto {
  @IsDateString() vigenciaHasta: string;
}
