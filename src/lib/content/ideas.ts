// The fields of one content idea as the editor holds them, and the rules for saving them. Pure.
// The same limits are enforced by the database, so a value that passes here always saves.

import { isDateKey } from "../time";
import type { ContentFormat, ContentItemRow, ContentStage } from "../types";
import { FORMATS, STAGES } from "./board";

/** The longest each text field may be. Matches the checks in migration 0005. */
export const IDEA_LIMITS = {
  name: 120,
  topic: 80,
  hook: 500,
  script: 10000,
  shot_list: 5000,
  caption: 2200,
  hashtags: 500,
  publish_title: 200,
  description: 5000,
  reference_links: 2000,
} as const;

/** The editor's copy of an idea. Every value is text, so it can be typed into a form. */
export type IdeaDraft = {
  name: string;
  stage: ContentStage;
  format: ContentFormat;
  topic: string;
  /** A date key, or an empty string for "no date yet". */
  publish_date: string;
  hook: string;
  script: string;
  shot_list: string;
  caption: string;
  hashtags: string;
  publish_title: string;
  description: string;
  reference_links: string;
};

export type IdeaField = keyof IdeaDraft;

/** A draft that passed the rules, ready to save. */
export type IdeaFields = Omit<IdeaDraft, "publish_date"> & { publish_date: string | null };

export type IdeaParse = { ok: true; value: IdeaFields } | { ok: false; errors: Partial<Record<IdeaField, string>> };

const LONG_TEXT_LABELS: Partial<Record<IdeaField, string>> = {
  topic: "topic",
  hook: "hook",
  script: "script",
  shot_list: "shot list",
  caption: "caption",
  hashtags: "hashtags",
  publish_title: "title",
  description: "description",
  reference_links: "reference links",
};

export function emptyIdeaDraft(format: ContentFormat = "reel"): IdeaDraft {
  return {
    name: "",
    stage: "idea",
    format,
    topic: "",
    publish_date: "",
    hook: "",
    script: "",
    shot_list: "",
    caption: "",
    hashtags: "",
    publish_title: "",
    description: "",
    reference_links: "",
  };
}

/** The editor's copy of a saved idea. */
export function draftFromRow(row: ContentItemRow): IdeaDraft {
  return {
    name: row.name,
    stage: row.stage,
    format: row.format,
    topic: row.topic,
    publish_date: row.publish_date ?? "",
    hook: row.hook,
    script: row.script,
    shot_list: row.shot_list,
    caption: row.caption,
    hashtags: row.hashtags,
    publish_title: row.publish_title,
    description: row.description,
    reference_links: row.reference_links,
  };
}

/** Checks a draft. Returns a message for each field that needs fixing, so the form can show them next to the field. */
export function parseIdeaDraft(draft: IdeaDraft): IdeaParse {
  const errors: Partial<Record<IdeaField, string>> = {};

  const name = draft.name.trim();
  if (name === "") errors.name = "Give the idea a name.";
  else if (name.length > IDEA_LIMITS.name) errors.name = `Keep the name to ${IDEA_LIMITS.name} characters or fewer.`;

  if (!(STAGES as readonly string[]).includes(draft.stage)) errors.stage = "Pick a stage from the list.";
  if (!(FORMATS as readonly string[]).includes(draft.format)) errors.format = "Pick a format from the list.";

  const date = draft.publish_date.trim();
  if (date !== "" && !isDateKey(date)) errors.publish_date = "Pick a real date, or leave it empty.";

  for (const field of Object.keys(LONG_TEXT_LABELS) as IdeaField[]) {
    const max = IDEA_LIMITS[field as keyof typeof IDEA_LIMITS];
    const value = draft[field];
    if (typeof value === "string" && value.length > max) {
      errors[field] = `Keep the ${LONG_TEXT_LABELS[field]} to ${max} characters or fewer.`;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      stage: draft.stage,
      format: draft.format,
      topic: draft.topic.trim(),
      publish_date: date === "" ? null : date,
      hook: draft.hook,
      script: draft.script,
      shot_list: draft.shot_list,
      caption: draft.caption,
      hashtags: draft.hashtags.trim(),
      publish_title: draft.publish_title.trim(),
      description: draft.description,
      reference_links: draft.reference_links,
    },
  };
}

/** "412 / 500": how full a text field is, for a hint under it. */
export function lengthHint(value: string, max: number): string {
  return `${value.length} of ${max}`;
}
