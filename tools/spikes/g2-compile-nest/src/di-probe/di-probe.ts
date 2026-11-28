import 'reflect-metadata';
import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

@Injectable()
export class LeafService {
  readonly marker = 'leaf-service-instance';
}

@Injectable()
export class MiddleService {
  // Constructor injection by class only.
  constructor(readonly leaf: LeafService) {}
}

@Controller('di-probe')
export class DiProbeController {
  constructor(
    private readonly middle: MiddleService,
    private readonly reflector: Reflector,
  ) {}

  @Get()
  probe(): Record<string, unknown> {
    const paramTypes = (target: object): unknown =>
      (Reflect as unknown as { getMetadata(key: string, target: object): unknown }).getMetadata('design:paramtypes', target);
    const names = (value: unknown): string[] =>
      Array.isArray(value) ? value.map((item: unknown) => (typeof item === 'function' ? item.name : String(item))) : [];
    const controllerParams = paramTypes(DiProbeController);
    const middleParams = paramTypes(MiddleService);
    return {
      leafMarker: this.middle.leaf.marker,
      middleIsInstance: this.middle instanceof MiddleService,
      leafIsInstance: this.middle.leaf instanceof LeafService,
      reflectorIsInstance: this.reflector instanceof Reflector,
      controllerParamTypesAreTheClasses:
        Array.isArray(controllerParams) && controllerParams[0] === MiddleService && controllerParams[1] === Reflector,
      middleParamTypesAreTheClasses: Array.isArray(middleParams) && middleParams[0] === LeafService,
      controllerParamTypeNames: names(controllerParams),
      middleParamTypeNames: names(middleParams),
      classNames: [DiProbeController.name, MiddleService.name, LeafService.name],
      bun: Bun.version,
    };
  }
}

@Module({ controllers: [DiProbeController], providers: [MiddleService, LeafService] })
export class DiProbeModule {}
