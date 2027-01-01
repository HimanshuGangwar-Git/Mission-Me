// Export of the content plan, behind one interface. Planning only: nothing here posts anything.
// The "Social Desk" app can later receive this payload through another ContentExportTarget.

import type { ContentItemRow, ContentVersionRow } from "../types";

export const SOCIAL_DESK_SCHEMA = "mission-me.content.v1";

export type SocialDeskVersion = {
  format: string;
  publish_date: string | null;
  status: string;
  posted_on: string | null;
};

export type SocialDeskIdea = {
  id: string;
  name: string;
  stage: string;
  format: string;
  topic: string;
  publish_date: string | null;
  hook: string;
  script: string;
  shot_list: string;
  caption: string;
  hashtags: string;
  publish_title: string;
  description: string;
  reference_links: string[];
  versions: SocialDeskVersion[];
};

export type SocialDeskPayload = {
  schema: typeof SOCIAL_DESK_SCHEMA;
  exported_at: string;
  ideas: SocialDeskIdea[];
};

/** The plan as plain data: live ideas, each with its live platform versions. Deleted rows are left out. */
export function buildSocialDeskPayload(
  items: readonly ContentItemRow[],
  versions: readonly ContentVersionRow[],
  exportedAt: string,
): SocialDeskPayload {
  const ideas = items
    .filter((item) => item.deleted_at === null)
    .map<SocialDeskIdea>((item) => ({
      id: item.id,
      name: item.name,
      stage: item.stage,
      format: item.format,
      topic: item.topic,
      publish_date: item.publish_date,
      hook: item.hook,
      script: item.script,
      shot_list: item.shot_list,
      caption: item.caption,
      hashtags: item.hashtags,
      publish_title: item.publish_title,
      description: item.description,
      reference_links: item.reference_links
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== ""),
      versions: versions
        .filter((version) => version.item_id === item.id && version.deleted_at === null)
        .map((version) => ({
          format: version.format,
          publish_date: version.publish_date,
          status: version.status,
          posted_on: version.posted_on,
        })),
    }));
  return { schema: SOCIAL_DESK_SCHEMA, exported_at: exportedAt, ideas };
}

export type ExportResult = { ok: true; message: string } | { ok: false; message: string };

/** Where a content export can go. A target receives the plan. It never publishes to a platform. */
export interface ContentExportTarget {
  readonly label: string;
  send(payload: SocialDeskPayload): Promise<ExportResult>;
}

/** The first target: a JSON file saved to this device. No network is used. */
export const downloadExportTarget: ContentExportTarget = {
  label: "Download as a file",
  async send(payload) {
    try {
      const text = JSON.stringify(payload, null, 2);
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `mission-me-content-${payload.exported_at.slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      return { ok: true, message: `Saved ${payload.ideas.length} ideas to a file.` };
    } catch {
      return { ok: false, message: "Could not save the file. Try again." };
    }
  },
};
