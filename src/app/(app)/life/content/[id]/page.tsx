"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ContentScreen } from "@/components/content/ContentScreen";
import { IdeaEditor } from "@/components/content/IdeaEditor";

export default function ContentIdeaPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <ContentScreen
      showNav={false}
      back={
        <Link href="/life/content" className="tap inline-flex items-center font-medium underline">
          ← Back to the board
        </Link>
      }
      title={(ctx) => ctx.data.items.find((item) => item.id === id)?.name ?? "Idea"}
    >
      {(ctx) => <IdeaEditor ctx={ctx} id={id} />}
    </ContentScreen>
  );
}
