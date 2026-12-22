import {
  BadRequestException,
  ExecutionContext,
  createParamDecorator,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import type { Request } from 'express';

import { LEARNER_REFERENCE_HEADER } from '../constants.common';

export const Learner = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<Request>();
    const reference = request.get(LEARNER_REFERENCE_HEADER)?.trim();

    if (!reference || reference.length > 255) {
      throw new BadRequestException(
        `The ${LEARNER_REFERENCE_HEADER} header is required`,
      );
    }

    return reference;
  },
);

export const ApiLearnerHeader = () =>
  ApiHeader({ name: LEARNER_REFERENCE_HEADER, required: true });
