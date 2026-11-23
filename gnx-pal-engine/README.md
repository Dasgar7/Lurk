# GNX PAL Alpha — self-hosted image engine

GNX PAL is the GENEX image-generation system. It does **not** call Gemini, an image API, or a hosted inference provider. The service runs an open-weight diffusion foundation directly on its own CUDA GPU worker and exposes GENEX-owned tools over a private HTTP interface.

## Current foundation

- Foundation checkpoint: `black-forest-labs/FLUX.1-schnell`
- Model license: Apache 2.0 (see the upstream model card)
- GNX identity: GNX PAL Alpha
- Generation: 4-step text-to-image, 1–4 seeded variations, 10 supported aspect ratios
- Prompt tool: local deterministic promptcraft; no LLM API
- Upscale tool: local Lanczos resize + unsharp mask. It is explicitly **not** an AI super-resolution model yet.

The foundation weights are not trained by GENEX. This first Alpha establishes our own inference service, API, prompt pipeline, presets, and tool contracts. A later GNX PAL checkpoint can be trained or fine-tuned from a properly licensed dataset, then substituted through `GNX_PAL_BASE_MODEL`.

## Hardware

The current Box worker and Lurk Render backend are CPU-only and cannot run this 12B image model. The engine checks for CUDA and at least 16 GB VRAM and returns a clear 503 if the worker is not equipped. 24 GB+ VRAM and 32 GB system RAM are recommended for a more reliable deployment with CPU offload.

No paid GPU machine has been provisioned and no billing has been enabled. Do not deploy to a paid GPU host without explicit approval from the account owner and parent/guardian.

## Run on an already available CUDA machine

```bash
cd gnx-pal-engine
export GNX_PAL_ENGINE_TOKEN='use-a-long-random-secret'
docker build -t gnx-pal-engine .
docker run --gpus all -p 8080:8080 \
  -e GNX_PAL_ENGINE_TOKEN="$GNX_PAL_ENGINE_TOKEN" \
  -v gnx-pal-model-cache:/models \
  gnx-pal-engine
```

Set the Lurk backend environment variables:
- `GNX_PAL_ENGINE_URL=https://your-private-engine-host`
- `GNX_PAL_ENGINE_TOKEN=<same secret>`

The engine must be private and reachable only by the Lurk backend. Never commit tokens.

## API

- `GET /health` — GPU/model readiness and confirms `externalImageApi: false`
- `POST /v1/generate` — prompt, quality, aspect ratio, optional seed, 1–4 images
- `POST /v1/upscale` — local 2x/3x/4x resampling/detail enhancement (not AI super-resolution)

The service authenticates requests with a bearer token. Keep it behind HTTPS and a private network or authenticated ingress.

## Current limitations

- This is an inference engine around an open-weight foundation, not a from-scratch GENEX-trained checkpoint.
- No image-to-image editing, inpainting, or AI upscaler yet.
- The engine cannot generate on the current CPU-only Box/Render environment.
- FLUX.1-schnell is a 12B parameter model; the model weights must be downloaded onto the GPU worker at first startup.
