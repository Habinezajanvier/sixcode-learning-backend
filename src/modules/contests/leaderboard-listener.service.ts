import {
  Injectable,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import type { Notification, Pool, PoolClient } from 'pg';
import { DataSource } from 'typeorm';

import { logger } from '@/utils/logger';
import { LEADERBOARD_CHANNEL } from './contest-scoring';

type Handler = (contestId: string) => Promise<void>;

const RECONNECT_DELAY_MS = 5000;

@Injectable()
export class LeaderboardListener
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly intervalMs = Number(
    process.env.LEADERBOARD_PUSH_INTERVAL_MS ?? 1000,
  );
  private readonly handlers: Handler[] = [];
  private readonly pending = new Map<string, NodeJS.Timeout>();
  private client: PoolClient | null = null;
  private reconnect: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(private readonly dataSource: DataSource) {}

  onChange(handler: Handler) {
    this.handlers.push(handler);
  }

  onApplicationBootstrap() {
    return this.listen();
  }

  async onApplicationShutdown() {
    this.stopped = true;
    if (this.reconnect) clearTimeout(this.reconnect);
    for (const timer of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
    await this.release();
  }

  async listen() {
    this.stopped = false;
    try {
      const pool = (this.dataSource.driver as unknown as { master: Pool })
        .master;
      const client = await pool.connect();
      this.client = client;
      client.on('notification', (message) => this.receive(message));
      client.on('error', (error) => {
        if (this.client === client) this.retry(error);
      });
      await client.query(`LISTEN ${LEADERBOARD_CHANNEL}`);
    } catch (error) {
      this.retry(error);
    }
  }

  private receive({ channel, payload }: Notification) {
    if (channel !== LEADERBOARD_CHANNEL || !payload) return;
    if (this.pending.has(payload)) return;

    this.pending.set(
      payload,
      setTimeout(() => {
        this.pending.delete(payload);
        void this.dispatch(payload);
      }, this.intervalMs),
    );
  }

  private async dispatch(contestId: string) {
    for (const handler of this.handlers) {
      await handler(contestId).catch((error: unknown) =>
        logger.error(error, { context: 'leaderboard-push', contestId }),
      );
    }
  }

  private retry(error: unknown) {
    logger.warn('Leaderboard listener disconnected', {
      error: error instanceof Error ? error.message : String(error),
    });
    void this.release(error);
    if (this.stopped || this.reconnect) return;

    this.reconnect = setTimeout(() => {
      this.reconnect = null;
      void this.listen();
    }, RECONNECT_DELAY_MS);
  }

  private async release(error?: unknown) {
    const client = this.client;
    this.client = null;
    if (!client) return;

    client.removeAllListeners('notification');
    if (!error) {
      await client.query(`UNLISTEN ${LEADERBOARD_CHANNEL}`).catch(() => {});
    }
    client.release(error instanceof Error ? error : undefined);
  }
}
