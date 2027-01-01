"use client";

import { useParams } from "next/navigation";
import { PersonDetail } from "@/components/people/PeopleScreens";

export default function PersonPage() {
  const { id } = useParams<{ id: string }>();
  return <PersonDetail id={id} />;
}
