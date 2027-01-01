// Turns a database or network error into a short title and a fix the user can act on.
// Raw messages are kept out of the headline. The fix says what to do next.

export type ExplainedError = { title: string; fix: string };

export function explainError(message: string | null | undefined): ExplainedError {
  const text = message ?? "";
  if (/offline/i.test(text)) {
    return { title: "You are offline", fix: "Reconnect to the internet, then try again. Nothing new was saved." };
  }
  if (/schema cache|could not find the table|does not exist|relation .* does not exist/i.test(text)) {
    return {
      title: "This part of the database is not set up yet",
      fix: "Run the latest SQL migration in the Supabase SQL Editor, then reload this page.",
    };
  }
  if (/row-level security|permission denied|violates row-level/i.test(text)) {
    return { title: "Access was refused", fix: "Sign out, sign in again, then try once more." };
  }
  if (/bucket|storage|upload|file/i.test(text)) {
    return { title: "The file could not be saved", fix: "Check the file type and size (photos up to 5 MB, documents up to 10 MB), then try again." };
  }
  if (/fetch|network|failed to fetch|load failed/i.test(text)) {
    return { title: "Could not reach the server", fix: "Check your connection, then try again." };
  }
  return { title: "Something went wrong", fix: text ? `${text} Try again. If it keeps happening, reload the page.` : "Try again. If it keeps happening, reload the page." };
}

/** One sentence for a form: the title, then the fix. Accepts whatever was thrown. */
export function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : null;
  const explained = explainError(message);
  return `${explained.title}. ${explained.fix}`;
}
