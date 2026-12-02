# Shared spike helpers

Helpers used by more than one probe folder go here. Each probe owns one subfolder (`p1-disk-remote/`, `p5-child-process/`, ...). The package is `@lan-solution-template/spikes` (`tools/spikes/package.json`); its `test:types` target type-checks the probe folders listed in `tsconfig.json`.
