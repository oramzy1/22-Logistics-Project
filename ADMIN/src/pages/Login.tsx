import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CodeEntry, SixDigits } from "@/components/CodeEntry";
import { LabeledInput, NewPasswordFields, PasswordInput } from "@/components/PasswordFields";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Challenge, isPasswordValid, security, SetupRequired, SignedIn } from "@/lib/security";
import { TwoFactorSetup } from "@/components/TwoFactorSetup";

type Step = "password" | "code" | "forgot" | "reset" | "invite" | "inviteDetails" | "setup";
const TITLES: Record<Step, [string, string]> = {
  password: ["Admin sign in", "Enter your credentials to continue"],
  code: ["Two-step verification", "Confirm it is you"],
  forgot: ["Forgot password", "We will email you a code to set a new password"],
  reset: ["Set a new password", "Enter the code we emailed you"],
  invite: ["Accept your invitation", "Enter the email you were invited with and the code from the email"],
  inviteDetails: ["Create your admin account", "Choose the name and password you'll sign in with"],
  setup: ["Set up two-step verification", "One more step to protect your account"],
};

const Login = () => {
  const { login, completeSignIn } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // The invitation email's button opens /login?invite=CODE&email=...
  const [step, setStep] = useState<Step>(params.get("invite") ? "invite" : "password");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [inviteCode, setInviteCode] = useState(params.get("invite") ?? "");
  const [name, setName] = useState("");
  const [setup, setSetup] = useState<SetupRequired | null>(null);
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  const home = () => navigate("/", { replace: true });
  const go = (next: Step) => {
    setCode("");
    setNewPassword("");
    setConfirm("");
    setStep(next);
  };

  const run = (fn: () => Promise<void>) => async (e?: React.SyntheticEvent) => {
    e?.preventDefault();
    setLoading(true);
    try {
      await fn();
    } catch (err) {
      toast.error((err as Error).message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  /** Sign-in needs a code, or two-step setup first: move to that step. Otherwise rethrows. */
  const nextStep = (err: unknown) => {
    if (err instanceof ApiError && err.data.code === "TWO_FACTOR_REQUIRED") {
      setChallenge(err.data as unknown as Challenge);
      return go("code");
    }
    if (err instanceof ApiError && err.data.code === "TWO_FACTOR_SETUP_REQUIRED") {
      setSetup(err.data as unknown as SetupRequired);
      return go("setup");
    }
    throw err;
  };

  const signIn = run(async () => {
    try {
      await login(email, password);
      home();
    } catch (err) {
      nextStep(err);
    }
  });

  const checkInvite = run(async () => {
    const invite = await security.checkInvite(email, inviteCode);
    setName(invite.name);
    go("inviteDetails");
  });

  const acceptInvite = run(async () => {
    if (!name.trim()) throw new Error("Please enter your name");
    if (!isPasswordValid(newPassword)) throw new Error("The password does not meet the requirements");
    if (newPassword !== confirm) throw new Error("The passwords do not match");
    try {
      completeSignIn(await security.acceptInvite(email, inviteCode, name.trim(), newPassword));
      toast.success("Welcome to the 22Logistics admin team");
      home();
    } catch (err) {
      // The account now exists: later steps continue with sign-in.
      setPassword("");
      nextStep(err);
    }
  });

  const finishSetup = (session: SignedIn) => {
    completeSignIn(session);
    toast.success("Two-step verification is on");
    home();
  };

  const verify = async (value: string) => {
    if (!challenge) return;
    try {
      completeSignIn(await security.verifySignIn(challenge.challengeToken, value));
      home();
    } catch (err) {
      if (err instanceof ApiError && err.data.code === "CHALLENGE_EXPIRED") {
        toast.info("That sign-in took too long. Please sign in again.");
        go("password");
      }
      throw err;
    }
  };

  const requestReset = run(async () => {
    await security.forgotPassword(email);
    toast.success("If that email has an account, a code is on its way.");
    go("reset");
  });

  const reset = run(async () => {
    if (code.length !== 6) throw new Error("Please enter the 6-digit code");
    if (!isPasswordValid(newPassword)) throw new Error("The new password does not meet the requirements");
    if (newPassword !== confirm) throw new Error("The passwords do not match");
    await security.resetPassword(email, code, newPassword);
    toast.success("Password changed. Please sign in.");
    setPassword("");
    go("password");
  });

  const submit = (label: string) => (
    <Button type="submit" className="w-full" disabled={loading}>
      {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{label}
    </Button>
  );
  const link = (label: string, onClick: () => void) => (
    <button type="button" disabled={loading} onClick={onClick} className="block mx-auto text-sm text-muted-foreground underline hover:text-foreground">
      {label}
    </button>
  );
  const emailField = (
    <LabeledInput label="Email" type="email" required autoComplete="email" value={email}
      onChange={(e) => setEmail(e.target.value)} placeholder="admin@22logistics.com" />
  );
  const [title, subtitle] = TITLES[step];

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-surface border border-border rounded-xl p-6 space-y-5">
        <div>
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>
        </div>

        {step === "password" && (
          <form onSubmit={signIn} className="space-y-4">
            {emailField}
            <PasswordInput label="Password" autoComplete="current-password" value={password} onChange={setPassword} />
            {submit("Sign in")}
            {link("Forgot password?", () => go("forgot"))}
            {link("I have an invitation", () => go("invite"))}
          </form>
        )}

        {step === "invite" && (
          <form onSubmit={checkInvite} className="space-y-4">
            {emailField}
            <LabeledInput label="Invitation code" required autoComplete="off" value={inviteCode} maxLength={12}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())} placeholder="8 letters and numbers" />
            {submit("Continue")}
            {link("Back to sign in", () => go("password"))}
          </form>
        )}

        {step === "inviteDetails" && (
          <form onSubmit={acceptInvite} className="space-y-4">
            <LabeledInput label="Your name" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            <NewPasswordFields password={newPassword} confirm={confirm} onPassword={setNewPassword} onConfirm={setConfirm} />
            {submit("Create account")}
            {link("Back", () => go("invite"))}
          </form>
        )}

        {step === "setup" && setup && (
          <TwoFactorSetup setup={setup} onDone={finishSetup} onExpired={() => go("password")} />
        )}

        {step === "code" && challenge && (
          <>
            <CodeEntry
              methods={challenge.methods}
              email={challenge.email}
              sendEmailCode={() => security.sendSignInCode(challenge.challengeToken)}
              onSubmit={verify}
            />
            {link("Back to sign in", () => go("password"))}
          </>
        )}

        {step === "forgot" && (
          <form onSubmit={requestReset} className="space-y-4">
            {emailField}
            {submit("Send code")}
            {link("Back to sign in", () => go("password"))}
          </form>
        )}

        {step === "reset" && (
          <form onSubmit={reset} className="space-y-4">
            <p className="text-sm text-muted-foreground">Sent to {email}. The code is valid for 15 minutes.</p>
            <SixDigits value={code} onChange={setCode} />
            <NewPasswordFields password={newPassword} confirm={confirm} onPassword={setNewPassword} onConfirm={setConfirm} />
            {submit("Change password")}
            {link("Send a new code", () => requestReset())}
            {link("Back to sign in", () => go("password"))}
          </form>
        )}
      </div>
    </div>
  );
};

export default Login;
