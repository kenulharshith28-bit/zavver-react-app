$ErrorActionPreference = 'Stop'
$projectRootPath = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRootPath

$sqlTestPackagePath = Join-Path $env:TEMP 'zevvers-sql-test-tools/node_modules/@electric-sql/pglite'
if (!$env:ZONE_SQL_PGLITE_PATH -and (Test-Path -LiteralPath (Join-Path $sqlTestPackagePath 'package.json'))) {
  $env:ZONE_SQL_PGLITE_PATH = $sqlTestPackagePath
}
if (!$env:TASK_SQL_PGLITE_PATH -and (Test-Path -LiteralPath (Join-Path $sqlTestPackagePath 'package.json'))) {
  $env:TASK_SQL_PGLITE_PATH = $sqlTestPackagePath
}
if (!$env:ZONE_SQL_PGLITE_PATH) {
  Write-Output 'SQL integration tests will be skipped. See docs/MOBILE_FIXES.md to install the isolated PostgreSQL test tool.'
}

npx expo install --check
if ($LASTEXITCODE -ne 0) { throw 'Expo dependency compatibility check failed.' }
npx tsc --noEmit
if ($LASTEXITCODE -ne 0) { throw 'TypeScript check failed.' }
npx expo lint
if ($LASTEXITCODE -ne 0) { throw 'Lint failed.' }
node --test tests/*.test.cjs
if ($LASTEXITCODE -ne 0) { throw 'Automated tests failed.' }
npx --yes --package npm@10.9.8 npm ci --include=dev --dry-run --os=darwin --cpu=arm64 --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'macOS dependency lockfile validation failed.' }

Write-Output 'Local verification passed. Complete database deployment and physical-iPhone acceptance tests in docs/MOBILE_FIXES.md.'
Write-Output 'Build command: npx eas-cli@latest build --platform ios --profile adhoc --clear-cache --non-interactive'
