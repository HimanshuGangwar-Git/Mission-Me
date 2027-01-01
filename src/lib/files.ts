// Rules for files the user uploads: journal photos, meal photos and documents.
// Files go to private buckets. Each one sits in a folder named by the owner's user id.

export type FileRule = {
  bucket: "journal-photos" | "health-photos" | "documents";
  label: string;
  maxBytes: number;
  types: readonly string[];
};

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const JOURNAL_PHOTO: FileRule = { bucket: "journal-photos", label: "photo", maxBytes: 5 * 1024 * 1024, types: IMAGE_TYPES };
export const MEAL_PHOTO: FileRule = { bucket: "health-photos", label: "photo", maxBytes: 5 * 1024 * 1024, types: IMAGE_TYPES };
export const DOCUMENT_FILE: FileRule = {
  bucket: "documents",
  label: "file",
  maxBytes: 10 * 1024 * 1024,
  types: ["application/pdf", ...IMAGE_TYPES],
};

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export function extensionFor(type: string): string {
  return EXTENSIONS[type] ?? "bin";
}

/** Returns the reason a file cannot be saved, or null when it is fine. */
export function fileProblem(file: { type: string; size: number }, rule: FileRule): string | null {
  const allowed = rule.types.map((t) => extensionFor(t).toUpperCase()).join(", ").replace(/, ([^,]+)$/, " or $1");
  if (!rule.types.includes(file.type)) return `That type of file cannot be used. Choose a ${allowed} ${rule.label}.`;
  if (file.size === 0) return "That file is empty. Choose another one.";
  if (file.size > rule.maxBytes) return `That ${rule.label} is larger than ${Math.round(rule.maxBytes / (1024 * 1024))} MB. Choose a smaller one.`;
  return null;
}

/** The storage path for a new file: "<user id>/<random id>.<extension>". */
export function storageName(userId: string, type: string, randomId: string): string {
  return `${userId}/${randomId}.${extensionFor(type)}`;
}

/** A file name safe to store and show: no slashes, and at most 200 characters. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/\u0000-\u001f]/g, "-").trim().slice(0, 200);
  return cleaned === "" ? "file" : cleaned;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
