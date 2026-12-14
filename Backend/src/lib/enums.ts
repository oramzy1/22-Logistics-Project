/** Narrow an untrusted value (e.g. a query string) to a Prisma enum member. */
export const isEnum = <E extends Record<string, string>>(e: E, v: unknown): v is E[keyof E] =>
  typeof v === "string" && (Object.values(e) as string[]).includes(v);
