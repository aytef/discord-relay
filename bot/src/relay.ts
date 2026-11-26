// WebSocket zur Companion-App. Protokoll: siehe PROTOCOL.md.
import type { Server, ServerWebSocket } from "bun";
import type { Pairing } from "./pairing.ts";
import type { VoiceSink } from "./sink.ts";

export const PROTOCOL = 1;
export const MAX_FRAME = 4000; // Bytes; ein Opus-Paket von 20 ms ist deutlich kleiner
const MAX_PACKETS_PER_SECOND = 150; // 50 sind normal; Reserve für Schübe nach Netzhängern
const AUTH_TIMEOUT_MS = 5000;
const MAX_UNAUTHENTICATED = 5;
export const CLOSE = { protocol: 4000, unauthorized: 4001, replaced: 4002, timeout: 4003 } as const;

export type RelayOptions = { pairing: Pairing; sink: VoiceSink; host?: string; port?: number; statusEveryMs?: number; authTimeoutMs?: number; pingEveryMs?: number;
  /** Eine App hat gerade ihren Kopplungscode eingelöst. */
  onPaired?: () => void;
};

type Client = {
  authed: boolean; gone: boolean; alive: boolean; windowStart: number; inWindow: number;
  queue: Promise<void>; // Befehle nacheinander
  timer?: ReturnType<typeof setTimeout>; ping?: ReturnType<typeof setInterval>;
};
type Socket = ServerWebSocket<Client>;

export function createRelay(o: RelayOptions): { server: Server<Client>; port: number; connected: () => boolean; disconnect: () => void; close: () => void } {
  let active: Socket | null = null;
  let streaming = false;
  let pending = 0; // Verbindungen ohne Anmeldung

  const send = (ws: Socket | null, msg: object) => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); };
  const status = () => ({ type: "status", streaming, ...o.sink.status() });
  const stopStream = () => { if (streaming) { streaming = false; o.sink.stop(); } };
  const deny = (ws: Socket, code: number, reason: string) => { send(ws, { type: "error", code: reason }); ws.close(code, reason); };

  function authenticate(ws: Socket, msg: any) {
    let fresh = false;
    if (msg?.version !== PROTOCOL) return deny(ws, CLOSE.protocol, "version");
    if (msg.type === "pair" && typeof msg.code === "string") {
      const token = o.pairing.redeem(msg.code);
      if (!token) return deny(ws, CLOSE.unauthorized, "bad_code");
      send(ws, { type: "paired", token });
      fresh = true;
    } else if (!(msg.type === "hello" && typeof msg.token === "string" && o.pairing.verify(msg.token))) {
      return deny(ws, CLOSE.unauthorized, "unauthorized");
    }
    clearTimeout(ws.data.timer);
    ws.data.authed = true;
    pending--;
    // das neueste Gerät gewinnt (z. B. nach einem Netzwechsel, wenn die alte Verbindung noch halb offen ist)
    const previous = active;
    active = ws;
    if (previous && previous !== ws) { stopStream(); deny(previous, CLOSE.replaced, "replaced"); }
    send(ws, { ...status(), type: "ready" });
    // nur beim Einlösen eines Codes, nicht bei jedem Wiederverbinden; ein Fehler dort darf die App nicht stören
    if (fresh) try { o.onPaired?.(); } catch (e) { console.error(e); }
  }

  async function command(ws: Socket, msg: any) {
    if (msg?.type === "start") {
      await o.sink.start();
      // während des Beitretens kann die Verbindung weg oder ersetzt sein
      if (active !== ws || ws.readyState !== 1) return void o.sink.stop();
      streaming = true;
    } else if (msg?.type === "stop") stopStream();
    else if (msg?.type === "leave") { stopStream(); o.sink.leave(); }
    else return send(ws, { type: "error", code: "unknown_command" });
    send(ws, status());
  }

  /** Verbindung ist weg (oder wird gerade geschlossen): genau einmal aufräumen. */
  function release(ws: Socket) {
    if (ws.data.gone) return;
    ws.data.gone = true;
    clearTimeout(ws.data.timer); clearInterval(ws.data.ping);
    if (!ws.data.authed) pending--;
    if (active === ws) { active = null; stopStream(); }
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
      const data: Client = { authed: false, gone: false, alive: true, windowStart: 0, inWindow: 0, queue: Promise.resolve() };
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
          if (active !== ws || !streaming || data.length === 0) return;
          const now = Date.now();
          if (now - ws.data.windowStart >= 1000) { ws.data.windowStart = now; ws.data.inWindow = 0; }
          if (++ws.data.inWindow <= MAX_PACKETS_PER_SECOND) o.sink.push(Buffer.from(data)); // Kopie: der Puffer gehört Bun
          return;
        }
        let msg: any;
        try { msg = JSON.parse(data); } catch { return deny(ws, CLOSE.protocol, "bad_message"); }
        if (!ws.data.authed) return authenticate(ws, msg);
        if (active !== ws) return;
        // Befehle nacheinander: „stop“ darf ein noch laufendes „start“ nicht überholen
        ws.data.queue = ws.data.queue.then(() => command(ws, msg)).catch((e) => send(ws, { type: "error", code: "failed", message: String((e as Error).message) }));
      },
    },
  });

  const ticker = setInterval(() => { if (active) send(active, status()); }, o.statusEveryMs ?? 2000);
  /** Gerät abmelden, z. B. nach /unpair. */
  const disconnect = () => { const ws = active; if (!ws) return; active = null; stopStream(); deny(ws, CLOSE.unauthorized, "unauthorized"); };
  return { server, port: server.port!, connected: () => active !== null, disconnect, close: () => { clearInterval(ticker); stopStream(); active = null; server.stop(true); } };
}
