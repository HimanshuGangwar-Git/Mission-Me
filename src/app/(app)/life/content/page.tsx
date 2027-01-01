"use client";

import { Board } from "@/components/content/Board";
import { ContentScreen } from "@/components/content/ContentScreen";

export default function ContentBoardPage() {
  return <ContentScreen title="Content">{(ctx) => <Board ctx={ctx} />}</ContentScreen>;
}
