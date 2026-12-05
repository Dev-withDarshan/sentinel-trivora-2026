param(
    [Parameter(Mandatory=$true)][string]$ProjectId,
    [string]$Region = "us-central1",
    [string]$ServiceName = "sentinel-ai",
    [string]$GeminiApiKey = ""
)

Write-Host "Deploying Sentinel AI to Google Cloud Run ($ProjectId / $Region)..." -ForegroundColor Cyan

gcloud config set project $ProjectId
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

$envVars = "SENTINEL_MODE=autonomous"
if ($GeminiApiKey -ne "") {
    $envVars = "$envVars,GEMINI_API_KEY=$GeminiApiKey"
}

gcloud run deploy $ServiceName `
    --source . `
    --region $Region `
    --platform managed `
    --allow-unauthenticated `
    --memory 512Mi `
    --cpu 1 `
    --min-instances 0 `
    --max-instances 3 `
    --set-env-vars $envVars
