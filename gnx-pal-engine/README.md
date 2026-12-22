# GNX PAL Alpha - free-tier image generation

GNX PAL is GENEX's image-generation workflow inside Lurk. It uses Cloudflare Workers AI to run the open-weight **FLUX.1 Schnell** model. GENEX owns the Lurk interface, prompt handling, request validation, generation flow, result handling, and future image tools; Cloudflare hosts the foundation-model inference.

## Free-only provider configuration

The production backend uses these environment variables:

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`

Create a Cloudflare API token with the minimum Workers AI run permission and add both values to the Lurk backend's environment settings. Never put the token in frontend code, a public repository, or chat.

**Use a Cloudflare Workers Free account/plan only.** Workers AI currently includes 10,000 Neurons per day on the Free plan. The allowance resets at 00:00 UTC; when it is exhausted, Cloudflare Free requests fail until reset. Do not switch to Workers Paid or configure any paid usage or paid fallback. If the account is on a paid Workers plan, usage above the included daily allocation can be billed, so verify the plan before enabling the credentials.

Official references:
- [FLUX.1 Schnell model and REST API](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/)
- [Workers AI pricing and free allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/)

## Model behavior and limits

- Model ID: `@cf/black-forest-labs/flux-1-schnell`
- Default inference: 4 steps; higher Lurk quality settings request 6 or 8 steps and consume more free Neurons
- Cloudflare's documented output is base64 JPEG
- The model card documents prompt and steps; it does not document native aspect-ratio controls, so this integration reports the actual square output rather than claiming the requested ratio was generated natively
- No other text model provider, self-hosted GPU, rented GPU, paid API, or automatic paid fallback is used by the GNX PAL route
- When credentials are missing or the free quota is exhausted, generation stops and returns an explanatory error

## Model provenance

The foundation checkpoint is Black Forest Labs' FLUX.1 Schnell. It is not trained from scratch by GENEX. GENEX-owned code covers the application workflow and integration, not the foundation weights.

The old `gnx-pal-engine/` local CUDA service is retained as an experimental self-hosted prototype and is not used by the current Cloudflare-backed route.
