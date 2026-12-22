# Onyx Cloud Vision Deployment & Authorization Runbook

Target Project: `onyxchan-gateway` · Region: `us-central1` · Credits: Welcome Credit (expires `2027-01-10`) + monthly Google Developer Program Premium credits.

> **Security & Data Rules:**
> - All services enforce Supabase JWT + role checks (`Developer`, `Admin`, `ClientBoss`, `ClientAccounting`) in `shared/auth.py` — `--allow-unauthenticated` only allows HTTPS ingress so the browser/mobile client can send its Supabase Bearer JWT.
> - Final cutouts, SVGs, and cleaned photos go to **Google Drive only** via Apps Script. The GCS bucket (`gs://onyxchan-gateway-models`) stores only model weight caches and job reports/GLB intermediates.
> - Set a GCP Billing Budget alert (recommended: **MX$200/month**) before deploying GPU workloads.

---

## Step 1: Syntax Validation via `gcloud help`

Validate every leaf command used in `deploy_all.ps1` and `upload_weights.ps1`:

```powershell
gcloud help artifacts repositories create --quiet
gcloud help storage buckets create --quiet
gcloud help storage cp --quiet
gcloud help builds submit --quiet
gcloud help run deploy --quiet
gcloud help run jobs deploy --quiet
gcloud help run jobs execute --quiet
```

## Step 2: Parameter Verification

Confirm required parameters and flags before running:
- `--project=onyxchan-gateway` and `--region=us-central1` are passed explicitly on every command.
- `--gpu=1 --gpu-type=nvidia-l4 --no-gpu-zonal-redundancy --cpu=4 --memory=16Gi --min-instances=0 --max-instances=2` ensures true scale-to-zero ($0 idle) and caps max concurrent L4 spend.
- `--dry-run` / `-DryRun`: `gcloud run deploy` and `gcloud run jobs deploy` do not provide a `--dry-run` flag; previewing is enforced by `deploy_all.ps1` (`-DryRun:$true` default) and `upload_weights.ps1` (`-DryRun:$true` default).

## Step 3: Dry-Run Preview

Run both PowerShell scripts in default dry-run mode to inspect exact commands:

```powershell
pwsh -File .\cloud-vision\deploy\upload_weights.ps1 -DryRun
pwsh -File .\cloud-vision\deploy\deploy_all.ps1 -DryRun
```

## Step 4: Command Proposal & Explicit Owner Authorization

The operations below create billing-linked resources, Secret Manager versions, and IAM bindings. **Obtain explicit owner approval before running:**

1. **Create Secret Manager secrets** (never paste raw secrets into shell history; pipe via stdin):
   ```powershell
   gcloud secrets create SUPABASE_ANON_KEY --project=onyxchan-gateway --replication-policy=automatic --quiet
   gcloud secrets create SUPABASE_SERVICE_ROLE_KEY --project=onyxchan-gateway --replication-policy=automatic --quiet
   gcloud secrets create HF_TOKEN --project=onyxchan-gateway --replication-policy=automatic --quiet
   # Add versions interactively or via file/stdin:
   # gcloud secrets versions add SUPABASE_ANON_KEY --project=onyxchan-gateway --data-file=-
   # gcloud secrets versions add HF_TOKEN --project=onyxchan-gateway --data-file=-
   ```
   (`GEMINI_API_KEY` may already exist in `onyxchan-gateway`; verify with `gcloud secrets list --project=onyxchan-gateway --limit=20 --quiet`.)

2. **Grant least-privilege service account access**:
   - `onyx-vision-sa@onyxchan-gateway.iam.gserviceaccount.com` (HTTP services: `onyx-seg-gpu`, `onyx-iopaint-gpu`, `onyx-batch-cpu`):
     - `roles/secretmanager.secretAccessor` on `SUPABASE_ANON_KEY`, `HF_TOKEN`, `GEMINI_API_KEY` (never `SUPABASE_SERVICE_ROLE_KEY`)
     - `roles/storage.objectAdmin` on `gs://onyxchan-gateway-models`
     - `roles/run.invoker` on `onyx-resegment-job` and `onyx-hunyuan3d-job`
   - `onyx-jobs-sa@onyxchan-gateway.iam.gserviceaccount.com` (offline batch jobs: `onyx-resegment-job`, `onyx-hunyuan3d-job`):
     - `roles/secretmanager.secretAccessor` on `SUPABASE_SERVICE_ROLE_KEY`, `HF_TOKEN`
     - `roles/storage.objectAdmin` on `gs://onyxchan-gateway-models`

3. **Upload local weights & deploy**:
   ```powershell
   pwsh -File .\cloud-vision\deploy\upload_weights.ps1 -DryRun:$false
   pwsh -File .\cloud-vision\deploy\deploy_all.ps1 -DryRun:$false -Tag v1
   ```

4. **Capture live service URLs & paste into Onyx.mx Settings (or `.env.local`)**:
   ```powershell
   gcloud run services list --project=onyxchan-gateway --region=us-central1 --format="table(metadata.name,status.url)" --limit=10 --quiet
   ```

5. **Test pre-Jan-10 GPU jobs (dry-run first, then live)**:
   ```powershell
   gcloud run jobs execute onyx-resegment-job --project=onyxchan-gateway --region=us-central1 --wait --quiet
   # After reviewing /models/reports/resegment_task_*.json:
   gcloud run jobs execute onyx-resegment-job --project=onyxchan-gateway --region=us-central1 --update-env-vars=DRY_RUN=0,APPS_SCRIPT_TOKEN=<USER_JWT> --wait --quiet
   ```
