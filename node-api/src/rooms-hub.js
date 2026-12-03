import { findRoom, roomPayload, touchMember, applyRoomState, nowMs } from './rooms-core.js';
import { ROOM_ONLINE_MS } from './config.js';

const OPEN = 1;

/**
 * In-memory registry code -> Set<socket>. One timer per room does the 5s heartbeat:
 * updates last_seen of connected members, pings sockets, broadcasts presence.
 */
export class RoomHub {
  constructor({ db, log = console, heartbeatMs = 5000 }) {
    this.db = db;
    this.log = log;
    this.heartbeatMs = heartbeatMs;
    this.rooms = new Map(); // code -> Set<ws>
    this.timers = new Map(); // code -> Timeout
  }

  size(code) {
    return this.rooms.get(code)?.size ?? 0;
  }

  /** register an authenticated socket (socket.user = {utenteId}) */
  add(code, socket) {
    let set = this.rooms.get(code);
    if (!set) {
      set = new Set();
      this.rooms.set(code, set);
      const t = setInterval(() => this.heartbeat(code).catch((e) => this.log.error?.(e)), this.heartbeatMs);
      t.unref?.();
      this.timers.set(code, t);
    }
    set.add(socket);
  }

  remove(code, socket) {
    const set = this.rooms.get(code);
    if (!set) return;
    set.delete(socket);
    if (set.size === 0) {
      this.rooms.delete(code);
      clearInterval(this.timers.get(code));
      this.timers.delete(code);
    }
  }

  hasUser(code, uid) {
    for (const s of this.rooms.get(code) ?? []) if (s.user?.utenteId === uid) return true;
    return false;
  }

  send(socket, msg) {
    if (socket.readyState === OPEN) socket.send(JSON.stringify(msg));
  }

  /** raw broadcast of an already built message */
  broadcastRaw(code, msg) {
    const data = JSON.stringify(msg);
    for (const s of this.rooms.get(code) ?? []) if (s.readyState === OPEN) s.send(data);
  }

  /** loads the room and sends {type, ...roomPayload} to everybody in it */
  async broadcast(code, type = 'state') {
    if (this.size(code) === 0) return null;
    const room = await findRoom(this.db, code);
    if (!room) {
      this.closeRoom(code);
      return null;
    }
    const payload = await roomPayload(this.db, room);
    this.broadcastRaw(code, { type, ...payload });
    return payload;
  }

  presence(code) {
    return this.broadcast(code, 'presence').catch((e) => this.log.error?.(e));
  }

  /** room closed (host left / replaced): tell clients and drop sockets */
  closeRoom(code) {
    const set = this.rooms.get(code);
    if (!set) return;
    this.broadcastRaw(code, { type: 'closed', code });
    for (const s of [...set]) s.close(4410, 'room closed');
    this.rooms.delete(code);
    clearInterval(this.timers.get(code));
    this.timers.delete(code);
  }

  async heartbeat(code) {
    const set = this.rooms.get(code);
    if (!set) return;
    const room = await findRoom(this.db, code);
    if (!room) return this.closeRoom(code);
    const t = nowMs();
    for (const s of [...set]) {
      if (s.isAlive === false) {
        s.terminate();
        continue;
      }
      s.isAlive = false;
      try { s.ping(); } catch { /* socket gone */ }
    }
    const ids = [...new Set([...set].map((s) => s.user?.utenteId).filter(Boolean))];
    for (const uid of ids) await touchMember(this.db, room, uid, t);
    await this.presence(code);
  }

  /**
   * Wires a new authenticated socket: sends the initial state, handles client
   * messages and presence on disconnect.
   */
  async attach(code, room, user, socket) {
    socket.user = user;
    socket.isAlive = true;
    socket.on('pong', () => { socket.isAlive = true; });
    this.add(code, socket);
    await touchMember(this.db, room, user.utenteId);
    this.send(socket, { type: 'state', ...(await roomPayload(this.db, room)) });
    this.presence(code);

    socket.on('message', (raw) => {
      this.onMessage(code, user, socket, raw).catch((e) => {
        this.log.error?.(e);
        this.send(socket, { type: 'error', message: 'Errore interno.' });
      });
    });
    socket.on('close', () => {
      this.remove(code, socket);
      this.onDisconnect(code, room, user).catch((e) => this.log.error?.(e));
    });
  }

  async onMessage(code, user, socket, raw) {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { msg = null; }
    if (!msg || typeof msg !== 'object') return this.send(socket, { type: 'error', message: 'Messaggio non valido.' });
    socket.isAlive = true;
    if (msg.type === 'ping') return this.send(socket, { type: 'pong', serverNow: nowMs() });
    if (msg.type !== 'state') return this.send(socket, { type: 'error', message: 'Tipo messaggio sconosciuto.' });

    const room = await findRoom(this.db, code);
    if (!room) return this.closeRoom(code);
    await applyRoomState(this.db, room, user.utenteId, msg);
    await touchMember(this.db, room, user.utenteId);
    await this.broadcast(code, 'state');
  }

  async onDisconnect(code, room, user) {
    if (!this.hasUser(code, user.utenteId)) {
      // mark offline immediately instead of waiting for ROOM_ONLINE_MS to elapse
      await touchMember(this.db, room, user.utenteId, nowMs() - ROOM_ONLINE_MS - 1);
    }
    await this.presence(code);
  }

  closeAll() {
    for (const code of [...this.rooms.keys()]) {
      for (const s of this.rooms.get(code) ?? []) s.close(1001, 'server shutdown');
      clearInterval(this.timers.get(code));
    }
    this.rooms.clear();
    this.timers.clear();
  }
}
