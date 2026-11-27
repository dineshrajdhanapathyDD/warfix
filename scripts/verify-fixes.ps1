# Verifies the follow-up fixes against the deployed account. Writes results to verify-fixes.out.txt.
# Creates short-lived test notes and deletes them (and checks that they are gone). Needs AWS credentials for the account.
param([string]$NotesUrl = "https://0tknschy1k.execute-api.us-east-1.amazonaws.com/dev/")
$ErrorActionPreference = "Continue"
$ProgressPreference = "SilentlyContinue"
$o = @()

foreach ($f in "warfix-dev-notes-fn", "warfix-dev-live-fn") {
  $o += "architecture $f = " + (aws lambda get-function-configuration --function-name $f --query "Architectures" --output text)
}

$alarms = aws cloudwatch describe-alarms --alarm-name-prefix warfix-dev --query "MetricAlarms[].[AlarmName,StateValue,length(AlarmActions)]" --output json | ConvertFrom-Json
foreach ($a in $alarms) { $o += "alarm $($a[0]) state=$($a[1]) notification-actions=$($a[2])" }

$key = "verify-" + [guid]::NewGuid().ToString("N").Substring(0, 16)
$headers = @{ "Idempotency-Key" = $key }
$body = '{"text":"idempotency check"}'
$r1 = Invoke-WebRequest -Method Post -Uri $NotesUrl -ContentType "application/json" -Body $body -Headers $headers -UseBasicParsing
$r2 = Invoke-WebRequest -Method Post -Uri $NotesUrl -ContentType "application/json" -Body $body -Headers $headers -UseBasicParsing
$o += "POST with key, first call:  HTTP $($r1.StatusCode)"
$o += "POST with key, second call: HTTP $($r2.StatusCode) body=$($r2.Content)"
try {
  Invoke-WebRequest -Method Post -Uri $NotesUrl -ContentType "application/json" -Body $body -Headers @{ "Idempotency-Key" = "bad" } -UseBasicParsing | Out-Null
  $o += "malformed key: accepted (UNEXPECTED)"
} catch { $o += "malformed key: HTTP " + [int]$_.Exception.Response.StatusCode }

$count = @((Invoke-RestMethod -Uri $NotesUrl).notes | Where-Object { $_.id -eq $key }).Count
$o += "notes stored for this key after two POSTs: $count"

# Cleanup: pass the key as a file, because PowerShell strips quotes from inline JSON arguments.
$keyFile = Join-Path $env:TEMP "warfix-key.json"
[System.IO.File]::WriteAllText($keyFile, (@{ pk = @{ S = "NOTE" }; id = @{ S = $key } } | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
aws dynamodb delete-item --table-name warfix-dev-notes --key "file://$keyFile" 2>&1 | Out-Null
Remove-Item $keyFile -ErrorAction SilentlyContinue
$left = @((Invoke-RestMethod -Uri $NotesUrl).notes | Where-Object { $_.id -eq $key }).Count
$o += "notes left after cleanup: $left"

$o | Set-Content -Path (Join-Path (Split-Path -Parent $PSScriptRoot) "verify-fixes.out.txt") -Encoding utf8
