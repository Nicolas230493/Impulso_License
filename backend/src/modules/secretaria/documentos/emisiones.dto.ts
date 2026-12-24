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

/** Una versión material de la fuente, identificable fuera de la aplicación.
 * Nunca se acepta una URL de descarga, ni una ruta a un archivo del servidor. */
export class PrepararRevisionDto {
  @IsIn(['IL1', 'IL2', 'CONSTANCIA', 'DISPOSICION']) tipo: 'IL1' | 'IL2' | 'CONSTANCIA' | 'DISPOSICION';
  @IsString() @MaxLength(180) titulo: string;
  @IsString() @MaxLength(150) autoridad: string;
  @IsString() @MaxLength(180) referencia: string;
  @IsString() @MaxLength(100) version: string;
  @IsString() @MaxLength(120) seccion: string;
  @IsString() @MaxLength(200) ambito: string;
  @IsString() @MaxLength(180) procedencia: string;
  @IsString() @MaxLength(500) fundamento: string;
  @IsDateString() desde: string;
  @IsOptional() @IsDateString() hasta?: string;
  @IsString() @MaxLength(60) plantilla: string;
  @IsString() @MaxLength(120) reglas: string;
  // Cuando se presenta un artículo se exigen juntos los cuatro campos.
  @IsOptional() @IsUUID() reglaId?: string;
  @IsOptional() @IsIn(['DOCENTE','NO_DOCENTE']) escalafon?: string;
  @IsOptional() @IsString() @MaxLength(50) codigo?: string;
  @IsOptional() @IsString() @MaxLength(50) articulo?: string;
}

export class DecisionDocumentalDto {
  @IsIn(['REVISADA','ACREDITADA','ACTIVA','OBSERVADA','SUSTITUIDA'])
  estado: 'REVISADA' | 'ACREDITADA' | 'ACTIVA' | 'OBSERVADA' | 'SUSTITUIDA';
  @IsString() @MaxLength(500) fundamento: string;
  @IsOptional() @IsDateString() hasta?: string;
}
