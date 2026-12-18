import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ post: vi.fn(async () => ({ data: {} })) }));
vi.mock('../../Backend/node_modules/axios', () => ({ default: { post: h.post }, post: h.post }));

import { sendPasswordResetEmail, sendSecurityCodeEmail, sendVerificationEmail } from '../../Backend/src/lib/email.service';

beforeEach(() => h.post.mockClear());

describe('code emails are easy for mail apps to read', () => {
  it.each([['verification', sendVerificationEmail], ['password reset', sendPasswordResetEmail], ['security', sendSecurityCodeEmail]])(
    '%s: the code is unbroken in the subject, the page and the plain text, with no other 4-8 digit number', async (_n, send) => {
      await send('a@b.co', '482913');
      const body = (h.post.mock.calls[0] as unknown as any[])[1];
      expect(body.subject.startsWith('482913 is your 22Logistics')).toBe(true);
      expect(body.textContent).toContain('\n482913\n');
      expect(body.htmlContent).toContain('>482913<');
      const visible = body.htmlContent.replace(/<[^>]*>/g, ' ');
      for (const text of [body.subject, body.textContent, visible])
        expect(new Set(text.match(/\b\d{4,8}\b/g))).toEqual(new Set(['482913']));
    });
});
