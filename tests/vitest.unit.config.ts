import { defineConfig } from 'vitest/config';

// Offline unit tests: no API server, no database, no Paystack.
// Backend I/O (prisma, socket.io, push, email) is mocked per test file.
export default defineConfig({
  test: {
    include: ['unit/**/*.test.ts'],
    environment: 'node',
    reporters: ['default'],
  },
});
