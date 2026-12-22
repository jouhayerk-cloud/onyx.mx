param(
    [string]$ProjectId = "onyxchan-gateway",
    [string]$BucketName = "onyxchan-gateway-models",
    [string]$Region = "us-central1",
    [switch]$DryRun = $true
)

$ErrorActionPreference = "Stop"

$U2NetFile = Join-Path $env:USERPROFILE ".u2net\birefnet-general.onnx"
$Sam3Dir = Join-Path $env:USERPROFILE ".cache\huggingface\hub\models--facebook--sam3"

function Invoke-Gcloud {
    param([string[]]$ArgsList)
    $display = "gcloud " + ($ArgsList -join " ")
    if ($DryRun) {
        Write-Host "[DRY-RUN] $display" -ForegroundColor Cyan
    } else {
        Write-Host "[EXEC] $display" -ForegroundColor Green
        & gcloud @ArgsList
        if ($LASTEXITCODE -ne 0) {
            throw "Command failed ($LASTEXITCODE): $display"
        }
    }
}

Write-Host "=== Upload ML Weights to gs://$BucketName ($ProjectId / $Region) ===" -ForegroundColor Yellow

Invoke-Gcloud @(
    "storage", "buckets", "create", "gs://$BucketName",
    "--project=$ProjectId",
    "--location=$Region",
    "--default-storage-class=STANDARD",
    "--uniform-bucket-level-access",
    "--public-access-prevention",
    "--quiet"
)

if (Test-Path $U2NetFile) {
    Invoke-Gcloud @(
        "storage", "cp", $U2NetFile, "gs://$BucketName/u2net/birefnet-general.onnx",
        "--project=$ProjectId",
        "--quiet"
    )
} else {
    Write-Warning "Local BiRefNet file not found at $U2NetFile; service will download on first boot."
}

if (Test-Path $Sam3Dir) {
    Invoke-Gcloud @(
        "storage", "cp", "--recursive", $Sam3Dir, "gs://$BucketName/hf/hub/",
        "--project=$ProjectId",
        "--quiet"
    )
} else {
    Write-Warning "Local SAM 3 cache not found at $Sam3Dir; service will download via HF_TOKEN."
}

Write-Host "Done. (DryRun=$DryRun)" -ForegroundColor Yellow
