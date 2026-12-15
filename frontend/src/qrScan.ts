// Decode a QR code from an image file (PNG/JPEG/WebP/GIF) or from a pasted
// image, fully offline. Used to add contacts / join invites by scanning.
import jsQR from "jsqr";

const MAX_SIDE = 1400; // downscale huge photos before decoding

function decodePixels(data: ImageData): string | null {
  const r = jsQR(data.data, data.width, data.height, { inversionAttempts: "dontInvert" });
  return r?.data ?? null;
}

async function imageToImageData(blob: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("canvas unavailable");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return ctx.getImageData(0, 0, w, h);
}

function invert(img: ImageData): ImageData {
  const out = new Uint8ClampedArray(img.data);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = 255 - out[i];
    out[i + 1] = 255 - out[i + 1];
    out[i + 2] = 255 - out[i + 2];
  }
  return { data: out, width: img.width, height: img.height, colorSpace: "srgb" } as ImageData;
}

/** Decode the first QR code found in an image file. Returns its text or null. */
export async function scanQrImage(file: Blob): Promise<string | null> {
  if (!file.type.startsWith("image/")) return null;
  const img = await imageToImageData(file);
  return decodePixels(img) ?? decodePixels(invert(img));
}
