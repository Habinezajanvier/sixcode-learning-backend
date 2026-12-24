import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { Permission } from '@/common/constants.common';
import { CurrentUser } from '@/common/decorators/user.decorator';
import { Permissions } from '@/common/decorators/permission.decorator';
import { AssignReviewDto } from './dto/assign-review.dto';
import { CancelReviewDto } from './dto/cancel-review.dto';
import { CompleteReviewDto } from './dto/complete-review.dto';
import { GetReviewsDto } from './dto/get-reviews.dto';
import { ReviewsService } from './reviews.service';

@ApiTags('Reviews')
@Permissions(Permission.ACADEMY)
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get()
  findAll(@Query() query: GetReviewsDto) {
    return this.reviewsService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.reviewsService.findOne(id);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') reviewer: string,
    @Body() dto: CompleteReviewDto,
  ) {
    return this.reviewsService.complete(id, reviewer, dto);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') user: string,
    @Body() dto: CancelReviewDto,
  ) {
    return this.reviewsService.cancel(id, user, dto);
  }

  @Put(':id/assignee')
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignReviewDto) {
    return this.reviewsService.assign(id, dto);
  }
}
