# Build and install

Run the helper with PowerShell 7 (`pwsh`) from the repository root. Stage the
bundled engines first using the setup instructions in [README.md](../README.md).

```powershell
npm run build:install
npm run build:install -- -Bump patch -NoInstall
npm run build:install -- -Version 0.6.1 -NoInstall
npm run build:install:bump
```

| Flag | Effect |
|---|---|
| `-Version X.Y.Z` | Set an explicit version; mutually exclusive with `-Bump`. |
| `-Bump patch\|minor\|major` | Increment the version from `package.json`. |
| `-NoInstall` | Package without launching the installer. |
| `-SkipChecks` | Skip typecheck, lint, tests, formatting, and Clippy. |
| `-NoBuild` | Update versions and lockfiles only. |

Version changes use `npm version` without install scripts or Git tags to keep
both npm manifests synchronized. Cargo updates workspace versions offline while
retaining locked dependencies. Update failures restore the original version
files and stop the script.

Unless `-SkipChecks` is passed, the helper runs the release validation suite
(see `docs/RELEASE_RUNBOOK.md`) before calling `npm run tauri -- build -- --locked`.
It verifies that the expected versioned x64 NSIS installer was rebuilt, then
launches it unless `-NoInstall` is passed.

See [Build a release](../README.md#build-a-release) for distribution checks and
installer output locations.

Run `npm run test:release` to verify version, lockfile, and installer selection
in temporary copies. This requires PowerShell 7 and cached Cargo dependencies.
