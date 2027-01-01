"use client";

import { useParams } from "next/navigation";
import { LearningDetail } from "@/components/learning/LearningScreens";

export default function LearningItemPage() {
  const { id } = useParams<{ id: string }>();
  return <LearningDetail id={id} />;
}
