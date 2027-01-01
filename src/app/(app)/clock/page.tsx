import { ComingSoon } from "@/components/ComingSoon";

export default function ClockPage() {
  return (
    <ComingSoon
      title="Clock"
      text="Timers, stopwatch, world clock and alarms are being built. For a wake-up alarm that rings when the phone is closed, use your phone's clock app."
      next={{ href: "/", label: "Go to Today" }}
    />
  );
}
