import { Module } from '@nestjs/common';
import { BranchNameCommand } from './commands/branch-name.command.js';
import { CompileSeaCommand } from './commands/compile-sea.command.js';
import { DbParityCommand } from './commands/db-parity.command.js';
import { DocsLintCommand } from './commands/docs-lint.command.js';
import { E2eDesktopCommand } from './commands/e2e-desktop.command.js';
import { GenerateCertsCommand } from './commands/generate-certs.command.js';
import { InstallerBuildCommand } from './commands/installer-build.command.js';
import { InstallerMacosCommand } from './commands/installer-macos.command.js';
import { PackMigrationsCommand } from './commands/pack-migrations.command.js';
import { SmokeSeaCommand } from './commands/smoke-sea.command.js';
import { SmokeDevCommand } from './commands/smoke-dev.command.js';
import { SmokePgCommand } from './commands/smoke-pg.command.js';
import { StageSidecarCommand } from './commands/stage-sidecar.command.js';
import { TestFilterCommand } from './commands/test-filter.command.js';
import { TrustCaCommand } from './commands/trust-ca.command.js';
import { VerifyPlatformCommand } from './commands/verify-platform.command.js';
import { VersionCheckCommand } from './commands/version-check.command.js';
import { NodeEngineService } from './sea/node-engine.service.js';
import { SeaAssetsService } from './sea/sea-assets.service.js';
import { SeaBundlerService } from './sea/sea-bundler.service.js';
import { SeaDependenciesService } from './sea/sea-dependencies.service.js';
import { SeaPaths } from './sea/sea-paths.service.js';
import { SeaTargetService } from './sea/sea-target.service.js';
import { MacosPkgService } from './services/macos-pkg.service.js';
import { MigrationPackService } from './services/migration-pack.service.js';
import { RepoRoot } from './services/repo-root.service.js';

@Module({
  providers: [
    BranchNameCommand,
    CompileSeaCommand,
    DbParityCommand,
    DocsLintCommand,
    E2eDesktopCommand,
    GenerateCertsCommand,
    InstallerBuildCommand,
    InstallerMacosCommand,
    PackMigrationsCommand,
    SmokeSeaCommand,
    SmokeDevCommand,
    SmokePgCommand,
    StageSidecarCommand,
    TestFilterCommand,
    TrustCaCommand,
    VerifyPlatformCommand,
    VersionCheckCommand,
    RepoRoot,
    MacosPkgService,
    MigrationPackService,
    NodeEngineService,
    SeaAssetsService,
    SeaBundlerService,
    SeaDependenciesService,
    SeaPaths,
    SeaTargetService,
  ],
})
export class ToolsCliModule {}
