import jwt from "jsonwebtoken";

export type AuthTokenPayload = { id: string; role: string };

/** Roles a user may choose for themselves at sign-up. ADMIN is never self-assignable. */
export const SELF_SIGNUP_ROLES = ["INDIVIDUAL", "BUSINESS", "DRIVER"] as const;
export type SelfSignupRole = (typeof SELF_SIGNUP_ROLES)[number];
export const toSelfSignupRole = (v: unknown, fallback: SelfSignupRole): SelfSignupRole =>
  (SELF_SIGNUP_ROLES as readonly string[]).includes(v as string) ? (v as SelfSignupRole) : fallback;

let warnedWeak = false;
function secret(): string {
  const s = process.env.JWT_SECRET;
  // Fail closed: never fall back to a hard-coded secret.
  if (!s) throw new Error("JWT_SECRET is not set");
  if (s.length < 32 && !warnedWeak) {
    warnedWeak = true;
    console.warn("⚠️  JWT_SECRET is shorter than 32 characters - rotate it to a long random value.");
  }
  return s;
}

export const signAuthToken = (payload: AuthTokenPayload, expiresIn: string | number) =>
  jwt.sign(payload, secret(), { expiresIn } as jwt.SignOptions);

// Proof that the first sign-in step passed, while the 2FA code is entered.
// It has no id/role, so verifyAuthToken rejects it as a session.
export const signChallengeToken = (userId: string) =>
  jwt.sign({ sub: userId, purpose: "2fa" }, secret(), { expiresIn: "15m" });

export const verifyChallengeToken = (token: string): string => {
  const decoded = jwt.verify(token, secret());
  if (typeof decoded !== "object" || decoded.purpose !== "2fa" || typeof decoded.sub !== "string")
    throw new Error("Malformed challenge");
  return decoded.sub;
};

export const verifyAuthToken = (token: string): AuthTokenPayload => {
  const decoded = jwt.verify(token, secret());
  if (typeof decoded !== "object" || typeof decoded.id !== "string" || typeof decoded.role !== "string")
    throw new Error("Malformed token");
  return { id: decoded.id, role: decoded.role };
};

// Proof that the password (or invitation) step passed, for an admin who must
// set up two-step verification before getting a session.
export const signSetupToken = (userId: string) =>
  jwt.sign({ sub: userId, purpose: "2fa-setup" }, secret(), { expiresIn: "30m" });

export const verifySetupToken = (token: string): string => {
  const decoded = jwt.verify(token, secret());
  if (typeof decoded !== "object" || decoded.purpose !== "2fa-setup" || typeof decoded.sub !== "string")
    throw new Error("Malformed setup token");
  return decoded.sub;
};
