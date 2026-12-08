import 'reflect-metadata';
import { dirname, join } from 'node:path';
import {
  Inject,
  Injectable,
  Module,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

const SERVICES = ['gateway', 'extension-host'] as const;
const ONE_SHOTS = ['migrate'] as const;
const ROLES: readonly string[] = [...SERVICES, ...ONE_SHOTS];
const BINARY_DIR = dirname(process.execPath);

type Child = ReturnType<typeof Bun.spawn>;

@Injectable()
class RoleLoader {
  async load(id: string): Promise<void> {
    await import(join(BINARY_DIR, 'services', `${id}.js`));
  }
}

@Injectable()
class ChildRegistry {
  private readonly children = new Map<string, Child>();
  set(id: string, child: Child): void {
    this.children.set(id, child);
  }
  get(id: string): Child | undefined {
    return this.children.get(id);
  }
  all(): Child[] {
    return [...this.children.values()];
  }
}

// at most `max` restarts inside `windowMs`
@Injectable()
class RestartBudget {
  private readonly stamps: number[] = [];
  private readonly max = 5;
  private readonly windowMs = 60_000;
  take(now = Date.now()): boolean {
    while (this.stamps.length > 0 && now - this.stamps[0]! > this.windowMs)
      this.stamps.shift();
    if (this.stamps.length >= this.max) return false;
    this.stamps.push(now);
    return true;
  }
}

@Injectable()
class Spawner {
  constructor(
    @Inject(ChildRegistry) private readonly registry: ChildRegistry,
  ) {}

  spawn(id: string, onExit: (code: number | null) => void): Child {
    const child = Bun.spawn([process.execPath, '--service', id], {
      stdin: 'ignore',
      stdout: 'inherit',
      stderr: 'inherit',
      ipc(message: { kind?: string }) {
        if (message.kind === 'ready') {
          console.log(`supervisor: ${id} ready pid=${child.pid}`);
          if (id === 'extension-host') child.send({ kind: 'ping' });
        }
        if (message.kind === 'pong')
          console.log(`supervisor: ${id} pong pid=${child.pid}`);
      },
    });
    this.registry.set(id, child);
    void child.exited.then((code) => {
      console.log(`supervisor: ${id} exited code=${code}`);
      onExit(code);
    });
    return child;
  }

  async runOnce(id: string): Promise<number> {
    const child = Bun.spawn([process.execPath, '--service', id], {
      stdin: 'ignore',
      stdout: 'inherit',
      stderr: 'inherit',
    });
    return child.exited;
  }
}

@Injectable()
class SupervisorService implements OnApplicationBootstrap, OnModuleDestroy {
  private stopping = false;

  constructor(
    @Inject(Spawner) private readonly spawner: Spawner,
    @Inject(ChildRegistry) private readonly registry: ChildRegistry,
    @Inject(RestartBudget) private readonly budget: RestartBudget,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const migrated = await this.spawner.runOnce('migrate');
    console.log(`supervisor: migrate exit=${migrated}`);
    if (migrated !== 0) process.exit(migrated);
    for (const id of SERVICES) this.start(id);
    console.log(`supervisor: started pid=${process.pid}`);
  }

  private start(id: string): void {
    this.spawner.spawn(id, (code) => {
      if (this.stopping) return;
      if (!this.budget.take()) {
        console.log(`supervisor: ${id} restart budget exhausted`);
        return;
      }
      console.log(`supervisor: restarting ${id} after code=${code}`);
      this.start(id);
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    const children = this.registry.all();
    for (const child of children)
      if (child.exitCode === null) child.send({ kind: 'shutdown' });
    await Promise.race([
      Promise.all(children.map((child) => child.exited)),
      Bun.sleep(5000),
    ]);
    for (const child of children) child.kill();
  }
}

@Module({
  providers: [
    RoleLoader,
    ChildRegistry,
    RestartBudget,
    Spawner,
    SupervisorService,
  ],
})
class SupervisorModule {}

// role = child: the loader runs inside the Nest context, the module's supervisor service is not started
@Injectable()
class RoleRunner implements OnApplicationBootstrap {
  static id = '';
  constructor(@Inject(RoleLoader) private readonly loader: RoleLoader) {}
  async onApplicationBootstrap(): Promise<void> {
    await this.loader.load(RoleRunner.id);
  }
}

@Module({ providers: [RoleLoader, RoleRunner] })
class RoleModule {}

const args = process.argv.slice(2);
if (args.length === 0) {
  const app = await NestFactory.createApplicationContext(SupervisorModule, {
    logger: ['error', 'warn'],
  });
  const stop = async (): Promise<void> => {
    await app.close();
    process.exit(0);
  };
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.on(signal, () => void stop());
} else if (
  args.length === 2 &&
  args[0] === '--service' &&
  ROLES.includes(args[1]!)
) {
  RoleRunner.id = args[1]!;
  await NestFactory.createApplicationContext(RoleModule, {
    logger: ['error', 'warn'],
  });
} else {
  process.stderr.write(`usage: runtime [--service ${ROLES.join('|')}]\n`);
  process.exit(2);
}
