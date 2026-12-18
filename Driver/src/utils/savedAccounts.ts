// The list of accounts shown on the sign-in screen. Only plain data here; the
// phone's keychain is handled in deviceAuth.ts.

/** An account with fingerprint or face sign-in on this phone. */
export type SavedAccount = { id: string; name: string; email: string; photo?: string; business?: boolean };

/** The signed-in user, as the server sends it. */
export type AccountUser = {
  id: string;
  name: string;
  email: string;
  role?: string | null;
  avatarUrl?: string | null;
  businessProfile?: { logoUrl?: string | null } | null;
};

/** "ada.okafor@mail.com" -> "ad•••@mail.com". Anyone holding the phone can see the sign-in screen. */
export const maskEmail = (email: string) => {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 2)}•••@${domain}`;
};

export const toSavedAccount = (user: AccountUser): SavedAccount => {
  const business = user.role === "BUSINESS";
  const photo = (business ? user.businessProfile?.logoUrl : null) ?? user.avatarUrl;
  return { id: user.id, name: user.name, email: maskEmail(user.email), ...(photo ? { photo } : {}), ...(business ? { business } : {}) };
};

/** Adds or updates the account and puts it first, so the last one used is on top. */
export const putFirst = (list: SavedAccount[], account: SavedAccount) => [account, ...list.filter((a) => a.id !== account.id)];

export const initialsOf = (name: string) =>
  name.trim().split(/\s+/).map((n) => n[0]).join("").slice(0, 2).toUpperCase() || "?";

const MAX_TOKENS = 20; // the server checks no more than this

/** Keeps one trusted-phone token per account, dropping the least recently used. */
export const withToken = (tokens: [string, string][], userId: string, token: string): [string, string][] =>
  [...tokens.filter(([id]) => id !== userId), [userId, token] as [string, string]].slice(-MAX_TOKENS);
