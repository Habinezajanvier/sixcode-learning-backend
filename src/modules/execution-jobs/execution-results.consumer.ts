import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';

import { QUEUES } from '../execution/execution-messages';
import { MESSAGE_BUS, type MessageBus } from '../messaging/message-bus';
import { ExecutionJobsService } from './execution-jobs.service';

@Injectable()
export class ExecutionResultsConsumer implements OnApplicationBootstrap {
  constructor(
    @Inject(MESSAGE_BUS) private readonly bus: MessageBus,
    private readonly executionJobs: ExecutionJobsService,
  ) {}

  async onApplicationBootstrap() {
    await this.bus.consume(QUEUES.RESULTS, (body) =>
      this.executionJobs.handleResult(body),
    );
  }
}
