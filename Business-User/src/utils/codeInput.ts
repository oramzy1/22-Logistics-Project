/**
 * Next value of a one-time-code field. Accepts typing, pasting ("123 456",
 * "Your code is 123456") and pasting over digits that are already there.
 */
export function nextCode(previous: string, text: string, length = 6): string {
  const digits = text.replace(/\D/g, "");
  if (digits.length <= length) return digits;
  // More than fits: a whole new code was pasted after the old digits, or one digit too many was typed.
  const added = digits.startsWith(previous) ? digits.slice(previous.length) : digits;
  return added.length >= length ? added.slice(0, length) : digits.slice(0, length);
}
