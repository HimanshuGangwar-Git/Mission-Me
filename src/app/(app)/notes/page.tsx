import { ComingSoon } from "@/components/ComingSoon";

export default function NotesPage() {
  return (
    <ComingSoon
      title="Notes"
      text="Notes are being built. Your journal entries are already saved in Journal."
      next={{ href: "/life/journal", label: "Open Journal" }}
    />
  );
}
