"use client";

import { useEffect, useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button } from "@/components/ui";
import { receiptUrl } from "@/lib/db/money";
import { validateReceipt } from "@/lib/finance/receipts";

/**
 * A receipt photo: shows the saved photo, lets you pick a new one (JPG, PNG or WebP, up to 5 MB), or remove it.
 * The photo is only uploaded when the entry is saved, so a cancelled entry leaves nothing behind.
 */
export function ReceiptField({
  path,
  pendingName,
  onPick,
  onRemove,
}: {
  /** The saved photo's path, or null. */
  path: string | null;
  /** The name of a photo chosen but not saved yet. */
  pendingName: string | null;
  onPick: (file: File) => void;
  onRemove: () => void;
}) {
  const app = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    receiptUrl(app.db, path)
      .then((link) => {
        if (!cancelled) setUrl(link);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [app.db, path]);

  const hasPhoto = Boolean(path || pendingName);

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[15px] font-medium">
        Receipt photo <span className="font-normal text-muted">(optional)</span>
      </p>
      {pendingName ? <p className="text-sm text-muted">New photo: {pendingName}. It is saved with the entry.</p> : null}
      {path && !pendingName && url ? (
        // A short-lived signed link to a private file. next/image cannot optimise it, so a plain img is used.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="Saved receipt photo" className="max-h-56 w-full rounded-xl bg-surface-2 object-contain" />
      ) : null}
      {path && !pendingName && !url ? <p className="text-sm text-muted">The saved photo could not be opened right now.</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => inputRef.current?.click()}>{hasPhoto ? "Replace photo" : "Add photo"}</Button>
        {hasPhoto ? (
          <Button variant="ghost" onClick={onRemove}>
            Remove photo
          </Button>
        ) : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-label="Receipt photo file"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          e.target.value = "";
          if (!file) return;
          const problem = validateReceipt(file);
          if (problem) {
            setError(problem);
            return;
          }
          setError(null);
          onPick(file);
        }}
      />
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
