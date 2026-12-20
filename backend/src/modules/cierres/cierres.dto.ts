import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class PeriodoDto {
  @Type(() => Number) @IsInt() @Min(2000) @Max(2100) anio: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(12) mes: number;
}
export class AnioDto {
  @Type(() => Number) @IsInt() @Min(2000) @Max(2100) anio: number;
}
/** Cierre o recierre. `version` es la que se leyó (0 si el período nunca se materializó). */
export class CerrarDto {
  @IsOptional() @IsInt() @Min(2000) @Max(2100) anio?: number;
  @IsOptional() @IsInt() @Min(1) @Max(12) mes?: number;
  @IsInt() @Min(0) version: number;
  @IsString() @MinLength(3) @MaxLength(500) motivo: string;
  @IsOptional() @IsBoolean() confirmarAdvertencias?: boolean;
}
export class ReabrirDto {
  @IsInt() @Min(1) version: number;
  @IsString() @MinLength(3) @MaxLength(500) motivo: string;
  @IsOptional() @IsString() @MaxLength(200) instrumento?: string;
}
