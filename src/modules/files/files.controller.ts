import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { Permission } from '@/common/constants.common';
import { Permissions } from '@/common/decorators/permission.decorator';
import { CurrentUser } from '@/common/decorators/user.decorator';
import type { AuthUser } from '@/types/auth';
import {
  AttachFileDto,
  DownloadFileDto,
  FileAttachmentParamsDto,
  GetFilesDto,
  UploadFileDto,
} from './dto/file.dto';
import { FilesService } from './files.service';
import { TempUploadCleanupInterceptor } from './temp-upload-cleanup.interceptor';
import type { UploadedTempFile } from './temp-upload.storage';

export function contentDisposition(
  kind: 'attachment' | 'inline',
  name: string,
): string {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\;]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

@ApiTags('Files')
@Controller('files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Permissions(Permission.ACADEMY)
  @Post()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file'), TempUploadCleanupInterceptor)
  upload(
    @UploadedFile() file: UploadedTempFile | undefined,
    @Body() dto: UploadFileDto,
    @CurrentUser() requester: AuthUser,
  ) {
    if (!file) throw new BadRequestException('A file is required');

    const attachTo =
      dto.resourceName && dto.entityType && dto.entityId
        ? {
            resourceName: dto.resourceName,
            entityType: dto.entityType,
            entityId: dto.entityId,
          }
        : undefined;

    return this.filesService.upload(
      { path: file.path, originalName: file.originalname },
      requester,
      { attachTo, metadata: dto.metadata ?? null },
    );
  }

  @Permissions(Permission.ACADEMY)
  @Get()
  findAll(@Query() query: GetFilesDto) {
    return this.filesService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.filesService.findOne(id);
  }

  @Get(':id/content')
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: DownloadFileDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { file, stream } = await this.filesService.openDownload(id);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    return new StreamableFile(stream, {
      type: file.mimeType,
      length: file.size,
      disposition: contentDisposition(
        query.inline ? 'inline' : 'attachment',
        file.originalName,
      ),
    });
  }

  @Permissions(Permission.ACADEMY)
  @Get(':id/attachments')
  findAttachments(@Param('id', ParseUUIDPipe) id: string) {
    return this.filesService.findAttachments(id);
  }

  @Permissions(Permission.ACADEMY)
  @Post(':id/attachments')
  attach(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachFileDto,
    @CurrentUser() requester: AuthUser,
  ) {
    return this.filesService.attach(id, dto, requester);
  }

  @Permissions(Permission.ACADEMY)
  @Delete(':id/attachments/:resourceName/:entityType/:entityId')
  @HttpCode(HttpStatus.NO_CONTENT)
  detach(
    @Param() { id, ...target }: FileAttachmentParamsDto,
    @CurrentUser() requester: AuthUser,
  ) {
    return this.filesService.detach(id, target, requester);
  }
}
