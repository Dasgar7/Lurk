import base64
import hmac
import io
import os
import secrets
import threading
from typing import Literal

import torch
from diffusers import FluxPipeline
from fastapi import FastAPI, Header, HTTPException
from PIL import Image, ImageEnhance, ImageFilter
from pydantic import BaseModel, Field

MODEL_ID = os.getenv("GNX_PAL_BASE_MODEL", "black-forest-labs/FLUX.1-schnell")
API_TOKEN = os.getenv("GNX_PAL_ENGINE_TOKEN", "")
MODEL_LOCK = threading.Lock()
PIPE = None

app = FastAPI(title="GNX PAL Engine", version="0.1.0", docs_url=None, redoc_url=None)


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)
    quality: Literal["standard", "high", "ultra"] = "high"
    aspectRatio: Literal["1:1", "3:2", "2:3", "4:3", "3:4", "5:4", "4:5", "9:16", "16:9", "21:9"] = "4:5"
    seed: int | None = None
    numImages: int = Field(default=1, ge=1, le=4)


class UpscaleRequest(BaseModel):
    imageBase64: str = Field(min_length=1, max_length=11_000_000)
    scale: Literal[2, 3, 4] = 2


def require_auth(authorization: str | None):
    if not API_TOKEN:
        if os.getenv("GNX_PAL_ALLOW_INSECURE", "false").lower() != "true":
            raise HTTPException(503, "GNX PAL engine authentication is not configured.")
        return
    supplied = (authorization or "").removeprefix("Bearer ").strip()
    if not hmac.compare_digest(supplied, API_TOKEN):
        raise HTTPException(401, "Invalid GNX PAL engine token.")


def promptcraft(user_prompt: str) -> str:
    prompt = " ".join(user_prompt.strip().split())
    if len(prompt) < 3:
        raise HTTPException(422, "Please describe the image in a little more detail.")
    # Keep the user's subject and intent intact; only add rendering guidance.
    return (
        f"{prompt}\n\n"
        "Visual direction: carefully composed image, clear focal hierarchy, "
        "coherent perspective and geometry, natural material detail, intentional "
        "lighting, balanced color, refined professional finish. Preserve the exact "
        "subject and requested style. Do not add lettering, signatures, or watermarks "
        "unless the user explicitly requested them."
    )


def dimensions(ratio: str, quality: str) -> tuple[int, int]:
    ratios = {
        "1:1": (1, 1), "3:2": (3, 2), "2:3": (2, 3),
        "4:3": (4, 3), "3:4": (3, 4), "5:4": (5, 4),
        "4:5": (4, 5), "9:16": (9, 16), "16:9": (16, 9),
        "21:9": (21, 9),
    }
    base = {"standard": 768, "high": 1024, "ultra": 1280}[quality]
    rw, rh = ratios[ratio]
    if rw >= rh:
        width, height = base, round(base * rh / rw)
    else:
        width, height = round(base * rw / rh), base
    # FLUX dimensions are rounded to a multiple of 16.
    return max(256, round(width / 16) * 16), max(256, round(height / 16) * 16)


def get_pipeline():
    global PIPE
    if not torch.cuda.is_available():
        raise HTTPException(
            503,
            "GNX PAL's self-hosted engine is waiting for a CUDA GPU. No external image API is configured.",
        )
    if PIPE is None:
        with MODEL_LOCK:
            if PIPE is None:
                props = torch.cuda.get_device_properties(0)
                vram_gb = props.total_memory / (1024 ** 3)
                if vram_gb < 16:
                    raise HTTPException(
                        503,
                        f"GNX PAL needs a GPU with at least 16 GB VRAM; this worker has {vram_gb:.1f} GB.",
                    )
                dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
                pipe = FluxPipeline.from_pretrained(
                    MODEL_ID,
                    torch_dtype=dtype,
                    use_safetensors=True,
                )
                # Keep the large text encoders on CPU and move layers to the GPU as needed.
                pipe.enable_model_cpu_offload()
                pipe.enable_vae_slicing()
                PIPE = pipe
    return PIPE


def encode_png(image: Image.Image) -> str:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return base64.b64encode(buffer.getvalue()).decode("ascii")


@app.get("/health")
def health():
    has_gpu = torch.cuda.is_available()
    gpu = None
    if has_gpu:
        props = torch.cuda.get_device_properties(0)
        gpu = {"name": props.name, "vramGb": round(props.total_memory / (1024 ** 3), 1)}
    return {
        "ok": True,
        "service": "GNX PAL self-hosted diffusion engine",
        "model": MODEL_ID,
        "modelLoaded": PIPE is not None,
        "gpuAvailable": has_gpu,
        "gpu": gpu,
        "generationReady": has_gpu and (gpu or {}).get("vramGb", 0) >= 16,
        "externalImageApi": False,
    }


@app.post("/v1/generate")
def generate(body: GenerateRequest, authorization: str | None = Header(default=None)):
    require_auth(authorization)
    prompt = promptcraft(body.prompt)
    width, height = dimensions(body.aspectRatio, body.quality)
    pipe = get_pipeline()
    seed = body.seed if body.seed is not None else secrets.randbelow(2**31 - 1)
    images = []
    for index in range(body.numImages):
        generator = torch.Generator(device="cpu").manual_seed(seed + index)
        with torch.inference_mode():
            result = pipe(
                prompt=prompt,
                width=width,
                height=height,
                num_inference_steps=4,
                guidance_scale=0.0,
                generator=generator,
                max_sequence_length=256,
            )
        images.append({
            "imageBase64": encode_png(result.images[0]),
            "mimeType": "image/png",
            "seed": seed + index,
            "width": width,
            "height": height,
        })
    first = images[0]
    return {
        **first,
        "images": images,
        "model": "GNX PAL Alpha (FLUX.1-schnell foundation)",
        "baseModel": MODEL_ID,
        "enhancedPrompt": prompt,
        "quality": body.quality,
        "aspectRatio": body.aspectRatio,
        "steps": 4,
    }


@app.post("/v1/upscale")
def upscale(body: UpscaleRequest, authorization: str | None = Header(default=None)):
    require_auth(authorization)
    try:
        raw = base64.b64decode(body.imageBase64, validate=True)
        if len(raw) > 8 * 1024 * 1024:
            raise HTTPException(413, "Input image exceeds 8 MB.")
        with Image.open(io.BytesIO(raw)) as source:
            image = source.convert("RGB")
            width, height = image.size
            if width * body.scale > 4096 or height * body.scale > 4096:
                raise HTTPException(413, "Upscaled dimensions cannot exceed 4096 pixels.")
            image = image.resize((width * body.scale, height * body.scale), Image.Resampling.LANCZOS)
            image = image.filter(ImageFilter.UnsharpMask(radius=1.4, percent=115, threshold=3))
            image = ImageEnhance.Contrast(image).enhance(1.015)
            return {
                "imageBase64": encode_png(image),
                "mimeType": "image/png",
                "width": image.width,
                "height": image.height,
                "tool": "GNX PAL Detail Resize (Lanczos + unsharp mask)",
                "isAiUpscaler": False,
            }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(400, "Could not decode the supplied image.") from exc
