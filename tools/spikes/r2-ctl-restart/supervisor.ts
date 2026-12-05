import 'reflect-metadata';
import {
  Inject,
  Injectable,
  Module,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { unlinkSync } from 'node:fs';

const CTL_SOCK = process.env['CTL_SOCK'] ?? '/tmp/lan-ctl.sock';

const SERVICES = ['gateway', 'extension-host'] as const;

type Child = ReturnType<typeof Bun.spawn>;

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
  used(now = Date.now()): number {
    return this.stamps.filter((t) => now - t <= this.windowMs).length;
  }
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
  private readonly onDemand = new Set<string>();
  private ctl: { stop(): void } | undefined;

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
    this.openCtl();
    console.log(`supervisor: started pid=${process.pid}`);
  }

  private start(id: string): Child {
    return this.spawner.spawn(id, (code) => {
      if (this.stopping) return;
      if (this.onDemand.has(id)) return; // on-demand restart: the control channel respawns, no budget taken
      if (!this.budget.take()) {
        console.log(`supervisor: ${id} restart budget exhausted`);
        return;
      }
      console.log(`supervisor: restarting ${id} after code=${code}`);
      this.start(id);
    });
  }

  // `ctl restart <service>`: stop the child, wait for it, start a new one. Does not call RestartBudget.take().
  private async restart(id: string): Promise<string> {
    if (!(SERVICES as readonly string[]).includes(id))
      return `error: unknown service '${id}' (known: ${SERVICES.join(', ')})`;
    if (this.onDemand.has(id))
      return `error: restart of ${id} already in progress`;
    const old = this.registry.get(id);
    this.onDemand.add(id);
    try {
      if (old && old.exitCode === null) {
        old.kill('SIGTERM');
        const r = await Promise.race([
          old.exited,
          Bun.sleep(1500).then(() => 'timeout'),
        ]);
        if (r === 'timeout') {
          old.kill('SIGKILL');
          await old.exited;
        }
      }
    } finally {
      this.onDemand.delete(id);
    }
    const fresh = this.start(id);
    console.log(
      `supervisor: on-demand restart ${id} old=${old?.pid} new=${fresh.pid}`,
    );
    return `ok ${id} old=${old?.pid} new=${fresh.pid}`;
  }

  private status(): string {
    const pids: Record<string, number | undefined> = {};
    for (const id of SERVICES) pids[id] = this.registry.get(id)?.pid;
    return `ok ${JSON.stringify({ budget_used: this.budget.used(), pids })}`;
  }

  private openCtl(): void {
    try {
      unlinkSync(CTL_SOCK);
    } catch {
      // no stale socket
    }
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.ctl = Bun.listen<{ buf: string }>({
      unix: CTL_SOCK,
      socket: {
        open(socket) {
          socket.data = { buf: '' };
        },
        async data(socket, chunk) {
          socket.data.buf += chunk.toString();
          const nl = socket.data.buf.indexOf('\n');
          if (nl < 0) return;
          const [cmd, arg] = socket.data.buf.slice(0, nl).trim().split(/\s+/);
          let reply: string;
          if (cmd === 'restart' && arg) reply = await self.restart(arg);
          else if (cmd === 'status') reply = self.status();
          else
            reply = `error: unknown command '${cmd ?? ''}' (restart <service> | status)`;
          socket.write(reply + '\n');
          socket.end();
        },
      },
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    this.ctl?.stop();
    try {
      unlinkSync(CTL_SOCK);
    } catch {
      // already gone
    }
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
  providers: [ChildRegistry, RestartBudget, Spawner, SupervisorService],
})
class SupervisorModule {}

export async function runSupervisor(): Promise<void> {
  const app = await NestFactory.createApplicationContext(SupervisorModule, {
    logger: ['error', 'warn'],
  });
  const stop = async (): Promise<void> => {
    await app.close();
    process.exit(0);
  };
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.on(signal, () => void stop());
}
