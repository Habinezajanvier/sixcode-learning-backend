import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';

import { QUEUES } from '../execution/execution-messages';
import { MESSAGE_BUS, type MessageBus } from '../messaging/message-bus';
import { SubmissionLifecycleService } from './submission-lifecycle.service';

@Injectable()
export class ExecutionResultsConsumer implements OnApplicationBootstrap {
  constructor(
    @Inject(MESSAGE_BUS) private readonly bus: MessageBus,
    private readonly lifecycle: SubmissionLifecycleService,
  ) {}

  async onApplicationBootstrap() {
    await this.bus.consume(QUEUES.RESULTS, (body) =>
      this.lifecycle.handleExecutionResult(body),
    );
  }
}
