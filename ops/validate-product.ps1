[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$WorkerPath = Join-Path $RepoRoot "src\worker.tsx"
$DomainPath = Join-Path $RepoRoot "src\domain\cases.ts"
$MigrationPath = Join-Path $RepoRoot "migrations\0001_telemetry.sql"
$DataPath = Join-Path $RepoRoot "src\generated\cases.json"
$AppPath = Join-Path $RepoRoot "public\app.js"
$StylesPath = Join-Path $RepoRoot "public\styles.css"
$SourcePath = Join-Path $RepoRoot "SOURCE.md"
$BuilderPath = Join-Path $RepoRoot "scripts\build_cases.py"
$WranglerPath = Join-Path $RepoRoot "wrangler.jsonc"
$PublicDirectory = Join-Path $RepoRoot "public"

$RequiredFiles = @(
    "DECISIONS.md", "EXPERIMENT.md", "METRICS.md", "PRIVACY.md", "README.md", "SECURITY.md", "SOURCE.md", "STACK.md",
    ".github\workflows\ci.yml", "migrations\0001_telemetry.sql", "ops\product-metrics.ps1", "ops\product-metrics.sql",
    "ops\submit-indexnow.ps1", "public\app.js", "public\favicon.svg", "public\manifest.webmanifest", "public\styles.css",
    "public\og.svg", "public\robots.txt", "scripts\build_cases.py", "src\domain\cases.ts", "src\generated\cases.json", "src\worker.tsx"
)
foreach ($RelativePath in $RequiredFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot $RelativePath))) { throw "Missing required release file: $RelativePath" }
}

$Worker = Get-Content -Raw -LiteralPath $WorkerPath
$Domain = Get-Content -Raw -LiteralPath $DomainPath
$Migration = Get-Content -Raw -LiteralPath $MigrationPath
$App = Get-Content -Raw -LiteralPath $AppPath
$Styles = Get-Content -Raw -LiteralPath $StylesPath
$Source = Get-Content -Raw -LiteralPath $SourcePath
$Builder = Get-Content -Raw -LiteralPath $BuilderPath
$Wrangler = Get-Content -Raw -LiteralPath $WranglerPath
$ProductSurface = @($Worker, $App) -join "`n"

if (-not $Worker.Contains('class="docket-glyph"') -or -not $Worker.Contains('class="case-card"') -or -not $Worker.Contains('class="saved-shelf"')) { throw "Expected the docket-card visual system" }
if ($ProductSurface -match '(?i)public validation|success criteria|experiment|仮説|成功条件|市場スコア|移行候補|収益性') { throw "Research copy must not appear on the product surface" }
if ($Styles -match '(?i)gradient') { throw "Product CSS must not use gradients" }
if ($Styles -match '(?s)h1\s*\{[^}]*font-size:\s*(?:[4-9]\d|[1-9]\d{2})px') { throw "Primary heading is too large" }
if ($ProductSurface -match '(?i)innerHTML|eval\(|new Function') { throw "Case data must not be interpreted as markup or code" }
if (-not $Worker.Contains('app.post("/api/search"') -or -not $Worker.Contains('c.header("Cache-Control", "no-store")')) { throw "Search must use a non-cacheable POST API" }
if ($Worker -match '/search\?q=|URLSearchParams\(.+query') { throw "Search text must not enter URLs" }
if ($Migration -match '(?i)search_query|query_text|email|phone_number|telephone|advertising_id|password') { throw "Search, contact, advertising, and authentication data do not belong in storage" }
if (-not $Migration.Contains("CHECK(event_name IN") -or -not $Worker.Contains("35 * 86400")) { throw "Expected allowlisted telemetry and 35-day retention" }
if (-not $Domain.Contains('normalize("NFKC")') -or -not $Domain.Contains("needles.every")) { throw "Expected normalized multi-token case search" }
if (-not $Builder.Contains("robots.can_fetch") -or -not $Builder.Contains("time.sleep(1.0)") -or -not $Builder.Contains("EXPECTED_MINIMUM_CASES = 1_000")) { throw "Case builds must respect robots, pacing, and completeness" }
if (-not $Source.Contains("著作権法13条") -or -not $Source.Contains("www.courts.go.jp")) { throw "Official source and copyright boundary are incomplete" }
if ($ProductSurface -match '(?i)better-auth|betterAuth') { throw "Account authentication is not needed for a browser-only shelf" }
if ($Wrangler.Contains("00000000-0000-0000-0000-000000000000")) { throw "The production D1 database ID has not been configured" }
if ((Get-Item -LiteralPath (Join-Path $PublicDirectory "og.svg")).Length -lt 1500) { throw "Expected a product-specific OG SVG larger than 1.5 KB" }
if ((Get-Item -LiteralPath $AppPath).Length -lt 10000) { throw "Expected a substantial search and saved-shelf client" }

$Cases = Get-Content -Raw -LiteralPath $DataPath | ConvertFrom-Json
if ($Cases.Count -ne 1457) { throw "Expected 1,457 cases, found $($Cases.Count)" }
if (@($Cases | Group-Object id | Where-Object Count -gt 1).Count -ne 0) { throw "Case identifiers must be unique" }
if (@($Cases | Where-Object { $_.date -lt "2025-01-01" -or $_.date -gt "2026-08-01" }).Count -ne 0) { throw "Case date is outside the published scope" }
if (@($Cases | Where-Object { -not $_.detail_url.StartsWith("https://www.courts.go.jp/") -or -not $_.pdf_url.StartsWith("https://www.courts.go.jp/") }).Count -ne 0) { throw "Every source URL must remain on the official Courts origin" }

$KeyFiles = @(Get-ChildItem -LiteralPath $PublicDirectory -File | Where-Object { $_.Name -match "^[a-zA-Z0-9-]{8,128}\.txt$" })
if ($KeyFiles.Count -ne 1) { throw "Expected exactly one generated IndexNow key file, found $($KeyFiles.Count)" }
$Key = (Get-Content -Raw -LiteralPath $KeyFiles[0].FullName).Trim()
if ($Key -ne $KeyFiles[0].BaseName) { throw "IndexNow key file name and content do not match" }

Write-Output "Product release contract is satisfied"
