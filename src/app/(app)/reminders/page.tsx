import { ComingSoon } from "@/components/ComingSoon";

export default function RemindersPage() {
  return (
    <ComingSoon
      title="Reminders"
      text="Reminders are being built. Until they arrive, tasks with a time show on Today."
      next={{ href: "/", label: "Go to Today" }}
    />
  );
}
