"use client";

import { ContentScreen } from "@/components/content/ContentScreen";
import { TemplatesView } from "@/components/content/TemplatesView";

export default function ContentTemplatesPage() {
  return <ContentScreen title="Templates">{(ctx) => <TemplatesView ctx={ctx} />}</ContentScreen>;
}
