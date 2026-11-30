import {
  BadRequestException,
  Controller,
  Get,
  Head,
  Next,
  NotFoundException,
  Req,
  Res,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { ServeBlobProvider } from './serve-blob.provider.js';

// RFC 9110 If-None-Match: `*`, or a comma list of entity tags compared weakly (a W/ prefix is ignored).
function matchesEtag(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  if (header.trim() === '*') return true;
  return header
    .split(',')
    .some((tag) => tag.trim().replace(/^W\//, '') === etag);
}

@Controller()
export class ServeBlobController {
  // Injected by class, no @Inject token: relies on emitted `design:paramtypes`.
  constructor(private readonly provider: ServeBlobProvider) {}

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
    const resolution = this.provider.resolve(
      req.originalUrl,
      req.headers.accept,
    );
    if (resolution.kind === 'pass') {
      // Not ours: hand the request back to the router so the Nest default 404 answers it.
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
    const etag = await this.provider.etag(url, asset);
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
