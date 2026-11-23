RATIOS = {
    "1:1": (1, 1), "3:2": (3, 2), "2:3": (2, 3),
    "4:3": (4, 3), "3:4": (3, 4), "5:4": (5, 4),
    "4:5": (4, 5), "9:16": (9, 16), "16:9": (16, 9),
    "21:9": (21, 9),
}


def promptcraft(user_prompt: str) -> str:
    prompt = " ".join(user_prompt.strip().split())
    if len(prompt) < 3:
        raise ValueError("Please describe the image in a little more detail.")
    return (
        f"{prompt}\n\n"
        "Visual direction: carefully composed image, clear focal hierarchy, "
        "coherent perspective and geometry, natural material detail, intentional "
        "lighting, balanced color, refined professional finish. Preserve the exact "
        "subject and requested style. Do not add lettering, signatures, or watermarks "
        "unless the user explicitly requested them."
    )


def dimensions(ratio: str, quality: str) -> tuple[int, int]:
    if ratio not in RATIOS:
        raise ValueError("Unsupported aspect ratio.")
    if quality not in {"standard", "high", "ultra"}:
        raise ValueError("Unsupported quality preset.")
    base = {"standard": 768, "high": 1024, "ultra": 1280}[quality]
    rw, rh = RATIOS[ratio]
    if rw >= rh:
        width, height = base, round(base * rh / rw)
    else:
        width, height = round(base * rw / rh), base
    return max(256, round(width / 16) * 16), max(256, round(height / 16) * 16)
