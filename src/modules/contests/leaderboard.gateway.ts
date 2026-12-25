import { HttpException, HttpStatus } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { isUUID } from 'class-validator';
import type { Namespace, Socket } from 'socket.io';

import { AuthService } from '@/modules/auth/auth.service';
import type { AuthUser } from '@/types/auth';
import { logger } from '@/utils/logger';
import { LeaderboardScope } from './contest-leaderboard';
import { ContestLeaderboardService } from './contest-leaderboard.service';
import { LeaderboardListener } from './leaderboard-listener.service';

export const LEADERBOARD_UPDATE = 'leaderboard:update';

interface ContestMessage {
  contestId?: unknown;
}

type Ack =
  | { success: true; data: unknown }
  | { success: false; error: { statusCode: number; message: string } };

const room = (contestId: string, audience: 'staff' | 'learners') =>
  `contest:${contestId}:${audience}`;

@WebSocketGateway({
  namespace: 'leaderboard',
  cors: { origin: process.env.CORS_ORIGIN ?? '*', credentials: true },
})
export class LeaderboardGateway implements OnGatewayInit {
  @WebSocketServer()
  private readonly server: Namespace;

  private readonly liveSize = Math.min(
    Number(process.env.LEADERBOARD_LIVE_SIZE ?? 50),
    100,
  );

  constructor(
    private readonly authService: AuthService,
    private readonly leaderboard: ContestLeaderboardService,
    listener: LeaderboardListener,
  ) {
    listener.onChange((contestId) => this.publish(contestId));
  }

  afterInit(server: Namespace) {
    server.use((socket, next) => {
      const token = this.token(socket);
      if (!token) return next(new Error('No token provided'));

      this.authService
        .authenticate(token)
        .then((user) => {
          socket.data.user = user;
          next();
        })
        .catch((error: unknown) =>
          next(
            new Error(
              error instanceof HttpException
                ? error.message
                : 'Authentication failed',
            ),
          ),
        );
    });
  }

  @SubscribeMessage('leaderboard:join')
  async join(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: ContestMessage,
  ): Promise<Ack> {
    const contestId = this.contestId(body);
    if (!contestId)
      return this.failure(HttpStatus.BAD_REQUEST, 'Invalid contestId');

    const user = socket.data.user as AuthUser;
    try {
      const view = await this.leaderboard.view(contestId, user, {
        page: 1,
        limit: this.liveSize,
      });
      await socket.join(
        room(
          contestId,
          view.scope === LeaderboardScope.STAFF ? 'staff' : 'learners',
        ),
      );

      return { success: true, data: view };
    } catch (error) {
      if (error instanceof HttpException) {
        return this.failure(error.getStatus(), error.message);
      }
      logger.error(error, { context: 'leaderboard-join', contestId });
      return this.failure(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'An unexpected error occurred',
      );
    }
  }

  @SubscribeMessage('leaderboard:leave')
  async leave(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: ContestMessage,
  ): Promise<Ack> {
    const contestId = this.contestId(body);
    if (!contestId)
      return this.failure(HttpStatus.BAD_REQUEST, 'Invalid contestId');

    await socket.leave(room(contestId, 'staff'));
    await socket.leave(room(contestId, 'learners'));

    return { success: true, data: null };
  }

  async publish(contestId: string) {
    const [staff, learners] = await Promise.all([
      this.server.in(room(contestId, 'staff')).fetchSockets(),
      this.server.in(room(contestId, 'learners')).fetchSockets(),
    ]);
    if (!staff.length && !learners.length) return;

    const contest = await this.leaderboard.findContest(contestId);
    const page = { page: 1, limit: this.liveSize };
    const learnerScope = this.leaderboard.scope(contest, false);
    const [staffStandings, learnerStandings, mine] = await Promise.all([
      staff.length
        ? this.leaderboard.standings(contestId, LeaderboardScope.STAFF, page)
        : null,
      learners.length && learnerScope === LeaderboardScope.FULL
        ? this.leaderboard.standings(contestId, learnerScope, page)
        : null,
      this.leaderboard.standingsOf(contestId, [
        ...new Set(
          [...staff, ...learners].map(
            (socket) => (socket.data.user as AuthUser).id,
          ),
        ),
      ]),
    ]);
    const serverTime = new Date();

    for (const socket of staff) {
      const user = socket.data.user as AuthUser;
      socket.emit(LEADERBOARD_UPDATE, {
        contestId,
        scope: LeaderboardScope.STAFF,
        standings: staffStandings,
        me: mine.get(user.id) ?? null,
        serverTime,
      });
    }
    for (const socket of learners) {
      const user = socket.data.user as AuthUser;
      socket.emit(LEADERBOARD_UPDATE, {
        contestId,
        scope: learnerScope,
        standings: learnerStandings,
        me: mine.get(user.id) ?? null,
        serverTime,
      });
    }
  }

  private token(socket: Socket) {
    const auth = socket.handshake.auth as { token?: unknown };
    if (typeof auth?.token === 'string' && auth.token) return auth.token;

    const [scheme, token] =
      socket.handshake.headers.authorization?.split(' ') ?? [];
    return scheme === 'Bearer' && token ? token : null;
  }

  private contestId(body: ContestMessage) {
    const contestId = body?.contestId;
    return typeof contestId === 'string' && isUUID(contestId)
      ? contestId
      : null;
  }

  private failure(statusCode: number, message: string): Ack {
    return { success: false, error: { statusCode, message } };
  }
}
