export type ValidatedImage = {
  base64Data: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  byteLength: number;
};

/** Reject placeholders, SVG markup, malformed base64 and non-image provider payloads. */
export function validateGeneratedImage(
  base64Data: string,
  declaredMimeType: string | undefined,
  maxBytes: number
): ValidatedImage {
  if (typeof base64Data !== "string" || !base64Data.trim()) {
    throw new Error("The image provider returned an empty image payload.");
  }
  const normalized = base64Data.replace(/^data:[^,]*;base64,/i, "").trim();
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(normalized)) {
    throw new Error("The image provider returned malformed base64 data.");
  }
  const bytes = Buffer.from(normalized, "base64");
  if (!bytes.length || bytes.length > maxBytes) {
    throw new Error(bytes.length ? "The generated image exceeds the asset size limit." : "The image provider returned an empty file.");
  }

  let mimeType: ValidatedImage["mimeType"];
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    if (!width || !height) throw new Error("The PNG image has invalid dimensions.");
    mimeType = "image/png";
  } else if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    mimeType = "image/jpeg";
  } else if (bytes.length >= 16 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    mimeType = "image/webp";
  } else {
    throw new Error("The provider response is not a supported raster image. Placeholder SVGs and text responses are rejected.");
  }

  const declared = (declaredMimeType || "").split(";")[0].trim().toLowerCase();
  if (declared && declared !== mimeType) {
    // Trust the file signature, not a provider's incorrect content-type label.
  }
  return { base64Data: bytes.toString("base64"), mimeType, byteLength: bytes.length };
}
