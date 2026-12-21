import { Global, Module } from '@nestjs/common';
import { TareasController } from './tareas.controller';
import { TareasService } from './tareas.service';

@Global()
@Module({ providers: [TareasService], controllers: [TareasController], exports: [TareasService] })
export class TareasModule {}
