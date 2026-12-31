export default function SetupPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="font-display text-2xl font-semibold">Connect the database first</h1>
      <p className="text-[16px]">
        Mission Me needs your Supabase project address and public key. They go in the environment settings, not in the code.
      </p>
      <p className="text-[16px]">
        Follow the step-by-step guide in <code className="rounded bg-surface-2 px-1">docs/SETUP.md</code>, then restart the app.
      </p>
    </main>
  );
}
