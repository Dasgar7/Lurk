# GNX PAL Alpha

**Developer:** GENEX  
**Stage:** Alpha inference engine  
**Task:** Text-to-image generation

## Model provenance

GNX PAL Alpha currently runs the publicly released `black-forest-labs/FLUX.1-schnell` checkpoint as its diffusion foundation. The upstream model card describes it as a 12-billion-parameter rectified-flow transformer and lists the Apache 2.0 license. The upstream weights are not GENEX-owned or GENEX-trained.

GENEX-owned components include the inference service, API contract, promptcraft module, output profiles, seeded variation orchestration, Lurk integration, and local resize/detail tool.

## Roadmap toward proprietary weights

1. Collect or commission a licensed, documented image-caption dataset.
2. Establish a reproducible evaluation set and baseline.
3. Train a small LoRA/adaptor for a defined GENEX visual identity.
4. Evaluate quality, prompt fidelity, safety, and regressions.
5. Only then consider larger-scale training and a separately versioned GNX PAL checkpoint.

Do not claim the foundation model is trained from scratch or that the current Alpha is a proprietary checkpoint.
