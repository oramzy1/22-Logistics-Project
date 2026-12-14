// Real Socket.IO server + client over localhost; only the database is mocked.
import { createServer, Server as HttpServer } from 'node:http';
import { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { io as ioClient, Socket as ClientSocket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'socket-test-secret-0123456789abcdef0123';

const h = vi.hoisted(() => {
  const users: Record<string, { id: string; role: string; name: string; isActive: boolean; isDeleted: boolean }> = {
    customer: { id: 'customer', role: 'INDIVIDUAL', name: 'Ada Customer', isActive: true, isDeleted: false },
    driver: { id: 'driver', role: 'DRIVER', name: 'Dan Driver', isActive: true, isDeleted: false },
    intruder: { id: 'intruder', role: 'INDIVIDUAL', name: 'Eve', isActive: true, isDeleted: false },
    admin: { id: 'admin', role: 'ADMIN', name: 'Admin', isActive: true, isDeleted: false },
    banned: { id: 'banned', role: 'INDIVIDUAL', name: 'Banned', isActive: false, isDeleted: false },
  };
  const booking = { id: 'bk-1', customerId: 'customer', driverId: 'driver' };
  return {
    users,
    booking,
    prisma: {
      user: { findUnique: vi.fn(async ({ where }: any) => users[where.id] ?? null) },
      booking: { findUnique: vi.fn(async ({ where }: any) => (where.id === booking.id ? booking : null)) },
      driverProfile: { findUnique: vi.fn(async ({ where }: any) => (where.userId === 'driver' ? { id: 'dp-1' } : null)) },
      supportTicket: { findUnique: vi.fn(async ({ where }: any) => (where.id === 't-1' ? { userId: 'customer' } : null)) },
      tripMessages: {
        findMany: vi.fn(async () => [
          { id: 'm0', message: 'hi', senderName: 'Ada Customer', senderId: 'customer', bookingId: 'bk-1', createdAt: new Date(), isRead: false },
        ]),
        create: vi.fn(async ({ data }: any) => ({ id: 'm1', ...data, isRead: false, createdAt: new Date() })),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
    },
    createNotification: vi.fn(),
  };
});
vi.mock('../../Backend/src/lib/prisma', () => ({ default: h.prisma }));
vi.mock('../../Backend/src/lib/notifications', () => ({ createNotification: h.createNotification }));

import { getIO, initSocket } from '../../Backend/src/lib/socket';

let http: HttpServer;
let url: string;
const clients: ClientSocket[] = [];

const tokenFor = (id: string) => jwt.sign({ id, role: h.users[id]?.role ?? 'INDIVIDUAL' }, SECRET);

function connect(auth?: { token?: string }): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const c = ioClient(url, { transports: ['websocket'], auth, reconnection: false, forceNew: true });
    clients.push(c);
    c.on('connect', () => resolve(c));
    c.on('connect_error', (e) => reject(e));
  });
}
const tick = (ms = 150) => new Promise((r) => setTimeout(r, ms));
/** Resolves with the first payload of `event`, or null if none arrives in time. */
const next = (c: ClientSocket, event: string, ms = 400) =>
  new Promise<any>((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    c.once(event, (p) => { clearTimeout(t); resolve(p); });
  });

beforeAll(async () => {
  process.env.JWT_SECRET = SECRET;
  http = createServer();
  initSocket(http);
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', () => r()));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterEach(() => { while (clients.length) clients.pop()!.disconnect(); });
afterAll(async () => {
  getIO().close();
  await new Promise((r) => http.close(r));
});
beforeEach(() => vi.clearAllMocks());

describe('socket handshake authentication', () => {
  it('refuses connections without a token', async () => {
    await expect(connect()).rejects.toThrow('unauthorized');
  });
  it('refuses forged tokens', async () => {
    await expect(connect({ token: jwt.sign({ id: 'customer', role: 'ADMIN' }, 'secret') })).rejects.toThrow('unauthorized');
  });
  it('refuses deactivated users', async () => {
    await expect(connect({ token: tokenFor('banned') })).rejects.toThrow('unauthorized');
  });
  it('accepts a valid token', async () => {
    const c = await connect({ token: tokenFor('customer') });
    expect(c.connected).toBe(true);
  });
});

describe('room isolation', () => {
  it("joining someone else's user room by id does nothing", async () => {
    const eve = await connect({ token: tokenFor('intruder') });
    eve.emit('join', 'customer'); // the old server put her in user:customer
    await tick();
    const leaked = next(eve, 'booking:updated');
    getIO().to('user:customer').emit('booking:updated', { id: 'bk-1', pickupAddress: 'secret address' });
    expect(await leaked).toBeNull();
  });

  it('a user still receives events for their own room', async () => {
    const ada = await connect({ token: tokenFor('customer') });
    await tick();
    const got = next(ada, 'booking:updated');
    getIO().to('user:customer').emit('booking:updated', { id: 'bk-1' });
    expect(await got).toEqual({ id: 'bk-1' });
  });

  it('non-drivers cannot join the driver ride pool', async () => {
    const eve = await connect({ token: tokenFor('intruder') });
    eve.emit('join_pool');
    eve.emit('join_driver', 'dp-1');
    await tick();
    const leaked = next(eve, 'ride:new_request');
    getIO().to('drivers:available').emit('ride:new_request', { booking: { id: 'bk-2' } });
    expect(await leaked).toBeNull();
  });

  it('drivers join the pool and their own driver room', async () => {
    const dan = await connect({ token: tokenFor('driver') });
    dan.emit('join_driver', 'someone-elses-profile');
    await tick();
    const got = next(dan, 'ride:new_request');
    getIO().to('drivers:available').emit('ride:new_request', { booking: { id: 'bk-2' } });
    expect(await got).toEqual({ booking: { id: 'bk-2' } });
    expect(getIO().sockets.adapter.rooms.has('driver:dp-1')).toBe(true);
    expect(getIO().sockets.adapter.rooms.has('driver:someone-elses-profile')).toBe(false);
  });

  it('only admins get the admin dashboard channel', async () => {
    const eve = await connect({ token: tokenFor('intruder') });
    const err = next(eve, 'admin:error');
    eve.emit('join_admin', 'any-token');
    expect(await err).toEqual({ message: 'Unauthorized' });

    const admin = await connect({ token: tokenFor('admin') });
    const ok = next(admin, 'admin:joined');
    admin.emit('join_admin');
    expect(await ok).toBeTruthy();
  });

  it("support tickets are only joinable by their owner or an admin", async () => {
    const eve = await connect({ token: tokenFor('intruder') });
    eve.emit('support:join_ticket', 't-1');
    await tick();
    const leaked = next(eve, 'support:new_message');
    getIO().to('ticket:t-1').emit('support:new_message', { ticketId: 't-1' });
    expect(await leaked).toBeNull();
  });
});

describe('trip chat', () => {
  it('outsiders get no message history', async () => {
    const eve = await connect({ token: tokenFor('intruder') });
    const hist = next(eve, 'trip:history');
    eve.emit('trip:join', 'bk-1');
    expect(await hist).toBeNull();
    expect(h.prisma.tripMessages.findMany).not.toHaveBeenCalled();
  });

  it('participants get history', async () => {
    const ada = await connect({ token: tokenFor('customer') });
    const hist = next(ada, 'trip:history');
    ada.emit('trip:join', 'bk-1');
    expect(await hist).toHaveLength(1);
  });

  it('outsiders cannot send messages into a trip', async () => {
    const eve = await connect({ token: tokenFor('intruder') });
    const err = next(eve, 'trip:message_error');
    eve.emit('trip:send_message', { bookingId: 'bk-1', message: 'hello', senderId: 'customer', targetUserId: 'driver' });
    expect(await err).toEqual({ error: 'Not allowed' });
    expect(h.prisma.tripMessages.create).not.toHaveBeenCalled();
  });

  it('sender identity and recipient come from the server, not the client', async () => {
    const ada = await connect({ token: tokenFor('customer') });
    const dan = await connect({ token: tokenFor('driver') });
    const eve = await connect({ token: tokenFor('intruder') });
    await tick();
    const toDriver = next(dan, 'trip:new_message');
    const toEve = next(eve, 'trip:new_message');

    ada.emit('trip:send_message', {
      bookingId: 'bk-1',
      message: 'On my way down',
      senderId: 'driver', // spoof attempt
      sender: 'Fake Name', // spoof attempt
      targetUserId: 'intruder', // redirect attempt
    });

    const msg = await toDriver;
    expect(msg).toMatchObject({ senderId: 'customer', sender: 'Ada Customer', message: 'On my way down' });
    expect(await toEve).toBeNull();
    expect(h.prisma.tripMessages.create).toHaveBeenCalledWith({
      data: { bookingId: 'bk-1', senderId: 'customer', senderName: 'Ada Customer', message: 'On my way down' },
    });
  });

  it('rejects empty and oversized messages', async () => {
    const ada = await connect({ token: tokenFor('customer') });
    const e1 = next(ada, 'trip:message_error');
    ada.emit('trip:send_message', { bookingId: 'bk-1', message: '   ' });
    expect(await e1).toEqual({ error: 'Invalid message' });
    const e2 = next(ada, 'trip:message_error');
    ada.emit('trip:send_message', { bookingId: 'bk-1', message: 'x'.repeat(2001) });
    expect(await e2).toEqual({ error: 'Invalid message' });
  });
});

describe('call signalling', () => {
  it('calls ring only the other party of the booking, with the real caller identity', async () => {
    const ada = await connect({ token: tokenFor('customer') });
    const dan = await connect({ token: tokenFor('driver') });
    const eve = await connect({ token: tokenFor('intruder') });
    await tick();
    const ring = next(dan, 'call:incoming');
    const eveRing = next(eve, 'call:incoming');

    ada.emit('call:initiate', { bookingId: 'bk-1', targetUserId: 'intruder', callerId: 'driver', callerName: 'Fake', callType: 'audio' });

    expect(await ring).toMatchObject({ callerId: 'customer', callerName: 'Ada Customer', bookingId: 'bk-1', socketId: ada.id });
    expect(await eveRing).toBeNull();
  });

  it('outsiders cannot initiate calls on a booking', async () => {
    const dan = await connect({ token: tokenFor('driver') });
    const eve = await connect({ token: tokenFor('intruder') });
    await tick();
    const ring = next(dan, 'call:incoming');
    eve.emit('call:initiate', { bookingId: 'bk-1', callType: 'audio' });
    expect(await ring).toBeNull();
  });

  it('WebRTC relays only flow between paired call participants', async () => {
    const ada = await connect({ token: tokenFor('customer') });
    const dan = await connect({ token: tokenFor('driver') });
    const eve = await connect({ token: tokenFor('intruder') });
    await tick();

    // Outsider can't push ICE/offers at a participant's socket.
    const evil = next(ada, 'call:ice_candidate');
    eve.emit('call:ice_candidate', { targetSocketId: ada.id, candidate: { c: 1 } });
    expect(await evil).toBeNull();

    // Driver answers the customer's call -> pair established -> ICE flows.
    const answered = next(ada, 'call:answered');
    dan.emit('call:answer', { targetSocketId: ada.id, accepted: true, bookingId: 'bk-1' });
    expect(await answered).toMatchObject({ accepted: true, answerSocketId: dan.id });

    const ice = next(dan, 'call:ice_candidate');
    ada.emit('call:ice_candidate', { targetSocketId: dan.id, candidate: { c: 2 } });
    expect(await ice).toEqual({ candidate: { c: 2 } });
  });
});
