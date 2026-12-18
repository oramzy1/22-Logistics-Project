import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, Loader2, Lock, Mail, Monitor, Shield, Trash2, UserRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { CodeEntry, SixDigits } from "@/components/CodeEntry";
import { LabeledInput, NewPasswordFields, PasswordInput } from "@/components/PasswordFields";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { initialsOf, useAuth } from "@/lib/auth";
import { everyLabel, isPasswordValid, saveDeviceToken, security, TwoFactorMethod } from "@/lib/security";

const fail = (e: unknown) => {
  toast.error((e as Error).message || "Something went wrong. Please try again.");
};

const Card = ({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: React.ReactNode }) => (
  <section className="bg-surface rounded-xl border border-border p-5">
    <div className="flex items-center gap-2 mb-4 pb-3 border-b border-border">
      <Icon className="h-4 w-4 text-accent" />
      <h3 className="font-semibold">{title}</h3>
    </div>
    <div className="space-y-4">{children}</div>
  </section>
);

const Submit = ({ busy, children }: { busy: boolean; children: React.ReactNode }) => (
  <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{children}</Button>
);

/** Runs one request at a time and shows its error. */
function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function ProfileCard() {
  const { user, updateUser } = useAuth();
  const { busy, run } = useBusy();
  // Until edited, show the saved values: they can arrive after the page opens.
  const [draft, setDraft] = useState<{ name?: string; phone?: string }>({});
  const name = draft.name ?? user?.name ?? "";
  const phone = draft.phone ?? user?.phone ?? "";
  const file = useRef<HTMLInputElement>(null);

  const save = () =>
    run(async () => {
      const { user: saved } = await api.patch<{ user: { name: string; phone: string | null } }>("/users/profile", { name: name.trim(), phone: phone.trim() });
      updateUser({ name: saved.name, phone: saved.phone });
      setDraft({});
      toast.success("Profile updated");
    });

  const upload = (picked?: File) => {
    if (file.current) file.current.value = "";
    if (!picked) return;
    return run(async () => {
      const form = new FormData();
      form.append("avatar", picked);
      const { avatarUrl } = await api.upload<{ avatarUrl: string }>("/users/avatar", form);
      updateUser({ avatarUrl });
      toast.success("Photo updated");
    });
  };

  return (
    <Card icon={UserRound} title="Profile">
      <div className="flex items-center gap-4">
        <Avatar className="h-16 w-16">
          <AvatarImage src={user?.avatarUrl ?? undefined} alt="" className="object-cover" />
          <AvatarFallback>{initialsOf(user?.name)}</AvatarFallback>
        </Avatar>
        <input ref={file} type="file" aria-label="Profile photo" accept="image/png,image/jpeg" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        <Button type="button" variant="outline" disabled={busy} onClick={() => file.current?.click()}>Change photo</Button>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-4">
        <LabeledInput label="Name" required autoComplete="name" value={name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
        <LabeledInput label="Phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))} />
        <Submit busy={busy}>Save profile</Submit>
      </form>
    </Card>
  );
}

function EmailCard() {
  const { user, updateUser } = useAuth();
  const qc = useQueryClient();
  const { busy, run } = useBusy();
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [waiting, setWaiting] = useState(false);

  const request = () =>
    run(async () => {
      await api.post("/admin/account/email", { newEmail, password });
      setCode("");
      setWaiting(true);
    });

  const confirm = (value = code) =>
    run(async () => {
      try {
        const { email } = await api.post<{ email: string }>("/admin/account/email/confirm", { code: value });
        updateUser({ email });
      } catch (e) {
        setCode("");
        throw e;
      }
      setWaiting(false);
      setNewEmail("");
      setPassword("");
      toast.success("Email changed");
      qc.invalidateQueries({ queryKey: ["security"] });
    });

  return (
    <Card icon={Mail} title="Email">
      <p className="text-sm text-muted-foreground">You sign in with <span className="font-medium text-foreground">{user?.email}</span>.</p>
      {waiting ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); confirm(); }}>
          <p className="text-sm">Enter the code sent to {newEmail}. Your email changes only after this step.</p>
          <SixDigits value={code} onChange={setCode} onComplete={confirm} />
          <div className="flex gap-2">
            <Submit busy={busy}>Confirm</Submit>
            <Button type="button" variant="ghost" onClick={() => setWaiting(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); request(); }}>
          <LabeledInput label="New email" type="email" required autoComplete="off" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
          <PasswordInput label="Your password" autoComplete="current-password" value={password} onChange={setPassword} />
          <Submit busy={busy}>Send code</Submit>
        </form>
      )}
    </Card>
  );
}

function PasswordCard() {
  const qc = useQueryClient();
  const { busy, run } = useBusy();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");

  const save = () =>
    run(async () => {
      if (!isPasswordValid(next)) throw new Error("The new password does not meet the requirements");
      if (next !== confirm) throw new Error("The passwords do not match");
      await api.patch("/users/password", { currentPassword: current, newPassword: next });
      setCurrent("");
      setNext("");
      setConfirm("");
      toast.success("Password changed");
      qc.invalidateQueries({ queryKey: ["security"] });
    });

  return (
    <Card icon={Lock} title="Password">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <PasswordInput label="Current password" autoComplete="current-password" value={current} onChange={setCurrent} />
        <NewPasswordFields password={next} confirm={confirm} onPassword={setNext} onConfirm={setConfirm} />
        <Submit busy={busy}>Change password</Submit>
      </form>
    </Card>
  );
}

type Flow =
  | { step: "code"; title: string; run: (code: string) => Promise<void> }
  | { step: "setup"; secret: string; qr: string }
  | { step: "recovery"; codes: string[] };

function TwoStepCard() {
  const { user } = useAuth();
  const { data: settings, isError, refetch } = useQuery({ queryKey: ["security"], queryFn: security.get, retry: 1 });
  const { busy, run } = useBusy();
  const [flow, setFlow] = useState<Flow | null>(null);
  const [setupCode, setSetupCode] = useState("");

  const methods: TwoFactorMethod[] = [...(settings?.totp ? (["totp"] as const) : []), ...(settings?.email ? (["email"] as const) : [])];
  const done = async (message: string) => {
    setFlow(null);
    toast.success(message);
    await refetch();
  };
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success("Copied"), () => toast.error("Could not copy"));

  const toggleEmail = (on: boolean) =>
    setFlow({
      step: "code",
      title: on ? "Turn on email codes" : "Turn off email codes",
      run: async (code) => {
        if (on) saveDeviceToken((await security.enableEmail(code)).trustToken);
        else await security.disable("email", code);
        await done(on ? "Email codes are on" : "Email codes are off");
      },
    });

  const toggleTotp = (on: boolean) =>
    setFlow({
      step: "code",
      title: on ? "First, confirm it is you" : "Turn off authenticator app",
      run: async (code) => {
        if (!on) {
          await security.disable("totp", code);
          return done("Authenticator app is off");
        }
        const { secret, qr } = await security.startTotp(code);
        setSetupCode("");
        setFlow({ step: "setup", secret, qr });
      },
    });

  const confirmSetup = (code = setupCode) =>
    run(async () => {
      try {
        const res = await security.confirmTotp(code);
        saveDeviceToken(res.trustToken);
        setFlow({ step: "recovery", codes: res.recoveryCodes });
        refetch();
      } catch (e) {
        setSetupCode("");
        throw e;
      }
    });

  const newCodes = () =>
    setFlow({
      step: "code",
      title: "New recovery codes",
      run: async (code) => {
        const { recoveryCodes } = await security.newRecoveryCodes(code);
        setFlow({ step: "recovery", codes: recoveryCodes });
        refetch();
      },
    });

  const act = (call: () => Promise<unknown>, message: string) =>
    run(async () => {
      await call();
      toast.success(message);
      await refetch();
    });

  const row = (title: string, desc: string, on: boolean, onChange: (v: boolean) => void) => (
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
      </div>
      <Switch checked={on} onCheckedChange={onChange} aria-label={title} />
    </div>
  );

  return (
    <Card icon={Shield} title="Two-step verification">
      {!settings ? (
        isError ? (
          <div className="text-sm text-muted-foreground space-y-3">
            <p>Your security settings could not be loaded.</p>
            <Button variant="outline" onClick={() => refetch()}>Try again</Button>
          </div>
        ) : <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <>
          {row("Authenticator app", "Google Authenticator or a similar app. Recommended.", settings.totp, toggleTotp)}
          {row("Email codes", `A code is sent to ${user?.email}.`, settings.email, toggleEmail)}

          {methods.length > 0 && (
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Ask for a code on this browser</span>
              <select
                className="h-9 w-full px-3 rounded-md border border-border bg-background text-sm"
                value={settings.verifyEveryDays}
                disabled={busy}
                onChange={(e) => { const days = Number(e.target.value); act(() => security.setVerifyEvery(days), "Saved"); }}
              >
                {settings.verifyEveryOptions.map((d) => <option key={d} value={d}>{everyLabel(d)}</option>)}
              </select>
              <span className="block text-xs text-muted-foreground">A new browser or computer is always asked for a code.</span>
            </label>
          )}

          {settings.totp && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm">{settings.recoveryCodesLeft} recovery codes left</p>
              <Button variant="outline" size="sm" onClick={newCodes}><KeyRound className="mr-2 h-4 w-4" />Get new codes</Button>
            </div>
          )}

          {settings.devices.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-border">
              <p className="text-sm font-medium">Remembered devices</p>
              {settings.devices.map((d) => (
                <div key={d.id} className="flex items-center gap-3 text-sm">
                  <Monitor className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span className="flex-1">
                    {d.name}{d.current ? " (this browser)" : ""}
                    <span className="block text-xs text-muted-foreground">
                      Last used {new Date(d.lastUsedAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}
                    </span>
                  </span>
                  <Button variant="ghost" size="icon" aria-label={`Remove ${d.name}`} disabled={busy} onClick={() => act(() => security.removeDevice(d.id), "Device removed")}>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Recovery codes are shown once, so that step closes only with its button. */}
      <Dialog open={!!flow} onOpenChange={(open) => { if (!open && flow?.step !== "recovery") setFlow(null); }}>
        <DialogContent className="max-w-md">
          {flow?.step === "code" && (
            <>
              <DialogHeader>
                <DialogTitle>{flow.title}</DialogTitle>
                <DialogDescription className="sr-only">Enter a verification code to continue.</DialogDescription>
              </DialogHeader>
              <CodeEntry methods={methods} email={user?.email} sendEmailCode={security.sendCode} onSubmit={flow.run} submitLabel="Continue" />
            </>
          )}
          {flow?.step === "setup" && (
            <>
              <DialogHeader>
                <DialogTitle>Set up authenticator app</DialogTitle>
                <DialogDescription>Scan this with Google Authenticator, or type in the key. Then enter the 6-digit code it shows.</DialogDescription>
              </DialogHeader>
              <img src={flow.qr} alt="QR code for your authenticator app" className="mx-auto h-44 w-44 rounded-md" />
              <button type="button" onClick={() => copy(flow.secret)} className="flex items-center justify-center gap-2 text-xs font-mono hover:underline">
                {flow.secret.match(/.{4}/g)?.join(" ")} <Copy className="h-3 w-3 shrink-0" />
              </button>
              <SixDigits value={setupCode} onChange={setSetupCode} onComplete={confirmSetup} />
              <Button disabled={busy || setupCode.length !== 6} onClick={() => confirmSetup()}>Turn on</Button>
            </>
          )}
          {flow?.step === "recovery" && (
            <>
              <DialogHeader>
                <DialogTitle>Save your recovery codes</DialogTitle>
                <DialogDescription>Each one signs you in once if you lose your authenticator app. They will not be shown again.</DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-2 gap-2 text-center font-mono text-sm font-semibold">
                {flow.codes.map((c) => <span key={c}>{c}</span>)}
              </div>
              <Button variant="outline" onClick={() => copy(flow.codes.join("\n"))}><Copy className="mr-2 h-4 w-4" />Copy all</Button>
              <Button onClick={() => setFlow(null)}>I have saved them</Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

const Account = () => (
  <div>
    <PageHeader title="My Account" subtitle="Your profile, password and sign-in security" />
    <div className="grid gap-6 lg:grid-cols-2 items-start">
      <div className="space-y-6"><ProfileCard /><EmailCard /></div>
      <div className="space-y-6"><TwoStepCard /><PasswordCard /></div>
    </div>
  </div>
);

export default Account;
