import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import { WebSocket } from 'ws';
import { buildApp } from '../src/app.js';
import { NetplaySignalingManager } from '../src/signaling/netplay-signaling.js';
import { SignalingMessage } from '@retro-pi-hub/shared';

describe('Seam: Netplay WebSocket Signaling Server (Ticket #06)', () => {
  let app: ReturnType<typeof buildApp>;
  let wsUrl: string;

  beforeEach(async () => {
    app = buildApp({
      romsDir: '/tmp',
      savesDir: '/tmp'
    });
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    wsUrl = address.replace('http://', 'ws://') + '/ws/netplay';
  });

  afterEach(async () => {
    await app.close();
  });

  function connectClient(): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      ws.on('open', () => resolve(ws));
      ws.on('error', reject);
    });
  }

  function waitForMessage<T = unknown>(ws: WebSocket): Promise<SignalingMessage<T>> {
    return new Promise((resolve) => {
      ws.once('message', (data) => {
        resolve(JSON.parse(data.toString()));
      });
    });
  }

  it('should allow host to create a room and receive a 4-character code', async () => {
    const host = await connectClient();

    host.send(
      JSON.stringify({
        action: 'create_room',
        senderId: 'host-1'
      })
    );

    const reply = await waitForMessage(host);
    expect(reply.action).toBe('room_created');
    expect(reply.roomCode).toBeDefined();
    expect(reply.roomCode).toMatch(/^[A-Z0-9]{4}$/);

    host.close();
  });

  it('should allow guest to join room and relay SDP/ICE between host and guest', async () => {
    const host = await connectClient();
    const guest = await connectClient();

    // 1. Host creates room
    host.send(
      JSON.stringify({
        action: 'create_room',
        senderId: 'host-1'
      })
    );
    const roomCreated = await waitForMessage(host);
    const roomCode = roomCreated.roomCode!;

    // 2. Guest joins room
    const hostPromise = waitForMessage(host);
    guest.send(
      JSON.stringify({
        action: 'join_room',
        senderId: 'guest-1',
        roomCode
      })
    );

    const guestJoinedSelf = await waitForMessage(guest);
    expect(guestJoinedSelf.action).toBe('peer_joined');

    const guestJoinedNotification = await hostPromise;
    expect(guestJoinedNotification.action).toBe('peer_joined');
    expect(guestJoinedNotification.senderId).toBe('guest-1');

    // 3. Host sends SDP offer
    const guestOfferPromise = waitForMessage(guest);
    host.send(
      JSON.stringify({
        action: 'sdp_offer',
        senderId: 'host-1',
        roomCode,
        payload: { sdp: 'v=0 offer' }
      })
    );

    const receivedOffer = await guestOfferPromise;
    expect(receivedOffer.action).toBe('sdp_offer');
    expect(receivedOffer.payload).toEqual({ sdp: 'v=0 offer' });

    // 4. Guest sends SDP answer
    const hostAnswerPromise = waitForMessage(host);
    guest.send(
      JSON.stringify({
        action: 'sdp_answer',
        senderId: 'guest-1',
        roomCode,
        payload: { sdp: 'v=0 answer' }
      })
    );

    const receivedAnswer = await hostAnswerPromise;
    expect(receivedAnswer.action).toBe('sdp_answer');
    expect(receivedAnswer.payload).toEqual({ sdp: 'v=0 answer' });

    host.close();
    guest.close();
  });

  it('should remove custom senderId key on disconnect and emit peer_left with custom senderId', async () => {
    const host = await connectClient();
    const guest = await connectClient();

    host.send(JSON.stringify({ action: 'create_room', senderId: 'custom-host' }));
    const roomCreated = await waitForMessage(host);
    const roomCode = roomCreated.roomCode!;

    const hostJoinPromise = waitForMessage(host);
    guest.send(JSON.stringify({ action: 'join_room', senderId: 'custom-guest', roomCode }));
    await waitForMessage(guest);
    await hostJoinPromise;

    const hostLeftPromise = waitForMessage(host);
    guest.close();

    const leftMsg = await hostLeftPromise;
    expect(leftMsg.action).toBe('peer_left');
    expect(leftMsg.senderId).toBe('custom-guest');

    // Sending an offer after guest disconnected should not deliver to closed/leaked peer,
    // and re-joining with same senderId should work cleanly
    const guest2 = await connectClient();
    const hostRejoinPromise = waitForMessage(host);
    guest2.send(JSON.stringify({ action: 'join_room', senderId: 'custom-guest', roomCode }));
    const guest2Joined = await waitForMessage(guest2);
    expect(guest2Joined.action).toBe('peer_joined');
    await hostRejoinPromise;

    host.close();
    guest2.close();
  });

  it('should route sdp_offer exclusively to targetPeerId when provided', async () => {
    const host = await connectClient();
    const guest1 = await connectClient();
    const guest2 = await connectClient();

    host.send(JSON.stringify({ action: 'create_room', senderId: 'host-1' }));
    const { roomCode } = await waitForMessage(host);

    const h1 = waitForMessage(host);
    guest1.send(JSON.stringify({ action: 'join_room', senderId: 'guest-1', roomCode }));
    await waitForMessage(guest1);
    await h1;

    const h2 = waitForMessage(host);
    guest2.send(JSON.stringify({ action: 'join_room', senderId: 'guest-2', roomCode }));
    await waitForMessage(guest2);
    await h2;

    let guest1ReceivedUnexpected = false;
    guest1.on('message', () => {
      guest1ReceivedUnexpected = true;
    });

    const guest2OfferPromise = waitForMessage(guest2);
    host.send(
      JSON.stringify({
        action: 'sdp_offer',
        senderId: 'host-1',
        targetPeerId: 'guest-2',
        roomCode,
        payload: { sdp: 'targeted-offer' }
      })
    );

    const offer = await guest2OfferPromise;
    expect(offer.action).toBe('sdp_offer');
    expect(offer.payload).toEqual({ sdp: 'targeted-offer' });

    await new Promise((r) => setTimeout(r, 40));
    expect(guest1ReceivedUnexpected).toBe(false);

    host.close();
    guest1.close();
    guest2.close();
  });

  it('should prune stale rooms after roomTtlMs', async () => {
    const ttlApp = Fastify({ logger: false });
    await ttlApp.register(websocket);
    const manager = new NetplaySignalingManager({ roomTtlMs: 40 });
    ttlApp.register(async (instance) => {
      instance.get('/ws/netplay', { websocket: true }, (socket) => {
        manager.handleConnection(socket);
      });
    });
    const ttlAddr = await ttlApp.listen({ port: 0, host: '127.0.0.1' });
    const ttlWsUrl = ttlAddr.replace('http://', 'ws://') + '/ws/netplay';

    const connect = () =>
      new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(ttlWsUrl);
        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
      });

    try {
      const host = await connect();
      host.send(JSON.stringify({ action: 'create_room', senderId: 'host-ttl' }));
      const created = await waitForMessage(host);
      const roomCode = created.roomCode!;

      await new Promise((r) => setTimeout(r, 60));

      const guest = await connect();
      guest.send(JSON.stringify({ action: 'join_room', senderId: 'guest-ttl', roomCode }));
      const errMsg = await waitForMessage<{ message: string }>(guest);
      expect(errMsg.action).toBe('error');
      expect(errMsg.payload?.message).toBe('Room not found');

      host.close();
      guest.close();
    } finally {
      await ttlApp.close();
    }
  });
});
