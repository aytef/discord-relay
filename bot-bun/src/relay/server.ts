// WebSocket zur Companion-App. Protokoll: siehe PROTOCOL.md.
import type { Server, ServerWebSocket } from "bun";
import type { Pairing } from "../store/pairing.ts";
import type { VoiceSink } from "../voice/sink.ts";

export const PROTOCOL = 1;
export const MAX_FRAME = 4000; // Bytes; ein Opus-Paket von 20 ms ist deutlich kleiner
const MAX_PACKETS_PER_SECOND = 150; // 50 sind normal; Reserve für Schübe nach Netzhängern
const AUTH_TIMEOUT_MS = 5000;
const MAX_UNAUTHENTICATED = 5;
export const CLOSE = { protocol: 4000, unauthorized: 4001, replaced: 4002, timeout: 4003 } as const;

export type RelayOptions = { pairing: Pairing; sink: VoiceSink; host?: string; port?: number; statusEveryMs?: number; authTimeoutMs?: number; pingEveryMs?: number;
  /** Darf dieser Benutzer den Bot (noch) benutzen? */
  allowed?: (userId: string) => boolean;
  /** Eine App hat gerade ihren Kopplungscode eingelöst. */
  onPaired?: (userId: string) => void;
};

type Client = {
  /** gesetzt, sobald angemeldet */
  userId: string | null; streaming: boolean;
  authed: boolean; gone: boolean; alive: boolean; windowStart: number; inWindow: number;
  queue: Promise<void>; // Befehle nacheinander
  timer?: ReturnType<typeof setTimeout>; ping?: ReturnType<typeof setInterval>;
};
type Socket = ServerWebSocket<Client>;

export function createRelay(o: RelayOptions) {
  /** je Benutzer höchstens eine angemeldete Verbindung */
  const active = new Map<string, Socket>();
  const allowed = o.allowed ?? (() => true);
  const current = (ws: Socket) => ws.data.userId !== null && active.get(ws.data.userId) === ws;
  let pending = 0; // Verbindungen ohne Anmeldung

  const send = (ws: Socket | null, msg: object) => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); };
  const status = (ws: Socket) => ({ type: "status", streaming: ws.data.streaming, ...o.sink.status(ws.data.userId!) });
  const stopStream = (ws: Socket) => { if (ws.data.streaming) { ws.data.streaming = false; o.sink.stop(ws.data.userId!); } };
  const deny = (ws: Socket, code: number, reason: string) => { send(ws, { type: "error", code: reason }); ws.close(code, reason); };

  function authenticate(ws: Socket, msg: any) {
    let fresh = false;
    if (msg?.version !== PROTOCOL) return deny(ws, CLOSE.protocol, "version");
    let userId: string | null = null;
    if (msg.type === "pair" && typeof msg.code === "string") {
      const redeemed = o.pairing.redeem(msg.code);
      if (!redeemed || !allowed(redeemed.userId)) return deny(ws, CLOSE.unauthorized, "bad_code");
      userId = redeemed.userId;
      send(ws, { type: "paired", token: redeemed.token });
      fresh = true;
    } else {
      if (msg.type === "hello" && typeof msg.token === "string") userId = o.pairing.verify(msg.token);
      if (userId === null || !allowed(userId)) return deny(ws, CLOSE.unauthorized, "unauthorized");
    }
    clearTimeout(ws.data.timer);
    ws.data.authed = true;
    ws.data.userId = userId;
    pending--;
    // das neueste Gerät des Benutzers gewinnt (z. B. nach einem Netzwechsel, wenn die alte Verbindung noch halb offen ist)
    const previous = active.get(userId);
    active.set(userId, ws);
    if (previous && previous !== ws) { stopStream(previous); deny(previous, CLOSE.replaced, "replaced"); }
    send(ws, { ...status(ws), type: "ready" });
    // nur beim Einlösen eines Codes, nicht bei jedem Wiederverbinden; ein Fehler dort darf die App nicht stören
    if (fresh) try { o.onPaired?.(userId); } catch (e) { console.error(e); }
  }

  async function command(ws: Socket, msg: any) {
    const userId = ws.data.userId!;
    if (msg?.type === "start") {
      await o.sink.start(userId);
      // während des Beitretens kann die Verbindung weg oder ersetzt sein; eine neuere desselben Benutzers sendet dann selbst
      if (!current(ws) || ws.readyState !== 1) return void (active.get(userId)?.data.streaming || o.sink.stop(userId));
      ws.data.streaming = true;
    } else if (msg?.type === "stop") stopStream(ws);
    else if (msg?.type === "leave") { stopStream(ws); await o.sink.leave(userId); }
    else return send(ws, { type: "error", code: "unknown_command" });
    send(ws, status(ws));
  }

  /** Verbindung ist weg (oder wird gerade geschlossen): genau einmal aufräumen. */
  function release(ws: Socket) {
    if (ws.data.gone) return;
    ws.data.gone = true;
    clearTimeout(ws.data.timer); clearInterval(ws.data.ping);
    if (!ws.data.authed) pending--;
    if (current(ws)) { stopStream(ws); active.delete(ws.data.userId!); }
  }

  const server = Bun.serve<Client>({
    hostname: o.host ?? "127.0.0.1",
    port: o.port ?? 0,
    maxRequestBodySize: 1024,
    fetch(req, srv) {
      const path = new URL(req.url).pathname;
      if (req.method === "GET" && path === "/health") return new Response("ok\n");
      // Browser schicken immer einen Origin; die App ist kein Browser-Kontext und sendet keinen
      if (path !== "/relay" || req.headers.has("origin") || req.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response(null, { status: 404 });
      if (pending >= MAX_UNAUTHENTICATED) return new Response(null, { status: 503 });
      const data: Client = { userId: null, streaming: false, authed: false, gone: false, alive: true, windowStart: 0, inWindow: 0, queue: Promise.resolve() };
      pending++;
      if (srv.upgrade(req, { data })) return undefined;
      pending--;
      return new Response(null, { status: 400 });
    },
    websocket: {
      maxPayloadLength: MAX_FRAME,
      perMessageDeflate: false,
      open(ws) {
        ws.data.timer = setTimeout(() => deny(ws, CLOSE.timeout, "auth_timeout"), o.authTimeoutMs ?? AUTH_TIMEOUT_MS);
        // hinter einem Proxy bleiben tote Verbindungen sonst lange offen; zugleich hält der Ping die Leitung wach
        ws.data.ping = setInterval(() => {
          if (!ws.data.alive) { release(ws); return ws.terminate(); }
          ws.data.alive = false;
          ws.ping();
        }, o.pingEveryMs ?? 15_000);
      },
      pong(ws) { ws.data.alive = true; },
      close(ws) { release(ws); },
      message(ws, data) {
        if (typeof data !== "string") {
          if (!current(ws) || !ws.data.streaming || data.length === 0) return;
          const now = Date.now();
          if (now - ws.data.windowStart >= 1000) { ws.data.windowStart = now; ws.data.inWindow = 0; }
          if (++ws.data.inWindow <= MAX_PACKETS_PER_SECOND) o.sink.push(ws.data.userId!, Buffer.from(data)); // Kopie: der Puffer gehört Bun
          return;
        }
        let msg: any;
        try { msg = JSON.parse(data); } catch { return deny(ws, CLOSE.protocol, "bad_message"); }
        if (!ws.data.authed) return authenticate(ws, msg);
        if (!current(ws)) return;
        // Befehle nacheinander: „stop“ darf ein noch laufendes „start“ nicht überholen
        ws.data.queue = ws.data.queue.then(() => command(ws, msg)).catch((e) => send(ws, { type: "error", code: "failed", message: String((e as Error).message) }));
      },
    },
  });

  const ticker = setInterval(() => { for (const ws of active.values()) send(ws, status(ws)); }, o.statusEveryMs ?? 2000);
  /** Gerät eines Benutzers abmelden, z. B. nach /unpair. */
  const disconnect = (userId: string) => {
    const ws = active.get(userId);
    if (!ws) return;
    stopStream(ws);
    active.delete(userId);
    deny(ws, CLOSE.unauthorized, "unauthorized");
  };
  /** Jemand anderes hat den Bot übernommen: die App soll aufhören zu senden und sagen, warum. */
  const taken = (userId: string) => {
    const ws = active.get(userId);
    // nicht am Senden (z. B. nur Testton oder noch beim Beitreten): ein laufendes „start“ meldet seinen Fehler selbst
    if (!ws?.data.streaming) return;
    ws.data.streaming = false;
    // erst der Stand, dann die Meldung: die App beendet die Aufnahme nur, wenn sie schon weiß, dass nicht mehr gespielt wird
    send(ws, status(ws));
    send(ws, { type: "error", code: "taken", message: "Jemand anderes hat den Bot übernommen." });
  };
  const close = () => { clearInterval(ticker); for (const ws of active.values()) stopStream(ws); active.clear(); server.stop(true); };
  return { server, port: server.port!, connected: (userId: string) => active.has(userId), disconnect, taken, close };
}
