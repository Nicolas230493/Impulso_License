import { Type } from 'class-transformer';
import { ArrayMaxSize, IsIn, IsInt, Min, Max, Matches, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { AvisoAusencia, EstadoAsistencia } from '@prisma/client';

export class RegistroAsistenciaDto {
  @IsUUID() designacionId: string;
  @IsOptional() @Matches(/^[a-f0-9]{64}$/) obligacionId?:string;
  @IsOptional() @IsInt() @Min(0) version?:number;
  @IsOptional() @IsInt() @Min(0) @Max(1439) tardanza?:number;
  @IsOptional() @IsInt() @Min(0) @Max(1439) retiro?:number;
  @IsOptional() @IsString() @MaxLength(200) evidencia?:string;
  @IsEnum(EstadoAsistencia) estado: EstadoAsistencia;
  @IsOptional() @IsBoolean() justificada?: boolean;
  @IsOptional() @IsString() @MaxLength(500) justificacion?: string;
  /** Ausente con o sin aviso (arts. 313 d, 326 y 328). */
  @IsOptional() @IsEnum(AvisoAusencia) aviso?: AvisoAusencia;
  @IsOptional() @IsDateString() avisoEn?: string;
}

export class PlanillaAsistenciaDto {
  @IsDateString() fecha: string;
  @IsArray() @ArrayMaxSize(200) @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => RegistroAsistenciaDto) registros: RegistroAsistenciaDto[];
}

export class LoteDto extends PlanillaAsistenciaDto {
  @IsUUID() clave:string;
}
export class RectificarDto extends RegistroAsistenciaDto {
  @IsDateString() fecha:string;
  @IsString() @MaxLength(300) motivo:string;
}
export class ConsultaDto {
  @IsDateString() desde:string;
  @IsDateString() hasta:string;
  @IsOptional() @IsUUID() designacionId?:string;
  @IsOptional() @IsUUID() docenteId?:string;
  @IsOptional() @IsUUID() sedeId?:string;
  @IsOptional() @IsUUID() cargoId?:string;
  @IsOptional() @IsString() @MaxLength(150) carrera?:string;
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) pagina?:number;
}

export class ConsultaObligacionesDto extends ConsultaDto {
  @IsOptional() @IsIn(['true', 'false']) soloConFranjaORegistro?: 'true' | 'false';
}

export class ConsultaPlanillaDto {
  @IsOptional() @IsString() fecha?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) pagina?: number;
}

export class NovedadDto {
  @IsUUID() docenteId: string;
  @IsDateString() fecha: string;
  @IsString() @MaxLength(50) tipo: string;
  @IsString() @MaxLength(2000) descripcion: string;
}
