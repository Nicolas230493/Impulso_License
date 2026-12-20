import { Module } from '@nestjs/common';
import { LicenciasModule } from '../licencias/licencias.module';
import { SecretariaController } from './secretaria.controller';
import { EstructuraService } from './estructura.service';
import { ImportacionService } from './importacion/importacion.service';
import { DocumentosService } from './documentos/documentos.service';
import { ActasService } from './actas.service';
import { EmisionesService } from './documentos/emisiones.service';
import { AcreditacionService } from './documentos/acreditacion.service';
import { EmisionesController } from './documentos/emisiones.controller';

/** Adecuación a la documentación de Secretaría (IES): estructura, importación, documentos y actas. */
@Module({
  imports: [LicenciasModule],
  controllers: [SecretariaController, EmisionesController],
  providers: [EstructuraService, ImportacionService, DocumentosService, ActasService, EmisionesService, AcreditacionService],
})
export class SecretariaModule {}
