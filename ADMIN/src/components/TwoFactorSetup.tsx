// Two-step setup an admin must finish before their first session, when their
// role requires it. Proved by the setup token from sign-in or the invitation.
import { useState } from "react";
import { Copy, KeyRound, Loader2, Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SixDigits } from "@/components/CodeEntry";
import { ApiError } from "@/lib/api";
import { security, SetupRequired, SignedIn } from "@/lib/security";

type Step =
  | { kind: "choose" }
  | { kind: "totp"; secret: string; qr: string }
  | { kind: "email" }
  | { kind: "recovery"; codes: string[]; session: SignedIn };

export function TwoFactorSetup({ setup, onDone, onExpired }: {
  setup: SetupRequired;
  onDone: (session: SignedIn) => void;
  /** The setup took too long; start signing in again. */
  onExpired: () => void;
}) {
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      if (err instanceof ApiError && err.data.code === "SETUP_EXPIRED") {
        toast.info((err as Error).message);
        return onExpired();
      }
      toast.error((err as Error).message || "Something went wrong. Please try again.");
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success("Copied"), () => toast.error("Could not copy"));

  const startTotp = () => run(async () => {
    const { secret, qr } = await security.setupTotpStart(setup.setupToken);
    setCode("");
    setStep({ kind: "totp", secret, qr });
  });
  const confirmTotp = (value = code) => run(async () => {
    if (value.length !== 6) throw new Error("Please enter the 6-digit code");
    const { recoveryCodes, ...session } = await security.setupTotpConfirm(setup.setupToken, value);
    setStep({ kind: "recovery", codes: recoveryCodes, session });
  });
  const startEmail = () => run(async () => {
    await security.setupEmailSend(setup.setupToken);
    setCode("");
    setStep({ kind: "email" });
    toast.success(`Code sent to ${setup.email}`);
  });
  const confirmEmail = (value = code) => run(async () => {
    if (value.length !== 6) throw new Error("Please enter the 6-digit code");
    onDone(await security.setupEmailConfirm(setup.setupToken, value));
  });

  if (step.kind === "choose")
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Your admin role requires two-step verification. After your password, you'll also enter a code each time you sign in on a new browser.
        </p>
        <button type="button" disabled={busy} onClick={startTotp}
          className="w-full text-left rounded-lg border border-border p-4 hover:bg-muted/50 flex gap-3">
          <KeyRound className="h-5 w-5 text-accent shrink-0 mt-0.5" />
          <span>
            <span className="block text-sm font-medium">Authenticator app (recommended)</span>
            <span className="block text-xs text-muted-foreground mt-0.5">Google Authenticator, Microsoft Authenticator or similar. Works without signal.</span>
          </span>
        </button>
        <button type="button" disabled={busy} onClick={startEmail}
          className="w-full text-left rounded-lg border border-border p-4 hover:bg-muted/50 flex gap-3">
          <Mail className="h-5 w-5 text-accent shrink-0 mt-0.5" />
          <span>
            <span className="block text-sm font-medium">Email code</span>
            <span className="block text-xs text-muted-foreground mt-0.5">We email a code to {setup.email} when you sign in.</span>
          </span>
        </button>
        {busy && <Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" />}
      </div>
    );

  if (step.kind === "totp")
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">Scan this with your authenticator app, or type in the key. Then enter the 6-digit code it shows.</p>
        <img src={step.qr} alt="QR code for your authenticator app" className="mx-auto h-44 w-44 rounded-md" />
        <button type="button" onClick={() => copy(step.secret)} className="flex w-full items-center justify-center gap-2 text-xs font-mono hover:underline">
          {step.secret.match(/.{4}/g)?.join(" ")} <Copy className="h-3 w-3 shrink-0" />
        </button>
        <SixDigits value={code} onChange={setCode} onComplete={confirmTotp} />
        <Button className="w-full" disabled={busy || code.length !== 6} onClick={() => confirmTotp()}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Turn on
        </Button>
        <button type="button" onClick={() => setStep({ kind: "choose" })} className="block mx-auto text-sm text-muted-foreground underline">Use another method</button>
      </div>
    );

  if (step.kind === "email")
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">Enter the 6-digit code we sent to {setup.email}. It's valid for 10 minutes.</p>
        <SixDigits value={code} onChange={setCode} onComplete={confirmEmail} />
        <Button className="w-full" disabled={busy || code.length !== 6} onClick={() => confirmEmail()}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Turn on
        </Button>
        <button type="button" disabled={busy} onClick={startEmail} className="block mx-auto text-sm text-muted-foreground underline">Send a new code</button>
        <button type="button" onClick={() => setStep({ kind: "choose" })} className="block mx-auto text-sm text-muted-foreground underline">Use another method</button>
      </div>
    );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Save these recovery codes somewhere safe. Each one signs you in once if you lose your phone. They won't be shown again.
      </p>
      <div className="grid grid-cols-2 gap-2 text-center font-mono text-sm font-semibold">
        {step.codes.map((c) => <span key={c}>{c}</span>)}
      </div>
      <Button variant="outline" className="w-full" onClick={() => copy(step.codes.join("\n"))}><Copy className="mr-2 h-4 w-4" />Copy all</Button>
      <Button className="w-full" onClick={() => onDone(step.session)}>I have saved them</Button>
    </div>
  );
}
