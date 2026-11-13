# Deploying Lurk

Lurk is a full-stack AI development workspace featuring an autonomous coding agent, an integrated Playwright browser automation runtime, and a sandboxed project workspace.

Because Lurk runs persistent Playwright browser sessions and Node.js child processes in an isolated environment, it requires a **containerized environment (Docker / Linux)** rather than a static CDN or serverless edge function.

---

## 1. Quick Deploy with Docker

### Build the Image
```bash
docker build -t lurk-app .
```

### Run the Container
```bash
docker run -d \
  --name lurk \
  -p 3000:3000 \
  -e LURK_OWNER_TOKEN="your-secure-owner-token" \
  -e COOKIE_SECRET="your-secure-cookie-secret" \
  -e GEMINI_API_KEY="your-gemini-key" \
  -e NVIDIA_API_KEY="your-nvidia-key" \
  -v $(pwd)/data:/app/data \
  lurk-app
```

---

## 2. Deploy to Google Cloud Run

Google Cloud Run is an ideal deployment target for Lurk's containerized Playwright architecture:

1. **Build and push to Artifact Registry**:
   ```bash
   gcloud builds submit --tag gcr.io/YOUR_PROJECT_ID/lurk:latest
   ```

2. **Deploy Service**:
   ```bash
   gcloud run deploy lurk \
     --image gcr.io/YOUR_PROJECT_ID/lurk:latest \
     --platform managed \
     --region us-central1 \
     --port 3000 \
     --memory 2Gi \
     --cpu 2 \
     --set-env-vars="LURK_OWNER_TOKEN=your-token,COOKIE_SECRET=your-cookie-secret,GEMINI_API_KEY=your-gemini-key" \
     --allow-unauthenticated
   ```

*(Note: Allocate at least 2 GiB memory and 2 vCPUs so Playwright Chromium has ample memory for headless DOM rendering).*

---

## 3. Deploy to Railway or Render

1. Create a new project connected to your GitHub repository.
2. Select **Docker** as the deployment format (Railway and Render will automatically detect the `Dockerfile`).
3. Set the following environment variables in your project dashboard:
   - `LURK_OWNER_TOKEN` (Required for administrative endpoints)
   - `COOKIE_SECRET` (Required for HMAC-signed user cookies)
   - `GEMINI_API_KEY` (Required for autonomous coding & models)
   - `NVIDIA_API_KEY` or `OPENROUTER_API_KEY` (Optional provider keys)
4. Set health check path to `/api/health`.

---

## 4. Key Security Environment Variables

| Variable | Required | Description |
|---|---|---|
| `LURK_OWNER_TOKEN` | Yes | Token required in `x-lurk-owner` header to access admin endpoints (command execution, integration settings, model management). Non-owners receive HTTP 403 Forbidden. |
| `COOKIE_SECRET` | Yes | Secret key used to HMAC-SHA256 sign `lurk_uid` cookies, preventing quota-bypass attacks. |
| `ALLOWED_PROVIDER_HOSTS` | No | Comma-separated allowlist of permitted hosts for dynamic model endpoints (prevents SSRF). |
| `CORS_ORIGINS` | No | Comma-separated list of permitted CORS origins. Defaults to same-origin. |
| `DAILY_CREDITS` | No | Daily free credits allocated per user/IP (default: `500`). |
| `MIN_START_CREDITS` | No | Minimum credits required to initiate an agent run (default: `25`). |
