"use client";

import { ContentScreen } from "@/components/content/ContentScreen";
import { PerformanceView } from "@/components/content/PerformanceView";

export default function ContentPerformancePage() {
  return <ContentScreen title="Performance">{(ctx) => <PerformanceView ctx={ctx} />}</ContentScreen>;
}
