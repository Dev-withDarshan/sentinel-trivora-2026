param(
    [Parameter(Mandatory=$true)][string]$ProjectId,
    [string]$Region = "us-central1",
    [string]$ServiceName = "sentinel-ai",
    [string]$ArtifactRepo = "sentinel-ai",
    [switch]$InstanceBasedBilling
)

$ErrorActionPreference = "Stop"

Write-Host "=== Sentinel AI — Google Cloud Run Deployment (Phase 10) ===" -ForegroundColor Cyan
Write-Host "Target Project : $ProjectId"
Write-Host "Target Region  : $Region"
Write-Host "Service Name   : $ServiceName (single-instance max=1, min=0, IAM authenticated)"
Write-Host ""
Write-Host "NOTE: Cloud Run, Artifact Registry, Cloud Build, and Secret Manager may incur charges" -ForegroundColor Yellow
Write-Host "if usage exceeds Google Cloud Free Tier allowances." -ForegroundColor Yellow

$confirm = Read-Host "Type DEPLOY to confirm enabling APIs and deploying to Google Cloud"
if ($confirm -ne "DEPLOY") {
    Write-Host "Deployment cancelled by user. No cloud resources were created." -ForegroundColor Yellow
    exit 0
}

gcloud config set project $ProjectId
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com

$imageUri = "$Region-docker.pkg.dev/$ProjectId/$ArtifactRepo/$ServiceName:latest"

# Ensure Artifact Registry repository exists
gcloud artifacts repositories describe $ArtifactRepo --location=$Region 2>$null
if ($LASTEXITCODE -ne 0) {
    gcloud artifacts repositories create $ArtifactRepo --repository-format=docker --location=$Region --description="Sentinel AI container images"
}

Write-Host "Building container image via Cloud Build..." -ForegroundColor Cyan
gcloud builds submit --tag $imageUri .

$deployArgs = @(
    "run", "deploy", $ServiceName,
    "--image", $imageUri,
    "--region", $Region,
    "--platform", "managed",
    "--no-allow-unauthenticated",
    "--memory", "512Mi",
    "--cpu", "1",
    "--min-instances", "0",
    "--max-instances", "1",
    "--concurrency", "20",
    "--set-env-vars", "SENTINEL_ENV=cloud,SENTINEL_DB_PATH=/tmp/sentinel_memory.db",
    "--set-secrets", "GEMINI_API_KEY=gemini-api-key:latest,SENTINEL_OPERATOR_TOKEN=sentinel-operator-token:latest"
)

if ($InstanceBasedBilling) {
    $deployArgs += "--no-cpu-throttling"
}

Write-Host "Deploying Cloud Run service (authenticated, single-instance cap)..." -ForegroundColor Cyan
gcloud @deployArgs
