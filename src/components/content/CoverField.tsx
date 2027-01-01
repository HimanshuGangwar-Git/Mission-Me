"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import { Button, useUndo } from "@/components/ui";
import { validateCover } from "@/lib/content/covers";
import type { ContentItemRow } from "@/lib/types";
import { coverUrl, removeCover, updateIdea, uploadCover } from "@/lib/db/content";
import type { ContentContext } from "./ContentScreen";
import { reason } from "./shared";

/** Signed links last five minutes. A picture that stops loading is signed again, at most twice. */
const MAX_SIGNINGS = 3;

/** The thumbnail or cover of an idea, kept in the private content-covers bucket and shown with a short-lived link. */
export function CoverField({ ctx, item }: { ctx: ContentContext; item: ContentItemRow }) {
  const undo = useUndo();
  const [attempt, setAttempt] = useState(1);
  const [signed, setSigned] = useState<{ key: string; url: string | null; error: string | null } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const path = item.cover_path;
  // A link is kept against the path and attempt it was made for, so a new picture or a retry never shows an old link.
  const key = path ? `${path}#${attempt}` : "";
  const current = signed && signed.key === key ? signed : null;
  const url = current?.url ?? null;
  const loadError = current?.error ?? null;

  useEffect(() => {
    if (!path || !key) return;
    let cancelled = false;
    coverUrl(ctx.db, path)
      .then((link) => {
        if (!cancelled) setSigned({ key, url: link, error: null });
      })
      .catch((e: unknown) => {
        if (!cancelled) setSigned({ key, url: null, error: reason(e, "Could not open the picture.") });
      });
    return () => {
      cancelled = true;
    };
  }, [ctx.db, path, key]);

  async function choose(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const problem = validateCover(file);
    if (problem) {
      setFileError(problem);
      return;
    }
    setFileError(null);
    setBusy(true);
    let uploaded: string | null = null;
    try {
      uploaded = await uploadCover(ctx.db, ctx.userId, item.id, file);
      await updateIdea(ctx.db, item.id, { cover_path: uploaded });
      if (path) await removeCover(ctx.db, path).catch(() => undefined);
      ctx.reload();
      undo.feedback("Picture saved");
    } catch (err) {
      if (uploaded) await removeCover(ctx.db, uploaded).catch(() => undefined);
      setFileError(reason(err, "Could not save the picture. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!path) return;
    setBusy(true);
    try {
      await updateIdea(ctx.db, item.id, { cover_path: null });
      await removeCover(ctx.db, path).catch(() => undefined);
      ctx.reload();
      undo.feedback("Picture removed");
    } catch (err) {
      undo.feedback(reason(err, "Could not remove the picture. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {path ? (
        loadError ? (
          <div role="alert" className="rounded-xl bg-surface-2 p-4 text-[15px]">
            <p className="text-danger">{loadError}</p>
            <Button className="mt-2" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        ) : url ? (
          // A short-lived signed link to a private file. next/image cannot optimise it, so a plain img is used.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt={`Cover for ${item.name}`}
            className="max-h-64 w-full rounded-xl bg-surface-2 object-contain"
            onError={() => {
              if (attempt < MAX_SIGNINGS) setAttempt((n) => n + 1);
              else setSigned({ key, url: null, error: "The picture would not load. Remove it and add it again." });
            }}
          />
        ) : (
          <div className="flex h-40 items-center justify-center rounded-xl bg-surface-2 text-[15px] text-muted">Opening the picture…</div>
        )
      ) : (
        <p className="text-[15px] text-muted">No picture yet. Add a thumbnail or cover for this post.</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="tap inline-flex cursor-pointer items-center justify-center rounded-xl bg-marigold px-4 font-medium text-on-marigold focus-within:ring-2 focus-within:ring-content">
          {busy ? "Saving…" : path ? "Replace picture" : "Add a picture"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={busy}
            onChange={choose}
            aria-describedby={fileError ? "cover-error" : undefined}
          />
        </label>
        {path ? (
          <Button variant="ghost" onClick={remove} disabled={busy}>
            Remove picture
          </Button>
        ) : null}
      </div>
      {fileError ? (
        <p id="cover-error" role="alert" className="text-sm text-danger">
          {fileError}
        </p>
      ) : (
        <p className="text-sm text-muted">JPG, PNG or WebP, up to 5 MB.</p>
      )}
    </div>
  );
}
