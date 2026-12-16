param(
    [string]$ProjectId = "onyxchan-gateway",
    [string]$Region = "us-central1",
    [string]$RepoName = "onyx-vision",
    [string]$BucketName = "onyxchan-gateway-models",
    [string]$Tag = "v1",
    [string]$ServicesSa = "",
    [string]$JobsSa = "",
    [switch]$DryRun = $true
)

$ErrorActionPreference = "Stop"

$CloudVisionRoot = Split-Path -Parent $PSScriptRoot
if (-not $ServicesSa) {
    $ServicesSa = "onyx-vision-sa@$ProjectId.iam.gserviceaccount.com"
}
if (-not $JobsSa) {
    $JobsSa = "onyx-jobs-sa@$ProjectId.iam.gserviceaccount.com"
}
$RegistryBase = "$Region-docker.pkg.dev/$ProjectId/$RepoName"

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

Write-Host "=== Onyx Cloud Vision Deployment (Project=$ProjectId, Region=$Region, Tag=$Tag, DryRun=$DryRun) ===" -ForegroundColor Yellow

# 1. Artifact Registry & GCS Weights Bucket
Invoke-Gcloud @(
    "artifacts", "repositories", "create", $RepoName,
    "--project=$ProjectId",
    "--location=$Region",
    "--repository-format=docker",
    "--description=Onyx Cloud Vision and Batch containers",
    "--quiet"
)

Invoke-Gcloud @(
    "storage", "buckets", "create", "gs://$BucketName",
    "--project=$ProjectId",
    "--location=$Region",
    "--default-storage-class=STANDARD",
    "--uniform-bucket-level-access",
    "--public-access-prevention",
    "--quiet"
)

# 2. Build container images via Cloud Build (context = cloud-vision/)
$builds = @(
    @{ Name = "onyx-seg-gpu"; Config = (Join-Path $CloudVisionRoot "segsvc\cloudbuild.yaml") },
    @{ Name = "onyx-iopaint-gpu"; Config = (Join-Path $CloudVisionRoot "iopaint\cloudbuild.yaml") },
    @{ Name = "onyx-batch-cpu"; Config = (Join-Path $CloudVisionRoot "batch-orchestrator\cloudbuild.yaml") },
    @{ Name = "onyx-resegment-job"; Config = (Join-Path $CloudVisionRoot "jobs\cloudbuild.resegment.yaml") },
    @{ Name = "onyx-hunyuan3d-job"; Config = (Join-Path $CloudVisionRoot "jobs\cloudbuild.hunyuan3d.yaml") }
)

foreach ($b in $builds) {
    $img = "${RegistryBase}/$($b.Name):$Tag"
    Invoke-Gcloud @(
        "builds", "submit", $CloudVisionRoot,
        "--project=$ProjectId",
        "--region=$Region",
        "--config=$($b.Config)",
        "--substitutions=_IMAGE=$img",
        "--quiet"
    )
}

# 3. Deploy Cloud Run L4 GPU Service: onyx-seg-gpu
Invoke-Gcloud @(
    "run", "deploy", "onyx-seg-gpu",
    "--project=$ProjectId",
    "--region=$Region",
    "--image=${RegistryBase}/onyx-seg-gpu:$Tag",
    "--service-account=$ServicesSa",
    "--gpu=1",
    "--gpu-type=nvidia-l4",
    "--no-gpu-zonal-redundancy",
    "--cpu=4",
    "--memory=16Gi",
    "--min-instances=0",
    "--max-instances=2",
    "--concurrency=4",
    "--timeout=300",
    "--add-volume=name=models,type=cloud-storage,bucket=$BucketName",
    "--add-volume-mount=volume=models,mount-path=/models",
    "--set-env-vars=AUTH_REQUIRED=1,SEGSVC_SAM=sam3,U2NET_HOME=/models/u2net,HF_HOME=/models/hf,TORCH_HOME=/models/torch",
    "--set-secrets=SUPABASE_ANON_KEY=SUPABASE_ANON_KEY:latest,HF_TOKEN=HF_TOKEN:latest",
    "--allow-unauthenticated",
    "--quiet"
)

# 4. Deploy Cloud Run L4 GPU Service: onyx-iopaint-gpu
Invoke-Gcloud @(
    "run", "deploy", "onyx-iopaint-gpu",
    "--project=$ProjectId",
    "--region=$Region",
    "--image=${RegistryBase}/onyx-iopaint-gpu:$Tag",
    "--service-account=$ServicesSa",
    "--gpu=1",
    "--gpu-type=nvidia-l4",
    "--no-gpu-zonal-redundancy",
    "--cpu=4",
    "--memory=16Gi",
    "--min-instances=0",
    "--max-instances=2",
    "--concurrency=2",
    "--timeout=300",
    "--add-volume=name=models,type=cloud-storage,bucket=$BucketName",
    "--add-volume-mount=volume=models,mount-path=/models",
    "--set-env-vars=AUTH_REQUIRED=1,IOPAINT_MODEL_DIR=/models/iopaint,TORCH_HOME=/models/torch",
    "--set-secrets=SUPABASE_ANON_KEY=SUPABASE_ANON_KEY:latest",
    "--allow-unauthenticated",
    "--quiet"
)

# 5. Deploy Always-Free CPU Service: onyx-batch-cpu
Invoke-Gcloud @(
    "run", "deploy", "onyx-batch-cpu",
    "--project=$ProjectId",
    "--region=$Region",
    "--image=${RegistryBase}/onyx-batch-cpu:$Tag",
    "--service-account=$ServicesSa",
    "--cpu=2",
    "--memory=2Gi",
    "--min-instances=0",
    "--max-instances=4",
    "--concurrency=8",
    "--timeout=600",
    "--set-env-vars=AUTH_REQUIRED=1,GCP_PROJECT=$ProjectId,GCP_REGION=$Region",
    "--set-secrets=SUPABASE_ANON_KEY=SUPABASE_ANON_KEY:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest",
    "--allow-unauthenticated",
    "--quiet"
)

# 6. Deploy Cloud Run L4 GPU Jobs (scale-to-zero after completion)
Invoke-Gcloud @(
    "run", "jobs", "deploy", "onyx-resegment-job",
    "--project=$ProjectId",
    "--region=$Region",
    "--image=${RegistryBase}/onyx-resegment-job:$Tag",
    "--service-account=$JobsSa",
    "--gpu=1",
    "--gpu-type=nvidia-l4",
    "--no-gpu-zonal-redundancy",
    "--cpu=4",
    "--memory=16Gi",
    "--tasks=4",
    "--parallelism=2",
    "--task-timeout=3600",
    "--max-retries=1",
    "--add-volume=name=models,type=cloud-storage,bucket=$BucketName",
    "--add-volume-mount=volume=models,mount-path=/models",
    "--set-env-vars=WORKBOOK=v826,DRY_RUN=1,INCLUDE_VEINS=1,SEGSVC_SAM=sam3,U2NET_HOME=/models/u2net,HF_HOME=/models/hf",
    "--set-secrets=SUPABASE_SERVICE_ROLE_KEY=SUPABASE_SERVICE_ROLE_KEY:latest,HF_TOKEN=HF_TOKEN:latest",
    "--quiet"
)

Invoke-Gcloud @(
    "run", "jobs", "deploy", "onyx-hunyuan3d-job",
    "--project=$ProjectId",
    "--region=$Region",
    "--image=${RegistryBase}/onyx-hunyuan3d-job:$Tag",
    "--service-account=$JobsSa",
    "--gpu=1",
    "--gpu-type=nvidia-l4",
    "--no-gpu-zonal-redundancy",
    "--cpu=4",
    "--memory=16Gi",
    "--tasks=4",
    "--parallelism=2",
    "--task-timeout=3600",
    "--max-retries=1",
    "--add-volume=name=models,type=cloud-storage,bucket=$BucketName",
    "--add-volume-mount=volume=models,mount-path=/models",
    "--set-env-vars=WORKBOOK=v826,DRY_RUN=1,HF_HOME=/models/hf,TORCH_HOME=/models/torch",
    "--set-secrets=SUPABASE_SERVICE_ROLE_KEY=SUPABASE_SERVICE_ROLE_KEY:latest,HF_TOKEN=HF_TOKEN:latest",
    "--quiet"
)

# 7. Allow onyx-batch-cpu (ServicesSa) to trigger the GPU batch jobs
Invoke-Gcloud @(
    "run", "jobs", "add-iam-policy-binding", "onyx-resegment-job",
    "--project=$ProjectId",
    "--region=$Region",
    "--member=serviceAccount:$ServicesSa",
    "--role=roles/run.invoker",
    "--quiet"
)

Invoke-Gcloud @(
    "run", "jobs", "add-iam-policy-binding", "onyx-hunyuan3d-job",
    "--project=$ProjectId",
    "--region=$Region",
    "--member=serviceAccount:$ServicesSa",
    "--role=roles/run.invoker",
    "--quiet"
)

Write-Host "Deployment plan complete. (DryRun=$DryRun)" -ForegroundColor Yellow
