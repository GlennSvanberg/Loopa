import { generateRoomCode, isValidRoomCode, normalizeRoomCode } from "../../shared/rooms";
import { GameRoom } from "./room";

export { GameRoom };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS });
    }

    if (url.pathname === "/health") {
      return json({ ok: true });
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const code = generateRoomCode(() => {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        return buf[0] / 2 ** 32;
      });
      const stub = env.ROOMS.getByName(code);
      await stub.ensure(code);
      console.log(JSON.stringify({ message: "room created", code }));
      return json({ code });
    }

    const wsMatch = url.pathname.match(/^\/ws\/([A-Za-z]{4})$/);
    if (wsMatch) {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected WebSocket", { status: 426, headers: CORS });
      }
      const code = normalizeRoomCode(wsMatch[1]);
      if (!isValidRoomCode(code)) {
        return json({ error: "Ogiltig kod" }, 400);
      }
      const stub = env.ROOMS.getByName(code);
      return stub.fetch(request);
    }

    return json({ error: "Not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
