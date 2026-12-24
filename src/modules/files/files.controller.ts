import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpException,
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
import { Public } from '@/common/decorators/public.decorator';
import { CurrentUser } from '@/common/decorators/user.decorator';
import type { AuthUser } from '@/types/auth';
import {
  AttachFileDto,
  DownloadFileDto,
  FileAttachmentParamsDto,
  GetFilesDto,
  SignedContentQueryDto,
  UploadFileDto,
} from './dto/file.dto';
import {
  type FileDownload,
  FilesService,
  RangeNotSatisfiableError,
} from './files.service';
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
  download(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: DownloadFileDto,
    @Headers('range') rangeHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return this.send(
      res,
      this.filesService.openDownload(id, rangeHeader),
      query.inline ? 'inline' : 'attachment',
    );
  }

  /**
   * A link to the file's content that works without an Authorization header,
   * for `<video>`, `<audio>`, `<track>` and `<img>` elements. It expires after
   * `FILE_SIGNED_URL_TTL_SECONDS`; ask for a new one when it does.
   */
  @Post(':id/signed-url')
  @HttpCode(HttpStatus.OK)
  createSignedUrl(@Param('id', ParseUUIDPipe) id: string) {
    return this.filesService.createSignedUrl(id);
  }

  @Public()
  @Get(':id/signed-content')
  signedContent(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: SignedContentQueryDto,
    @Headers('range') rangeHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    // Keep the link out of the Referer of anything the content loads.
    res.setHeader('Referrer-Policy', 'no-referrer');
    return this.send(
      res,
      this.filesService.openSignedDownload(
        id,
        Number(query.expires),
        query.signature,
        rangeHeader,
      ),
      'inline',
    );
  }

  /** Streams a download, as 206 Partial Content when a range was asked for. */
  private async send(
    res: Response,
    opening: Promise<FileDownload>,
    disposition: 'attachment' | 'inline',
  ): Promise<StreamableFile> {
    res.setHeader('Accept-Ranges', 'bytes');

    const { file, stream, range } = await opening.catch((error: unknown) => {
      if (!(error instanceof RangeNotSatisfiableError)) throw error;
      res.setHeader('Content-Range', `bytes */${error.size}`);
      throw new HttpException(
        error.message,
        HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE,
      );
    });

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (range) {
      // Lets video players seek without downloading the whole file.
      res.status(HttpStatus.PARTIAL_CONTENT);
      res.setHeader(
        'Content-Range',
        `bytes ${range.start}-${range.end}/${file.size}`,
      );
    }

    return new StreamableFile(stream, {
      type: file.mimeType,
      length: range ? range.end - range.start + 1 : file.size,
      disposition: contentDisposition(disposition, file.originalName),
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
