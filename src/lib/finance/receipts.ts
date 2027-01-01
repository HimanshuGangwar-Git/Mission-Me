// Receipt photos: which files are allowed and where they are stored. Pure.
// Files live in a private Storage bucket. Each user's files sit in a folder named by their user id.

export const RECEIPT_BUCKET = "receipts";
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

// A Map, not a plain object, so a type such as "constructor" is never mistaken for a known type.
const EXTENSIONS = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

function extensionFor(mimeType: string): string | null {
  return EXTENSIONS.get(mimeType) ?? null;
}

/** Returns the message to show, or null when the file is fine. */
export function validateReceipt(file: { type: string; size: number }): string | null {
  if (extensionFor(file.type) === null) return "Use a JPG, PNG or WebP photo.";
  if (file.size <= 0) return "That file is empty.";
  if (file.size > RECEIPT_MAX_BYTES) return "That photo is larger than 5 MB. Try a smaller photo.";
  return null;
}

/** The storage path for a receipt: "<user id>/<entry id>/<random>.<extension>". */
export function receiptPath(userId: string, entryId: string, mimeType: string, randomId: string): string {
  const extension = extensionFor(mimeType);
  if (extension === null) throw new Error("Unsupported receipt type");
  return `${userId}/${entryId}/${randomId}.${extension}`;
}

/** True when a stored path belongs to this user. Used before showing or deleting a file. */
export function ownsReceipt(path: string, userId: string): boolean {
  return path.startsWith(`${userId}/`);
}
