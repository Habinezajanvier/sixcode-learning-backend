import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ExecutionProfileEntity } from '@/database/models/execution.models';
import { ExecutionModule } from '../execution/execution.module';
import { ExecutionProfilesController } from './execution-profiles.controller';
import { ExecutionProfilesService } from './execution-profiles.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([ExecutionProfileEntity]),
    ExecutionModule,
  ],
  controllers: [ExecutionProfilesController],
  providers: [ExecutionProfilesService],
  exports: [ExecutionProfilesService],
})
export class ExecutionProfilesModule {}
