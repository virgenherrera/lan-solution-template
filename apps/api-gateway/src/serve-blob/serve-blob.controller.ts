import {
  BadRequestException,
  Controller,
  Get,
  Head,
  Inject,
  Next,
  NotFoundException,
  Req,
  Res,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { ServeBlobProvider } from './serve-blob.provider.js';

function matchesEtag(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  if (header.trim() === '*') return true;
  return header
    .split(',')
    .some((tag) => tag.trim().replace(/^W\//, '') === etag);
}

@Controller()
export class ServeBlobController {
  constructor(
    @Inject(ServeBlobProvider) private readonly provider: ServeBlobProvider,
  ) {}

  @Get('{*path}')
  async get(
    @Req() req: Request,
    @Res() res: Response,
    @Next() next: NextFunction,
  ): Promise<void> {
    await this.serve(req, res, next, true);
  }

  @Head('{*path}')
  async head(
    @Req() req: Request,
    @Res() res: Response,
    @Next() next: NextFunction,
  ): Promise<void> {
    await this.serve(req, res, next, false);
  }

  private async serve(
    req: Request,
    res: Response,
    next: NextFunction,
    withBody: boolean,
  ): Promise<void> {
    const resolution = await this.provider.resolve(
      req.originalUrl,
      req.headers.accept,
    );
    if (resolution.kind === 'pass') {
      next();
      return;
    }
    if (resolution.kind === 'bad') {
      throw new BadRequestException();
    }
    if (resolution.kind === 'miss') {
      throw new NotFoundException();
    }
    const { url, asset } = resolution;
    const etag = await this.provider.etag(asset);
    res.setHeader('Cache-Control', this.provider.cacheControl(url));
    res.setHeader('ETag', etag);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Served-By', 'serve-blob');
    if (matchesEtag(req.headers['if-none-match'], etag)) {
      res.status(304).end();
      return;
    }
    res.setHeader('Content-Type', asset.mediaType);
    res.setHeader('Content-Length', String(asset.byteLength));
    res.status(200);
    if (withBody) {
      res.end(await this.provider.bytes(asset));
      return;
    }
    res.end();
  }
}
