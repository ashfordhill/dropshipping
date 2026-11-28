// Image uploads for products and brands (CT-01, BT-01). The file name rules are the ones the public media
// route enforces, so anything stored here can be served there.

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const FILE = /^[a-z0-9][a-z0-9._-]*\.(svg|png|webp|jpg)$/;
const EXTENSIONS = ["svg", "png", "webp", "jpg"] as const;
type Extension = (typeof EXTENSIONS)[number];

const CONTENT_TYPES: Record<Extension, string> = { svg: "image/svg+xml", png: "image/png", webp: "image/webp", jpg: "image/jpeg" };

/** What the bytes really are, from their first few bytes. The file's name and type are never trusted. */
export function sniffImage(bytes: Uint8Array): Extension | null {
  const at = (offset: number, ...values: number[]) => values.every((v, i) => bytes[offset + i] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (at(0, 0xff, 0xd8, 0xff)) return "jpg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  const head = new TextDecoder().decode(bytes.slice(0, 512)).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "svg";
  return null;
}

export function safeFileName(original: string, extension: Extension): string {
  const base = original
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "image"}.${extension}`;
}

export type StoredImage = { ok: true; file: string } | { ok: false; message: string };

/** Checks an uploaded file, picks a free name, and puts it in R2. */
export async function storeImage(file: File, taken: Set<string>, keyFor: (name: string) => string, bucket: R2Bucket): Promise<StoredImage> {
  if (file.size === 0) return { ok: false, message: "The file is empty." };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, message: `Images can be at most ${MAX_IMAGE_BYTES / 1024 / 1024} MB.` };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return { ok: false, message: "Use a PNG, JPG, WebP or SVG image." };
  let name = safeFileName(file.name, kind);
  for (let n = 2; taken.has(name); n++) name = safeFileName(`${file.name.replace(/\.[^.]+$/, "")}-${n}`, kind);
  if (!FILE.test(name)) return { ok: false, message: "That file name cannot be used." };
  await bucket.put(keyFor(name), bytes, { httpMetadata: { contentType: CONTENT_TYPES[kind] } });
  return { ok: true, file: name };
}
