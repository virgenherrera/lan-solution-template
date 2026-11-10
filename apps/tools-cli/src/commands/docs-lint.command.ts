import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { Command, CommandRunner } from 'nest-commander';
import { EXIT_CODE } from 'service-registry';
import { ExitError } from '../constants/exit-error.js';
import { RepoRoot } from '../services/repo-root.service.js';

// Docs drift lint (REQ-ECO-01: the root `docs:lint` script delegates through Nx to the `docs:lint` target of this package).
// Only objectively checkable rules; each finding prints as `path:line: message` and any finding exits 1.
//   1. Relative markdown links in docs/ and README.md must point to an existing file or directory.
//   2. A REQ id may appear in the `ids` list of one doc only in docs/meta.toon.
//   3. Every `sh` block of the Checks section in docs/standards/README.md runs as written and must exit 0.
// Usage: pnpm run docs:lint   (no arguments).
const STANDARDS = 'docs/standards/README.md';
const LINK = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i;

@Command({
  name: 'docs-lint',
  description:
    'Fail on broken relative doc links, duplicate id definers and failing documented checks (REQ-ECO-01).',
  arguments: '[ignored...]',
  allowUnknownOptions: true,
  allowExcessArgs: true,
})
@Injectable()
export class DocsLintCommand extends CommandRunner {
  constructor(private readonly root: RepoRoot) {
    super();
  }

  override run(): Promise<void> {
    const findings = [
      ...this.brokenLinks(),
      ...this.duplicateIds(),
      ...this.documentedChecks(),
    ];
    for (const finding of findings) process.stderr.write(`${finding}\n`);
    if (findings.length > 0) {
      process.stderr.write(`docs-lint: ${findings.length} finding(s)\n`);
      throw new ExitError(EXIT_CODE.startupFailed);
    }
    process.stdout.write('docs-lint: ok\n');
    return Promise.resolve();
  }

  private git(args: string[]): string {
    const result = spawnSync('git', args, {
      cwd: this.root.path,
      encoding: 'utf8',
    });
    if (result.status !== 0) {
      process.stderr.write(`docs-lint: git ${args[0]} failed\n`);
      throw new ExitError(EXIT_CODE.startupFailed);
    }
    return result.stdout;
  }

  // Rule 1. Links inside code fences and inline code are examples, not links.
  private brokenLinks(): string[] {
    const files = this.git(['ls-files', 'docs/*.md', 'README.md'])
      .split('\n')
      .filter((file) => file !== '');
    const findings: string[] = [];
    for (const file of files) {
      let fenced = false;
      const lines = readFileSync(join(this.root.path, file), 'utf8').split(
        '\n',
      );
      lines.forEach((line, index) => {
        if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
        if (fenced) return;
        for (const match of line.replace(/`[^`]*`/g, '').matchAll(LINK)) {
          const target = (match[1] ?? '').split('#')[0]?.split('?')[0] ?? '';
          if (target === '' || EXTERNAL.test(match[1] ?? '')) continue;
          const path = resolve(
            this.root.path,
            dirname(file),
            decodeURI(target),
          );
          if (!existsSync(path)) {
            findings.push(`${file}:${index + 1}: broken link ${match[1]}`);
          }
        }
      });
    }
    return findings;
  }

  // Rule 2. The `toon` CLI is the documented reader of docs/meta.toon (docs/standards/README.md, Metadata block v1).
  private duplicateIds(): string[] {
    const decoded = spawnSync('toon', ['-d', 'docs/meta.toon'], {
      cwd: this.root.path,
      encoding: 'utf8',
    });
    if (decoded.status !== 0) {
      return ['docs/meta.toon:1: `toon -d` failed'];
    }
    const meta = JSON.parse(decoded.stdout) as {
      docs: { doc: string; ids: string[] }[];
    };
    const definers = new Map<string, string[]>();
    for (const { doc, ids } of meta.docs) {
      for (const id of ids)
        definers.set(id, [...(definers.get(id) ?? []), doc]);
    }
    return [...definers]
      .filter(([, docs]) => docs.length > 1)
      .flatMap(([id, docs]) =>
        docs.map((doc) => {
          const line = this.definitionLine(doc, id);
          return line === undefined
            ? `${doc}:${this.idsLine(doc)}: ${id} listed in ids but not found in body`
            : `${doc}:${line}: ${id} defined in ${docs.length} docs: ${docs.join(', ')}`;
        }),
      );
  }

  // meta.toon keeps no lines, so the definition is found in the body after the meta block: a bold opener (**ID or **Title (ID).**) or a table row that starts with the id.
  private definitionLine(doc: string, id: string): number | undefined {
    const lines = readFileSync(join(this.root.path, doc), 'utf8').split('\n');
    const start = lines.findIndex((line) => line.startsWith('-->')) + 1;
    const definition = new RegExp(
      `\\*\\*${id}\\b|\\(${id}\\)\\.\\*\\*|^\\|\\s*${id}\\s*\\|`,
    );
    const index = lines.findIndex(
      (line, i) => i >= start && definition.test(line),
    );
    return index >= 0 ? index + 1 : undefined;
  }

  // Line of the `ids` key in the meta block, where a missing definition is fixed.
  private idsLine(doc: string): number {
    const lines = readFileSync(join(this.root.path, doc), 'utf8').split('\n');
    return lines.findIndex((line) => line.startsWith('ids')) + 1 || 1;
  }

  // Rule 3. Reuse, not reimplement: the snippets in the Checks section are the checks.
  private documentedChecks(): string[] {
    const text = readFileSync(join(this.root.path, STANDARDS), 'utf8');
    const section = /^## Checks$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text);
    const body = section?.[1] ?? '';
    const lineAt = (offset: number): number =>
      text
        .slice(
          0,
          (section?.index ?? 0) +
            (section?.[0].length ?? 0) -
            body.length +
            offset,
        )
        .split('\n').length;
    const blocks = [...body.matchAll(/^```sh\n([\s\S]*?)^```/gm)];
    if (blocks.length === 0) {
      return [
        `${STANDARDS}:${lineAt(0)}: no sh block found in the Checks section`,
      ];
    }
    const findings: string[] = [];
    blocks.forEach((block, index) => {
      const result = spawnSync('bash', ['-c', block[1] ?? ''], {
        cwd: this.root.path,
        encoding: 'utf8',
      });
      if (result.status !== 0) {
        findings.push(
          `${STANDARDS}:${lineAt(block.index)}: Checks block ${index + 1} exit ${result.status}\n${result.stderr.trimEnd()}`,
        );
      }
    });
    return findings;
  }
}
