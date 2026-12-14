import crypto from "crypto";
import jwt from "jsonwebtoken";

// Verifies a Sign in with Apple identity token against Apple's published keys.
const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_KEYS_URL = "https://appleid.apple.com/auth/keys";
const KEY_CACHE_MS = 6 * 60 * 60 * 1000;

/** Bundle IDs of our iOS apps; override with APPLE_BUNDLE_IDS="a,b". */
const audiences = () =>
  (process.env.APPLE_BUNDLE_IDS ??
    "com.vendoramarketplace.logistics,com.vendoramarketplace.logisticsdriver")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

type Jwk = crypto.JsonWebKey & { kid: string };
let cache: { keys: Jwk[]; at: number } | null = null;

async function appleKeys(force = false): Promise<Jwk[]> {
  if (!force && cache && Date.now() - cache.at < KEY_CACHE_MS) return cache.keys;
  const res = await fetch(APPLE_KEYS_URL);
  if (!res.ok) throw new Error(`Apple keys fetch failed: ${res.status}`);
  const { keys } = (await res.json()) as { keys: Jwk[] };
  cache = { keys, at: Date.now() };
  return keys;
}

export type AppleIdentity = { sub: string; email?: string };

export async function verifyAppleIdentityToken(identityToken: string): Promise<AppleIdentity> {
  const header = jwt.decode(identityToken, { complete: true })?.header;
  if (!header?.kid) throw new Error("Invalid Apple token");

  let jwk = (await appleKeys()).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await appleKeys(true)).find((k) => k.kid === header.kid); // key rotation
  if (!jwk) throw new Error("Unknown Apple signing key");

  const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
  const payload = jwt.verify(identityToken, publicKey, {
    algorithms: ["RS256"],
    issuer: APPLE_ISSUER,
    audience: audiences() as [string, ...string[]],
  }) as jwt.JwtPayload;

  if (typeof payload.sub !== "string") throw new Error("Invalid Apple token");
  return { sub: payload.sub, email: typeof payload.email === "string" ? payload.email : undefined };
}
