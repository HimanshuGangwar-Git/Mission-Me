"use client";

import { CalendarView } from "@/components/content/CalendarView";
import { ContentScreen } from "@/components/content/ContentScreen";

export default function ContentCalendarPage() {
  return <ContentScreen title="Content calendar">{(ctx) => <CalendarView ctx={ctx} />}</ContentScreen>;
}
