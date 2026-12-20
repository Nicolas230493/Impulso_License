import { eventos, guardarEvento } from '../asistencias/calendario';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { IsDateString, IsEmail, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Actor, ActorActual } from '../../common/actor';
import { RequierePermisos } from '../../common/decoradores';
import { P } from '../../common/permisos';
import { formatoISO } from '../../common/fechas';

class ActualizarInstitucionDto {
  @IsOptional() @IsString() @MaxLength(200) nombre?: string;
  @IsOptional() @IsString() cue?: string;
  @IsOptional() @IsString() cuit?: string;
  @IsOptional() @IsString() jurisdiccion?: string;
  @IsOptional() @IsString() domicilio?: string;
  @IsOptional() @IsString() telefono?: string;
  @IsOptional() @IsEmail() email?: string;
  /** Código de Oficina / Anexo (CUOF): numeración de disposiciones para RR.HH. e informes IL. */
  @IsOptional() @Matches(/^\d{1,6}$/, { message: 'El CUOF es numérico' }) cuof?: string;
  @IsOptional() @IsString() @MaxLength(20) region?: string;
  @IsOptional() @IsString() @MaxLength(100) localidad?: string;
  @IsOptional() @IsString() @MaxLength(50) nivel?: string;
  /** Título de la autoridad que el nomenclador llama "Director" (en un IES: "Rector/a"). */
  @IsOptional() @IsString() @MaxLength(50) tituloAutoridad?: string;
  @IsOptional() @IsString() @MaxLength(150) nombreAutoridad?: string;
  @IsOptional() @IsString() @MaxLength(50) tituloVice?: string;
  @IsOptional() @IsString() @MaxLength(150) nombreVice?: string;
}

class FeriadoDto {
  @IsDateString() fecha: string;
  @IsString() @MaxLength(200) descripcion: string;
}

@Controller('institucion')
export class InstitucionesController {
  constructor(private prisma: PrismaService, private auditoria: AuditoriaService) {}

  @Get()
  actual(@ActorActual() a: Actor) {
    return this.prisma.institucion.findUniqueOrThrow({ where: { id: a.institucionId } });
  }

  @Patch()
  @RequierePermisos(P.INSTITUCION_GESTIONAR)
  async actualizar(@ActorActual() a: Actor, @Body() dto: ActualizarInstitucionDto) {
    const antes = await this.prisma.institucion.findUniqueOrThrow({ where: { id: a.institucionId } });
    const despues = await this.prisma.institucion.update({ where: { id: a.institucionId }, data: dto });
    await this.auditoria.registrar(a, 'ACTUALIZAR', 'institucion', a.institucionId, antes, despues);
    return despues;
  }

  @Get('feriados')
  feriados(@ActorActual() a: Actor, @Query('anio') anio?: string) {
    const y = Number(anio) || new Date().getFullYear();
    return eventos(this.prisma,a.institucionId,new Date(Date.UTC(y,0,1)),new Date(Date.UTC(y,11,31)));
  }

  @Post('feriados')
  @RequierePermisos(P.INSTITUCION_GESTIONAR)
  async crearFeriado(@ActorActual() a: Actor, @Body() dto: FeriadoDto) {
    return guardarEvento(this.prisma,this.auditoria,a,dto);
  }

  @Delete('feriados/:id')
  @HttpCode(204)
  @RequierePermisos(P.INSTITUCION_GESTIONAR)
  async borrarFeriado(@ActorActual() a: Actor, @Param('id', ParseUUIDPipe) id: string) {
    const f = await this.prisma.feriado.findFirstOrThrow({ where: { id, institucionId: a.institucionId } });
    await guardarEvento(this.prisma,this.auditoria,a,{...f,fecha:formatoISO(f.fecha),fechaHasta:f.fechaHasta?formatoISO(f.fechaHasta):undefined,
      sedeId:f.sedeId??undefined,motivo:'Baja desde feriados',activo:false},id);
  }
}
