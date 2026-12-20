import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class SedeDto {
  @IsString() @MaxLength(150) nombre: string;
  @IsOptional() @IsString() @MaxLength(100) localidad?: string;
  @IsOptional() @IsBoolean() principal?: boolean;
  @IsOptional() @IsBoolean() activa?: boolean;
}

export class CarreraDto {
  /** Sigla de la "Lista de siglas" de la planilla mensual (PEI, PEP, ING…). */
  @Matches(/^[A-Za-z0-9ÑñÁÉÍÓÚáéíóú.-]{1,12}$/, { message: 'La sigla tiene hasta 12 letras o números' }) sigla: string;
  @IsString() @MaxLength(250) nombre: string;
  @IsOptional() @IsUUID() sedeId?: string;
  @IsOptional() @IsBoolean() activa?: boolean;
}

export class MesCalendarioDto {
  @IsInt() @Min(1) @Max(12) mes: number;
  @IsInt() @Min(0) @Max(31) diasClase: number;
  @IsOptional() @IsInt() @Min(0) @Max(31) diasOtrasObligaciones?: number;
}

export class CalendarioEscolarDto {
  @IsInt() @Min(2000) @Max(2100) anio: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => MesCalendarioDto) meses: MesCalendarioDto[];
}

export class DiaNoLaborableDto {
  @IsDateString() fecha: string;
  @IsOptional() @IsDateString() fechaHasta?: string;
  @IsString() @MaxLength(200) descripcion: string;
  @IsIn(['FERIADO', 'ASUETO', 'RECESO']) tipo: 'FERIADO' | 'ASUETO' | 'RECESO';
}

export class CorreccionItemDto {
  @IsOptional() @IsInt() @Min(1) version?: number;
  @IsOptional() @IsString() @MaxLength(160) evidencia?: string;
  @IsOptional() @IsInt() @Min(1) filaAlta?: number;
  @IsOptional() @IsDateString() altaConfirmada?: string;
  @IsOptional() @IsString() @MaxLength(20) dni?: string;
  @IsOptional() @IsString() @MaxLength(100) apellido?: string;
  @IsOptional() @IsString() @MaxLength(100) nombre?: string;
  @IsOptional() @IsBoolean() descartar?: boolean;
}

export class EnvioActaDto {
  @IsEmail() enviadaA: string;
  @IsOptional() @IsDateString() enviadaEn?: string;
}

export class GenerarActasDto {
  /** Días hábiles para presentar el justificativo después de la inasistencia (por defecto 2). */
  @IsOptional() @IsInt() @Min(0) @Max(30) plazoDias?: number;
}

export class NotaElevacionDto {
  @IsString() @MaxLength(100) numero: string;
  @IsString() @MaxLength(200) destinatario: string;
  @IsOptional() @IsString() @MaxLength(2000) cuerpo?: string;
  /** Adjuntos marcados del checklist (DL 01, TP 01, dictamen, DJ 01, DJ 02, certificado médico, historia clínica…). */
  @IsArray() @IsString({ each: true }) @MaxLength(100, { each: true }) adjuntos: string[];
}

export class ConstanciaServiciosDto {
  @IsOptional() @IsDateString() corte?: string;
  @IsOptional() @IsBoolean() vistaPrevia?: boolean;
  /** A pedido del interesado: fecha de emisión (por defecto hoy). */
  @IsOptional() @IsDateString() fecha?: string;
}

export class InformeDocenteDto {
  @IsOptional() @IsString() @MaxLength(100) numeroNota?: string;
  @IsOptional() @IsDateString() desde?: string;
  @IsOptional() @IsDateString() hasta?: string;
  /** Códigos de motivo a incluir (p. ej. 1.1, 1.2 para un pedido de largo tratamiento). Vacío = todos. */
  @IsOptional() @IsArray() @IsString({ each: true }) motivos?: string[];
}

/** SPEC-005 · Aplicación de un plan de importación aprobado (clave idempotente y huella del plan revisado). */
export class AplicacionImportacionDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,100}$/) clave!: string;
  @IsString() @Matches(/^[a-f0-9]{64}$/) planHuella!: string;
  @IsOptional() @IsIn(['ATOMICO', 'PARCIAL']) modo?: 'ATOMICO' | 'PARCIAL';
  @IsOptional() @IsString() @MaxLength(500) motivo?: string;
  /** Acreditación para aplicar una fuente de un año anterior como histórico (p. ej. el ejemplo 2025). */
  @IsOptional() @IsString() @MaxLength(500) autorizacion?: string;
}

/** SPEC-005 · Compensación de una aplicación: motivo, clave idempotente y huella de la vista previa revisada. */
export class CompensacionImportacionDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,100}$/) clave!: string;
  @IsString() @Matches(/^[a-f0-9]{64}$/) huella!: string;
  @IsString() @Matches(/\S{2,}.*\S/) @MaxLength(500) motivo!: string;
}
