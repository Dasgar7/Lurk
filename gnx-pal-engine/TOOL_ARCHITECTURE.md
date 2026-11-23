# GNX PAL Tool System

## Goal

GNX PAL is a tool-using image creation agent inside Lurk. It should interpret a user's desired outcome, create a plan, invoke image-generation and editing operations, inspect the result, and iterate when needed.

This is an extensible capability system, not a hardcoded list of thousands of unrelated functions. Thousands of task-specific operations can be composed from a smaller set of reliable, testable primitives.

## Runtime architecture

1. **Intent parser** — extracts subject, style, composition, dimensions, references, edits, and output constraints.
2. **Planner** — converts the request into a typed sequence or dependency graph of tool calls.
3. **Tool registry** — advertises only tools whose executor and required dependencies are available.
4. **Executor** — validates arguments, enforces size/time limits, runs the operation, and returns structured results.
5. **Artifact store** — stores generated images and intermediate versions with provenance.
6. **Visual QA** — checks that outputs decode as images, meet requested dimensions, and preserve required properties where measurable.
7. **Repair loop** — retries or selects a different eligible provider/tool after recoverable failures; never loops indefinitely.
8. **Renderer** — shows progress states and the actual final image, never a placeholder as a completed result.

## Tool families

- Generation: text-to-image, image variation, controlled generation, multi-image batches.
- Editing: inpaint, outpaint, object removal, replace object, background replace, relight, recolor, restyle.
- Pixel operations: crop, resize, rotate, flip, pad, composite, convert format, compress.
- Drawing: brush strokes, eraser, line, shape, fill, gradient, text, selection, masks.
- Layers: create, duplicate, reorder, merge, opacity, blend mode, visibility.
- Enhancement: upscale, denoise, sharpen, color correction, exposure, contrast.
- Analysis: image metadata, dimensions, palette extraction, composition hints, OCR, subject/region detection.
- Quality: decode validation, dimensions validation, output-size validation, prompt checklist, before/after comparison.
- Project operations: versions, undo/redo, export, import, history, reusable presets.

## Scaling beyond thousands of operations

Do not register thousands of duplicated functions. Use parameterized tool families and validated argument schemas. For example, one color-adjustment primitive can expose hue, saturation, temperature, tint, exposure, contrast, and vibrance controls. Combinations and presets produce a large action space without multiplying fragile code.

The planner must not invent tools. Every advertised capability must resolve to an implemented executor. Unavailable operations must be marked unavailable and excluded from plans.

## Provider policy

- Lurk may use configured third-party image providers only when their image endpoint is verified and permitted by the user's free-only policy.
- Provider capability is discovered per endpoint; a connected chat model is not assumed to support image generation.
- Automatic fallback is limited to verified eligible free endpoints. Never silently call a paid endpoint.
- Zen is a separate product boundary: Zen uses GENEX models only. Lurk's external-provider fallback must never leak into Zen routing.

## Reliability and safety

- Validate MIME type and decode generated image bytes before reporting success.
- Apply request, image-size, concurrency, and execution-time limits.
- Use bounded retries with backoff for transient failures only.
- Preserve the user's original prompt and editing history.
- Keep provider credentials server-side.
- Treat image metadata and model output as untrusted input.
- Return user-friendly error states while retaining diagnostic details in server logs.
- Add unit tests for schemas and primitives, integration tests for provider adapters, and end-to-end tests that verify a real image artifact.

## Delivery stages

1. Registry, schemas, planner contract, artifact/version model.
2. Reliable generation adapters and real-image integration tests.
3. Pixel editing, canvas drawing, masks, and layers.
4. AI editing adapters (inpainting/outpainting/object operations).
5. Visual QA and bounded self-repair.
6. Expanded presets and parameter combinations.

## Honest status

This document defines the target architecture. It does not claim that the listed tool families are already implemented. The registry must expose only verified working capabilities as they are delivered.
