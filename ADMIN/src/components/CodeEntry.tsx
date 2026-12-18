// Asks for a two-step verification code by whichever method the account has on.
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { LabeledInput } from "@/components/PasswordFields";
import type { TwoFactorMethod } from "@/lib/security";

export function SixDigits({ value, onChange, onComplete }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void }) {
  return (
    <InputOTP
      maxLength={6}
      value={value}
      onChange={onChange}
      onComplete={onComplete}
      pasteTransformer={(text) => text.replace(/\D/g, "")}
      pattern="^\d*$"
      inputMode="numeric"
      autoComplete="one-time-code"
      aria-label="6-digit code"
      containerClassName="justify-center"
      autoFocus
    >
      <InputOTPGroup>
        {Array.from({ length: 6 }, (_, i) => <InputOTPSlot key={i} index={i} className="h-11 w-11 text-base font-semibold" />)}
      </InputOTPGroup>
    </InputOTP>
  );
}

type Mode = TwoFactorMethod | "recovery";

export function CodeEntry({ methods, email, sendEmailCode, onSubmit, submitLabel = "Verify" }: {
  /** Methods that are on. Empty means an emailed code is used. */
  methods: TwoFactorMethod[];
  email?: string;
  sendEmailCode: () => Promise<unknown>;
  /** Throw to show the error and ask again. */
  onSubmit: (code: string) => Promise<void>;
  submitLabel?: string;
}) {
  const hasTotp = methods.includes("totp");
  const [mode, setMode] = useState<Mode>(hasTotp ? "totp" : "email");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const started = useRef(false);

  const send = async () => {
    setError("");
    try {
      await sendEmailCode();
      setSent(true);
    } catch (e) {
      setError((e as Error).message || "The code could not be sent. Please try again.");
    }
  };

  const open = (next: Mode) => {
    setMode(next);
    setCode("");
    setError("");
    if (next === "email") send();
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!hasTotp) send();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (value = code) => {
    if (busy) return;
    if (mode === "recovery" ? value.replace(/[\s-]/g, "").length !== 10 : value.length !== 6)
      return setError(mode === "recovery" ? "Please enter the 10-character recovery code." : "Please enter the 6-digit code.");
    setBusy(true);
    setError("");
    try {
      await onSubmit(value);
    } catch (e) {
      setError((e as Error).message || "Something went wrong. Please try again.");
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  const link = (title: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className="text-sm text-muted-foreground underline hover:text-foreground">{title}</button>
  );

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <p className="text-sm text-muted-foreground">
        {mode === "totp"
          ? "Enter the 6-digit code from your authenticator app."
          : mode === "recovery"
            ? "Enter one of the recovery codes you saved. Each code works once."
            : sent ? `Enter the 6-digit code sent to ${email ?? "your email"}.` : "Sending a 6-digit code to your email..."}
      </p>
      {mode === "recovery" ? (
        <LabeledInput label="Recovery code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXXX-XXXXX" autoFocus />
      ) : (
        <SixDigits key={mode} value={code} onChange={setCode} onComplete={submit} />
      )}
      {error && <p role="alert" className="text-sm text-destructive text-center">{error}</p>}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{submitLabel}
      </Button>
      <div className="flex flex-col items-center gap-2">
        {mode === "email" && link("Send a new code", send)}
        {mode !== "totp" && hasTotp && link("Use authenticator app", () => open("totp"))}
        {mode !== "email" && methods.includes("email") && link("Email me a code instead", () => open("email"))}
        {mode !== "recovery" && hasTotp && link("Use a recovery code", () => open("recovery"))}
      </div>
    </form>
  );
}
