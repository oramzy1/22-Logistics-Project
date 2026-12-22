// Two-step verification and password reset calls (Backend routes/security.routes.ts, auth.routes.ts).
import { api } from "@/lib/api";

const APP_TYPE = "admin-dashboard";
const DEVICE_KEY = "admin_device_token";

export type TwoFactorMethod = "email" | "totp";
export type Challenge = { challengeToken: string; methods: TwoFactorMethod[]; email: string; verifyEveryDays: number };
export type SecuritySettings = {
  email: boolean;
  totp: boolean;
  verifyEveryDays: number;
  verifyEveryOptions: number[];
  recoveryCodesLeft: number;
  devices: { id: string; name: string; platform: string; lastUsedAt: string; current: boolean }[];
};
/** Sent instead of a session when this admin must set up two-step verification first. */
export type SetupRequired = { setupToken: string; email: string };
export type SignedIn = {
  token: string;
  trustToken?: string;
  user: { id: string; name: string; email: string; role: string; phone?: string | null; avatarUrl?: string | null };
};

/** Shows this browser already passed two-step verification. Kept after signing out. */
export const getDeviceToken = () => localStorage.getItem(DEVICE_KEY) ?? undefined;
export const saveDeviceToken = (token?: string) => {
  if (token) localStorage.setItem(DEVICE_KEY, token);
};

const firstMatch = (pairs: [RegExp, string][], fallback: string) =>
  pairs.find(([re]) => re.test(navigator.userAgent))?.[1] ?? fallback;
const browserName = () => {
  // Order matters: Edge and Opera also call themselves Chrome, and Chrome calls itself Safari.
  const browser = firstMatch([[/Edg\//, "Edge"], [/OPR\//, "Opera"], [/Firefox\//, "Firefox"], [/Chrome\//, "Chrome"], [/Safari\//, "Safari"]], "Browser");
  const os = firstMatch([[/Windows/, "Windows"], [/Android/, "Android"], [/iPhone|iPad/, "iOS"], [/Mac/, "Mac"], [/Linux/, "Linux"]], "a computer");
  return `${browser} on ${os}`;
};
const device = () => ({ trustToken: getDeviceToken(), name: browserName(), platform: "web" });

export const everyLabel = (days: number) => (days === 0 ? "Every sign-in" : days === 1 ? "Every day" : `Every ${days} days`);

export const security = {
  sendSignInCode: (challengeToken: string) => api.post("/auth/2fa/send-code", { challengeToken }),
  verifySignIn: (challengeToken: string, code: string) =>
    api.post<SignedIn>("/auth/2fa/verify", { challengeToken, code, device: device(), appType: APP_TYPE }),

  forgotPassword: (email: string) => api.post("/auth/forgot-password", { email }),
  resetPassword: (email: string, code: string, newPassword: string) =>
    api.post("/auth/reset-password", { email, code, newPassword }),

  get: () => api.get<SecuritySettings>("/security"),
  sendCode: () => api.post("/security/code", {}),
  enableEmail: (code: string) => api.post<{ trustToken: string }>("/security/email/enable", { code, device: device() }),
  startTotp: (code: string) => api.post<{ secret: string; qr: string }>("/security/totp/start", { code }),
  confirmTotp: (code: string) =>
    api.post<{ trustToken: string; recoveryCodes: string[] }>("/security/totp/confirm", { code, device: device() }),
  disable: (method: TwoFactorMethod, code: string) => api.post("/security/disable", { method, code }),
  newRecoveryCodes: (code: string) => api.post<{ recoveryCodes: string[] }>("/security/recovery-codes", { code }),
  setVerifyEvery: (days: number) => api.patch("/security/verify-every", { days }),
  removeDevice: (id: string) => api.delete(`/security/devices/${id}`),

  // Admin invitations (no session yet)
  checkInvite: (email: string, code: string) =>
    api.post<{ name: string; adminRole: string; require2fa: boolean }>("/admin/invites/check", { email, code }),
  acceptInvite: (email: string, code: string, name: string, password: string) =>
    api.post<SignedIn>("/admin/invites/accept", { email, code, name, password, trustToken: getDeviceToken() }),

  // Required two-step setup, proved by a setup token
  setupTotpStart: (setupToken: string) => api.post<{ secret: string; qr: string }>("/admin/2fa-setup/totp/start", { setupToken }),
  setupTotpConfirm: (setupToken: string, code: string) =>
    api.post<SignedIn & { recoveryCodes: string[] }>("/admin/2fa-setup/totp/confirm", { setupToken, code, device: device() }),
  setupEmailSend: (setupToken: string) => api.post("/admin/2fa-setup/email/send", { setupToken }),
  setupEmailConfirm: (setupToken: string, code: string) =>
    api.post<SignedIn>("/admin/2fa-setup/email/confirm", { setupToken, code, device: device() }),
};

/** Same rules as Backend/src/lib/password.validator.ts. */
export const PASSWORD_RULES: [string, (p: string) => boolean][] = [
  ["At least 8 characters", (p) => p.length >= 8],
  ["An uppercase letter", (p) => /[A-Z]/.test(p)],
  ["A lowercase letter", (p) => /[a-z]/.test(p)],
  ["A special character (@, &, $...)", (p) => /[@&$!#%^*?~`\-_+=<>]/.test(p)],
];
export const isPasswordValid = (p: string) => PASSWORD_RULES.every(([, ok]) => ok(p));
