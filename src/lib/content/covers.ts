// Cover and thumbnail photos for ideas: which files are allowed and where they are stored. Pure.
// Files live in a private Storage bucket. Each user's files sit in a folder named by their user id.

export const COVER_BUCKET = "content-covers";
export const COVER_MAX_BYTES = 5 * 1024 * 1024;

const EXTENSIONS = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

function extensionFor(mimeType: string): string | null {
  return EXTENSIONS.get(mimeType) ?? null;
}

/** Returns the message to show, or null when the file is fine. */
export function validateCover(file: { type: string; size: number }): string | null {
  if (extensionFor(file.type) === null) return "Use a JPG, PNG or WebP picture.";
  if (file.size <= 0) return "That file is empty.";
  if (file.size > COVER_MAX_BYTES) return "That picture is larger than 5 MB. Try a smaller one.";
  return null;
}

/** The storage path for a cover: "<user id>/<idea id>/<random>.<extension>". */
export function coverPath(userId: string, ideaId: string, mimeType: string, randomId: string): string {
  const extension = extensionFor(mimeType);
  if (extension === null) throw new Error("Unsupported cover type");
  return `${userId}/${ideaId}/${randomId}.${extension}`;
}

/** True when a stored path belongs to this user. Checked before a file is shown or removed. */
export function ownsCover(path: string, userId: string): boolean {
  return path.startsWith(`${userId}/`);
}
