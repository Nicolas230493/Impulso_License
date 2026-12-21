import { Module } from '@nestjs/common';
import { ArchivosModule } from '../archivos/archivos.module';
import { SaludController } from './salud.controller';
import { SaludService } from './salud.service';

@Module({ imports: [ArchivosModule], providers: [SaludService], controllers: [SaludController] })
export class SaludModule {}
