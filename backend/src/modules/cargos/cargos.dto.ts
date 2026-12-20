import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { SituacionRevista, TipoCargo, Turno } from '@prisma/client';

/** Situaciones de revista de la Ley 647-E. "Provisional" quedó del régimen anterior: no tiene licencias en el nomenclador. */
export const REVISTAS_647E: SituacionRevista[] = ['TITULAR', 'INTERINO', 'TRANSITORIO', 'SUPLENTE'];

export class CargoDto {
  @IsString() @MaxLength(20) codigo: string;
  @IsString() @MaxLength(150) nombre: string;
  @IsEnum(TipoCargo) tipo: TipoCargo;
  /** Código de cargo de la Res. 872/02 (3 dígitos), el que va en los informes IL. */
  @IsOptional() @Matches(/^\d{3}$/, { message: 'El código de la Res. 872/02 tiene 3 dígitos' }) codigoOficial?: string;
  /** SPEC-004: DOCENTE lleva código oficial en el IL; NO_DOCENTE (administrativo/servicios) lo omite. Sin dato = sin acreditar. */
  @IsOptional() @IsIn(['DOCENTE', 'NO_DOCENTE']) escalafon?: string;
  @IsOptional() @IsBoolean() activo?: boolean;
}

export class CursoDto {
  @IsInt() @Min(1) @Max(7) anio: number;
  @IsString() @MaxLength(5) division: string;
  @IsEnum(Turno) turno: Turno;
  @IsInt() @Min(2000) @Max(2100) cicloLectivo: number;
}

export class EspacioDto {
  @IsString() @MaxLength(20) codigo: string;
  @IsString() @MaxLength(150) nombre: string;
  /** Unidad curricular de un IES: carrera, año de la carrera y división ("3°2" = año 3, división 2). */
  @IsOptional() @IsUUID() carreraId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(6) anioCarrera?: number;
  @IsOptional() @IsString() @MaxLength(10) division?: string;
  @IsOptional() @IsBoolean() activo?: boolean;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export class HorarioDto {
  @IsOptional() @IsIn(['LECTIVA','CARGO','NO_LECTIVA','ESPECIAL']) actividad?:string;
  @IsOptional() @IsIn(['MINUTOS','CATEDRA','DIA','OBLIGACION']) unidad?:string;
  @IsOptional() @IsInt() @Min(1) @Max(1440) cantidad?:number;
  @IsOptional() @IsString() @MaxLength(60) comision?:string;
  @IsOptional() @IsEnum(Turno) turno?:Turno;
  @IsInt() @Min(1) @Max(7) diaSemana: number;
  @Matches(HORA, { message: 'Hora inválida (HH:mm)' }) horaDesde: string;
  @Matches(HORA, { message: 'Hora inválida (HH:mm)' }) horaHasta: string;
}

export class EdicionDto {
  @IsDateString() desde:string;
  @IsInt() @Min(0) version:number;
  @IsString() @MaxLength(300) motivo:string;
  @IsOptional() @IsBoolean() excepcion?:boolean;
  @IsArray() @ValidateNested({each:true}) @Type(()=>HorarioDto) horarios:HorarioDto[];
}

export class ExcepcionDto {
  @IsDateString() desde: string;
  @IsDateString() hasta: string;
  @IsString() @MaxLength(300) motivo: string;
  @IsOptional() @IsString() @MaxLength(120) instrumento?: string;
}

export class DesignacionDto {
  @IsOptional() @IsUUID() ofertaId?: string;
  @IsOptional() @IsString() @MaxLength(300) motivoCambio?: string;
  @IsUUID() docenteId: string;
  @IsUUID() cargoId: string;
  @IsOptional() @IsUUID() cursoId?: string;
  @IsOptional() @IsUUID() espacioCurricularId?: string;
  @IsOptional() @IsEnum(Turno) turno?: Turno;
  @IsOptional() @IsUUID() sedeId?: string;
  @IsIn(REVISTAS_647E, { message: 'Situación de revista inválida: use titular, interino, transitorio o suplente (Ley 647-E). "Provisional" no tiene licencias en el nomenclador.' })
  situacionRevista: SituacionRevista;
  /** Horas cátedra de la designación (1 a 30, como en la planilla mensual). */
  @IsOptional() @IsInt() @Min(1) @Max(30) horasCatedra?: number;
  @IsDateString() fechaDesde: string;
  @IsOptional() @IsDateString() fechaHasta?: string;
  @IsOptional() @IsString() @MaxLength(100) resolucion?: string;
  @IsOptional() @IsString() @MaxLength(50) instrumentoNumero?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => HorarioDto) horarios?: HorarioDto[];
}

export class BajaDesignacionDto {
  @IsDateString() fechaHasta: string;
  /** Motivo del cese (p. ej. "Presentación del titular"). Interinos y suplentes: cancela sus licencias (art. 350). */
  @IsOptional() @IsString() @MaxLength(200) motivoCese?: string;
}

export class LicenciaAutomaticaDto {
  /** Designación del mismo docente que queda en licencia (2.11: ascenso de jerarquía o incompatibilidad por subrogancia). */
  @IsUUID() designacionAfectadaId: string;
}

export class PeriodoDesignacionDto {
  @IsOptional() @IsUUID() ofertaId?: string;
  @IsOptional() @IsString() @MaxLength(300) motivoCambio?: string;
  @IsIn(REVISTAS_647E) revista: SituacionRevista;
  @IsOptional() @IsInt() @Min(1) @Max(30) horas?: number;
  @IsDateString() alta: string;
  @IsOptional() @IsDateString() baja?: string;
  @IsOptional() @IsString() @MaxLength(50) dispAlta?: string;
  @IsOptional() @IsString() @MaxLength(50) dispBaja?: string;
  @IsOptional() @IsString() @MaxLength(200) motivoBaja?: string;
  @IsOptional() @IsBoolean() hastaPrimeraObligacion?: boolean;
}
