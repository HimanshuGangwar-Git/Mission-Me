"use client";

import { useActionState, useState, Suspense } from "react";
import { signInAction, signUpAction, resetPasswordAction, type AuthState } from "./actions";
import { Button, inputClass } from "@/components/ui";
import { useSearchParams } from "next/navigation";

type Mode = "signin" | "signup" | "reset";

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  );
}

function LoginInner() {
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>("signin");
  // useActionState returns [state, formAction, isPending]. The form must use formAction.
  const [signIn, signInForm, signInPending] = useActionState<AuthState, FormData>(signInAction, {});
  const [signUp, signUpForm, signUpPending] = useActionState<AuthState, FormData>(signUpAction, {});
  const [reset, resetForm, resetPending] = useActionState<AuthState, FormData>(resetPasswordAction, {});
  const next = params.get("next") ?? "/";
  const linkError = params.get("error") === "link" ? "That link has expired or was already used. Ask for a new one." : null;

  const state = mode === "signin" ? signIn : mode === "signup" ? signUp : reset;
  const pending = mode === "signin" ? signInPending : mode === "signup" ? signUpPending : resetPending;
  const action = mode === "signin" ? signInForm : mode === "signup" ? signUpForm : resetForm;

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6 py-10 pt-[calc(env(safe-area-inset-top)+40px)]">
      <div>
        <h1 className="font-display text-4xl font-semibold">Mission Me</h1>
        <p className="mt-2 text-[16px] text-muted">Plan your day. Log what you did. Get an honest look at it.</p>
      </div>

      <div role="tablist" aria-label="Account" className="grid grid-cols-3 rounded-full bg-surface-2 p-1">
        {([["signin", "Sign in"], ["signup", "Sign up"], ["reset", "Reset"]] as const).map(([m, label]) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`tap rounded-full px-2 text-[14px] ${mode === m ? "bg-surface font-semibold shadow-sm" : "text-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {linkError ? <p role="alert" className="rounded-xl bg-surface-2 p-3 text-[15px]">{linkError}</p> : null}

      <form action={action} className="flex flex-col gap-4" key={mode}>
        <input type="hidden" name="next" value={next} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="font-medium">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required className={inputClass} aria-invalid={Boolean(state.error) || undefined} />
        </div>
        {mode !== "reset" ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="password" className="font-medium">Password</label>
            <input id="password" name="password" type="password" minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} required className={inputClass} aria-describedby="pw-hint" aria-invalid={Boolean(state.error) || undefined} />
            <p id="pw-hint" className="text-sm text-muted">At least 8 characters.</p>
          </div>
        ) : null}

        {state.error ? <p role="alert" className="text-[15px] text-danger">{state.error}</p> : null}
        {state.message ? <p role="status" className="text-[15px]">{state.message}</p> : null}

        <Button type="submit" variant="primary" block disabled={pending}>
          {pending ? "Please wait…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}
        </Button>
      </form>

      <p className="text-sm text-muted">Only approved email addresses can sign up. If yours is not approved, you will see a message.</p>
    </main>
  );
}
