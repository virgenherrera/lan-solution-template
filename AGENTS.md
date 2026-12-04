# AGENTS.md

Greenfield rebuild of a LAN solution, kept as a reference of what can and cannot be done (start at `docs/reference/README.md`). Previous tree: git tag `archive/pre-bun-reset` (read with `git show archive/pre-bun-reset:<path>`).

## Read first

1. `docs/README.md`: reading order of the docs. `docs/` is the single source of truth: `docs/architecture/invariants.md` (the architecture rules), `docs/product-scope.md`, `docs/engineering-rules.md`, `docs/architecture/overview.md`, the ADRs and `docs/roadmap.md`.
2. The pre-reset findings and the Bun POC brief were folded into `docs/` and removed. `git show 736363e:FINDINGS.md` still reads the findings.
3. `odd/tasks/bun-nx-greenfield.md` (local, git-ignored): plan, specs S1-S11 and the user's verbatim requests.

## Direction (in force since 2026-11-27)

- Nx is the monorepo tool; running the project must not require a prior build step.
- Runtime and single-binary target: Bun `build --compile`, accepted on 2026-11-28 after gates G1-G4 passed. Decision, build rules and what is not verified: `docs/architecture/adr/ADR-001-bun-compile-runtime.md`.
- SQLite loads no extension: vector search is an exact TypeScript scan (same ADR). SQLite is the only database engine: the reference targets small LAN devices where a single-file embedded database is the engine (owner's decision; overhead of a database server: not measured), and running a database server is out of scope. PostgreSQL was removed from the tree (2026-12-03); it is readable at commit `436bd44`.
- Nobody consumes this reference yet: no backward compatibility.

## Rules

- Evidence before docs. A doc states a fact only if a command or test in the repo reproduces it. Anything unmeasured is written "not verified". No "maybe".
- Docs and code change in the same commit. A drift between them is a defect.
- Parity before rewriting. When work reproduces or replaces something that existed (the owner says "like main", or the old tree is discarded), read the old files at `archive/pre-bun-reset` first, list the structural rules they guaranteed (what is compiled, what is a bundle, what loads what, process model) and get the owner's approval of that list as specs before writing code. A passing capability gate is not parity. The rules in force are `docs/architecture/invariants.md`; a change that breaks one needs the owner's approval first.
- State before git. Before creating a branch or a pull request, run `git branch -a` and `gh pr list` and reuse what exists for the same work. Never open a second branch or PR for work that has one; ask when unsure.
- Scripts follow the echo system in `docs/quality-gates.md`: the root forwards through Nx, each project defines the same target name, hooks and lint-staged call `pnpm run <name>` only. The pre-push hook runs `test:static` and `test:types:quick` (types without desktop; see `docs/quality-gates.md`). The type check target is `test:types`, not `typecheck`.
- Generate every project file with its official CLI via `pnpm dlx` (`nx`, `@nestjs/cli`, `@angular/cli`, `@tauri-apps/cli`). Run `--help` when a CLI is unknown. Hand-edit only where no CLI exists, and list that edit in the slice result. Delete generated `*.spec.ts` in the same commit.
- Allowed tooling is a whitelist: the project's own tools (`bun`, `node`, `pnpm`, `nx`), `bash`, and packages run through `pnpm dlx`; plus, only for the desktop shell and installer slices, the Rust toolchain (`cargo`, `rustc`, and `cargo deny` pinned to cargo-deny 0.19.4 for the Rust audit echo, added 2026-11-30), `pkgbuild`, `productbuild`, `codesign` and `docker` (only for the Linux timing runs of `tools/spikes/p7-vectors`). Added 2026-11-28 by the human decision to finish the whole template. Nothing else, for scripts, one-offs and checks alike (no Python, Perl, Ruby or similar).
- Use `pnpm` and `pnpm dlx` only. Pin every dependency to an exact version (no `^` or `~`). Brotli stays banned (gzip if compression is needed).
- E2E suites live in `tests/<suite>` (`tests/api-gateway`, `tests/desktop`), never under `apps/`. `apps/` holds only runnable products; `libs/` holds reusable commons (`libs/config`, `libs/tls`, workspace packages with no build step); `tools/` holds build tools and is created when the first one arrives.
- Tests: only app-level black-box E2E through the assembled app. No unit or integration suites. Mock only system edges, assert with spies (`toHaveBeenCalledTimes`, `toHaveBeenCalledWith`, `not.toHaveBeenCalled`). The database stays real (SQLite file in a temp base). One Arrange, Act, Assert flow per test.
- Never commit to `main`. Commit freely on a feature branch with Conventional Commits (`feat`, `fix`, `docs`, `chore`, `task`, `spike`): imperative lowercase subject up to 72 characters, short description, then bullets. No `Co-Authored-By` and no AI attribution.
- Push, pull request, `gh` and any other GitHub write need explicit user approval.
- Branch prefixes: `major/`, `minor/`, `fix/`, `docs/`, `chore/`.
- Technical artifacts (code, docs, commits) are in English. Replies to the human are in the human's language.
- A brief that builds binaries, worktrees or containers makes the agent delete the artifacts when done, run `df` before and after, and keep scratch under about 1 GB.
- When the human interrupts, stop and launch nothing until told.
- Cost discipline for agents: reading files and mapping code goes to `gentle-ai-explore` (Haiku, low effort), never to a writer or the parent. At most 2 writers run at once. Before launching several agents, state the count and model to the human. Routing lives in `.pi/gentle-ai/models.json` (personal, git-ignored).
