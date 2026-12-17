# GNX PAL Alpha

**Developer:** GENEX  
**Stage:** Alpha application workflow  
**Task:** Text-to-image generation

## Model provenance

GNX PAL Alpha currently invokes Cloudflare Workers AI model `@cf/black-forest-labs/flux-1-schnell`. The model is a Cloudflare-hosted inference endpoint for the Black Forest Labs FLUX.1 Schnell foundation. The upstream weights are not GENEX-owned or GENEX-trained.

GENEX-owned components include the Lurk image-generation interface, request validation, prompt handling, provider integration, result processing, and future tool contracts. The current route uses Cloudflare Workers AI's documented REST API and does not call another text model provider or a paid fallback.

## Free-tier constraint

The intended deployment is Cloudflare Workers Free only, with its daily Workers AI free allocation. Requests should stop when the free allowance is exhausted. Do not enable Workers Paid, prepaid usage, or paid fallbacks. If the Cloudflare account is on a paid Workers plan, usage above the free daily allowance may be billed; verify the account plan before configuring credentials.

## Roadmap toward proprietary weights

1. Collect or commission a licensed, documented image-caption dataset.
2. Establish a reproducible evaluation set and baseline.
3. Train a small LoRA/adaptor for a defined GENEX visual identity using genuinely free compute only.
4. Evaluate quality, prompt fidelity, safety, and regressions.
5. Only then consider larger-scale training and a separately versioned GNX PAL checkpoint.

Do not claim the foundation model is trained from scratch or that the current Alpha is a proprietary checkpoint.
