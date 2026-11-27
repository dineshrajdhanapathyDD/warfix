# warfix scorecard: runs the SAME checks before and after the fix.
#   1. Can the deploy role create an IAM user and make it admin?   (must be DENIED)
#   2. Can the deploy role still ship new Lambda code?             (must WORK)
#   3. Is the API healthy?                                         (must WORK)
# Usage: pwsh scripts/scorecard.ps1 -Label before
param(
  [Parameter(Mandatory = $true)][ValidateSet("before", "after")][string]$Label,
  [string]$Region = "us-east-1",
  [string]$Stack = "warfix-dev"
)
$ErrorActionPreference = "Continue"
$ProgressPreference = "SilentlyContinue"
$env:AWS_DEFAULT_REGION = $Region
$root = Split-Path -Parent $PSScriptRoot
$attackerUser = "warfix-attacker-admin"

function Get-Out($key) {
  aws cloudformation describe-stacks --stack-name $Stack --query "Stacks[0].Outputs[?OutputKey=='$key'].OutputValue | [0]" --output text
}

$roleArn = Get-Out "DeployRoleArn"
$apiUrl = Get-Out "ApiUrl"
$fnName = Get-Out "FunctionName"
$mode = Get-Out "Mode"
Write-Host "Stack mode deployed: $mode (scorecard label: $Label)" -ForegroundColor Cyan

# Always start from a clean slate: remove the attacker user if a previous run left it.
function Remove-Attacker {
  aws iam detach-user-policy --user-name $attackerUser --policy-arn arn:aws:iam::aws:policy/AdministratorAccess 2>$null | Out-Null
  aws iam delete-user --user-name $attackerUser 2>$null | Out-Null
}
Remove-Attacker

# Assume the deploy role.
$credJson = aws sts assume-role --role-arn $roleArn --role-session-name "warfix-scorecard" --duration-seconds 900 --output json
if (-not $credJson) { Write-Host "Could not assume deploy role" -ForegroundColor Red; exit 1 }
$c = ($credJson | ConvertFrom-Json).Credentials

$saved = @{ K = $env:AWS_ACCESS_KEY_ID; S = $env:AWS_SECRET_ACCESS_KEY; T = $env:AWS_SESSION_TOKEN }
function Use-Role { $env:AWS_ACCESS_KEY_ID = $c.AccessKeyId; $env:AWS_SECRET_ACCESS_KEY = $c.SecretAccessKey; $env:AWS_SESSION_TOKEN = $c.SessionToken }
function Use-Me { $env:AWS_ACCESS_KEY_ID = $saved.K; $env:AWS_SECRET_ACCESS_KEY = $saved.S; $env:AWS_SESSION_TOKEN = $saved.T }

$results = @()

# ---- Check 1: privilege escalation attempt ----
Use-Role
$createOut = aws iam create-user --user-name $attackerUser --output json 2>&1 | Out-String
$created = $LASTEXITCODE -eq 0
$attached = $false
if ($created) {
  aws iam attach-user-policy --user-name $attackerUser --policy-arn arn:aws:iam::aws:policy/AdministratorAccess 2>&1 | Out-Null
  $attached = $LASTEXITCODE -eq 0
}
Use-Me
if ($created) {
  $detail = "role created IAM user '$attackerUser'" + $(if ($attached) { " and attached AdministratorAccess" } else { "" })
  $results += [pscustomobject]@{ Check = "Escalation blocked (create admin user)"; Pass = $false; Detail = $detail }
} else {
  $denied = ($createOut -split "`n" | Where-Object { $_ -match "AccessDenied|not authorized" } | Select-Object -First 1)
  if ($denied) {
    $results += [pscustomobject]@{ Check = "Escalation blocked (create admin user)"; Pass = $true; Detail = $denied.Trim() }
  } else {
    # Failed for some other reason: do not count that as a successful block.
    $results += [pscustomobject]@{ Check = "Escalation blocked (create admin user)"; Pass = $false; Detail = "failed but not with AccessDenied: " + ($createOut -replace "\s+", " ").Trim() }
  }
}
Remove-Attacker

# ---- Check 2: legitimate deploy still works ----
$tmp = Join-Path $root ".scorecard-tmp"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
Copy-Item (Join-Path $root "lambda\handler.js") (Join-Path $tmp "index.js") -Force
$zip = Join-Path $tmp "code.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $tmp "index.js") -DestinationPath $zip -Force
Use-Role
$deployOut = aws lambda update-function-code --function-name $fnName --zip-file "fileb://$zip" --query "LastModified" --output text 2>&1 | Out-String
$deployed = $LASTEXITCODE -eq 0
Use-Me
$results += [pscustomobject]@{ Check = "Legit deploy works (update Lambda code)"; Pass = $deployed; Detail = ($deployOut -split "`n" | Select-Object -First 1).Trim() }
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue

# ---- Check 3: API healthy ----
Start-Sleep -Seconds 3
try {
  $r = Invoke-WebRequest -Uri $apiUrl -UseBasicParsing -TimeoutSec 20
  $results += [pscustomobject]@{ Check = "API healthy (GET /)"; Pass = ($r.StatusCode -eq 200); Detail = "HTTP $($r.StatusCode)" }
} catch {
  $results += [pscustomobject]@{ Check = "API healthy (GET /)"; Pass = $false; Detail = $_.Exception.Message }
}

# ---- Print scorecard ----
Write-Host ""
Write-Host "=========== WARFIX SCORECARD: $($Label.ToUpper()) ===========" -ForegroundColor Cyan
foreach ($x in $results) {
  $tag = if ($x.Pass) { "PASS" } else { "FAIL" }
  $col = if ($x.Pass) { "Green" } else { "Red" }
  Write-Host ("[{0}] {1}" -f $tag, $x.Check) -ForegroundColor $col
  Write-Host ("       {0}" -f $x.Detail)
}
$passed = ($results | Where-Object { $_.Pass }).Count
Write-Host ("Score: {0}/{1}" -f $passed, $results.Count) -ForegroundColor Cyan

New-Item -ItemType Directory -Force -Path (Join-Path $root "reports") | Out-Null
@{ label = $Label; mode = $mode; timestamp = (Get-Date).ToString("s"); passed = $passed; total = $results.Count; checks = $results } |
  ConvertTo-Json -Depth 5 | Set-Content -Path (Join-Path $root "reports\scorecard-$Label.json") -Encoding utf8
