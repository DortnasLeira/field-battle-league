import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import type { Plugin } from "vite";
import { splitAmount, type LocalReimbursement } from "../src/lib/localReimbursements";

const route = "/__local_booking";
const holdMs = 15 * 60_000;

const refereeFee = 9000;

type Booking = {
  id: string;
  field: string;
  starts: number;
  duration: number;
  expires: number;
  referee: number;
  status: string;
  player_id: string | null;
  referee_id: string | null;
  field_name: string | null;
  venue_name: string | null;
  referee_name: string | null;
};
type Share = { id: string; amount: number; paid: number };
class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function readBody(request: IncomingMessage, allowEmpty = false) {
  let value = "";
  for await (const chunk of request) {
    value += chunk;
    if (value.length > 4096) throw new RequestError(413, "Dados acima do limite.");
  }
  try {
    return allowEmpty && !value ? {} : JSON.parse(value);
  } catch {
    throw new RequestError(400, "Dados inválidos.");
  }
}

export function localBookingPlugin(): Plugin {
  return {
    name: "peladapro-local-booking",
    apply: "serve",
    async configureServer(server) {
      const { DatabaseSync } = await import("node:sqlite");
      const folder = new URL("../node_modules/.cache/", import.meta.url);
      mkdirSync(folder, { recursive: true });
      const db = new DatabaseSync(new URL("peladapro-local-booking.sqlite", folder));
      db.exec(`
        PRAGMA busy_timeout=5000;
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS booking (
          id TEXT PRIMARY KEY, field TEXT NOT NULL, starts INTEGER NOT NULL, expires INTEGER NOT NULL,
          referee INTEGER NOT NULL, status TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS booking_time ON booking(starts);
        CREATE TABLE IF NOT EXISTS share (
          id TEXT PRIMARY KEY, booking TEXT NOT NULL REFERENCES booking(id), position INTEGER NOT NULL,
          amount INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS reimbursement (
          id TEXT PRIMARY KEY, booking TEXT NOT NULL REFERENCES booking(id), position INTEGER NOT NULL,
          amount INTEGER NOT NULL, received INTEGER NOT NULL DEFAULT 0, UNIQUE (booking, position)
        );
        CREATE TABLE IF NOT EXISTS referee_order (
          booking TEXT PRIMARY KEY REFERENCES booking(id), starts INTEGER NOT NULL, fee INTEGER NOT NULL
        );
      `);
      if (
        !db
          .prepare("PRAGMA table_info(booking)")
          .all()
          .some((column) => column.name === "duration")
      ) {
        db.exec("ALTER TABLE booking ADD COLUMN duration INTEGER NOT NULL DEFAULT 60");
      }
      const columns = db.prepare("PRAGMA table_info(booking)").all();
      for (const column of [
        "player_id",
        "referee_id",
        "field_name",
        "venue_name",
        "referee_name",
      ]) {
        if (!columns.some((item) => item.name === column))
          db.exec("ALTER TABLE booking ADD COLUMN " + column + " TEXT");
      }
      server.httpServer?.once("close", () => db.close());

      function transact<T>(operation: () => T) {
        db.exec("BEGIN IMMEDIATE");
        try {
          db.prepare(
            "UPDATE booking SET status = 'expired' WHERE status = 'pending' AND expires <= ?",
          ).run(Date.now());
          const result = operation();
          db.exec("COMMIT");
          return result;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      }

      function booking(id: string) {
        const row = db.prepare("SELECT * FROM booking WHERE id = ?").get(id) as Booking | undefined;
        if (!row) throw new RequestError(404, "Reserva de teste não encontrada.");
        return row;
      }

      function detail(row: Booking) {
        const totals = db
          .prepare(
            "SELECT sum(amount) AS total, count(*) AS count, sum(paid) AS paid FROM share WHERE booking=?",
          )
          .get(row.id);
        return {
          id: row.id,
          field: row.field,
          fieldName: row.field_name,
          venueName: row.venue_name,
          starts: row.starts,
          duration: row.duration,
          expires: row.expires,
          status: row.status,
          refereeName: row.referee_name,
          total: totals?.total,
          count: totals?.count,
          paid: totals?.paid,
        };
      }

      function reimbursements(id: string): LocalReimbursement[] {
        const rows = db.prepare(
          "SELECT id, position, amount, received FROM reimbursement WHERE booking=? ORDER BY position",
        ).all(id) as unknown as (Omit<LocalReimbursement, "received"> & { received: number })[];
        return rows.map((row) => ({ ...row, received: Boolean(row.received) }));
      }

      function summary(row: Booking, viewer?: unknown) {
        const shares = db
          .prepare("SELECT id, amount, paid FROM share WHERE booking = ? ORDER BY position")
          .all(row.id) as Share[];
        return {
          ...detail(row),
          reimbursements: row.player_id && row.player_id === viewer ? reimbursements(row.id) : [],
          referee: Boolean(row.referee),
          refereeConfirmed: Boolean(
            row.status === "confirmed" &&
            db.prepare("SELECT 1 FROM referee_order WHERE booking=?").get(row.id),
          ),
          shares: shares.map((share) => ({ ...share, paid: Boolean(share.paid) })),
        };
      }

      function reserve(data: Record<string, unknown>) {
        const {
          field,
          startsAt,
          count,
          reimbursementCount,
          priceCents,
          referee,
          durationMinutes,
          playerId,
          refereeId,
          fieldName,
          venueName,
          refereeName,
        } = data;
        const starts = typeof startsAt === "string" ? Date.parse(startsAt) : NaN;
        if (
          typeof field !== "string" ||
          !/^[\w-]{1,80}$/.test(field) ||
          !Number.isFinite(starts) ||
          starts <= Date.now() ||
          (durationMinutes !== 60 && durationMinutes !== 120) ||
          typeof referee !== "boolean" ||
          (playerId != null &&
            (typeof playerId !== "string" || !/^[a-f0-9-]{36}$/i.test(playerId))) ||
          (refereeId != null &&
            (!referee || typeof refereeId !== "string" || !/^[a-f0-9-]{36}$/i.test(refereeId))) ||
          typeof count !== "number" ||
          !Number.isInteger(count) ||
          (count !== 1 && (count < 6 || count > 22)) ||
          (reimbursementCount !== undefined &&
            (count !== 1 || !playerId || typeof reimbursementCount !== "number" ||
              !Number.isInteger(reimbursementCount) || reimbursementCount < 2 || reimbursementCount > 22)) ||
          typeof priceCents !== "number" ||
          !Number.isSafeInteger(priceCents) ||
          priceCents < count ||
          (typeof reimbursementCount === "number" && priceCents + (referee ? refereeFee : 0) < reimbursementCount) ||
          priceCents > 10000000
        ) {
          throw new RequestError(400, "Dados do horário ou do rateio inválidos.");
        }
        const conflict = db
          .prepare(
            `SELECT field FROM booking WHERE status IN ('pending','confirmed')
          AND starts + duration * 60000 > ? AND starts < ? AND (field = ? OR (? = 1 AND referee = 1 AND referee_id IS ?))
          ORDER BY (field = ?) DESC LIMIT 1`,
          )
          .get(
            starts,
            starts + durationMinutes * 60_000,
            field,
            Number(referee),
            typeof refereeId === "string" ? refereeId : null,
            field,
          );
        if (conflict)
          throw new RequestError(
            409,
            conflict.field === field
              ? "Horário ocupado na agenda de teste."
              : "Árbitro de teste indisponível nesse horário.",
          );
        const id = randomUUID();
        const total = priceCents + (referee ? refereeFee : 0);
        db.prepare(
          "INSERT INTO booking (id, field, starts, expires, referee, status, duration) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
        ).run(
          id,
          field,
          starts,
          Math.min(starts, Date.now() + holdMs),
          Number(referee),
          durationMinutes,
        );
        const label = (value: unknown) =>
          typeof value === "string" ? value.trim().slice(0, 160) : null;
        db.prepare(
          "UPDATE booking SET player_id=?, referee_id=?, field_name=?, venue_name=?, referee_name=? WHERE id=?",
        ).run(
          label(playerId),
          label(refereeId),
          label(fieldName),
          label(venueName),
          referee ? label(refereeName) : null,
          id,
        );
        const insert = db.prepare(
          "INSERT INTO share (id,booking,position,amount) VALUES (?, ?, ?, ?)",
        );
        for (let i = 0; i < count; i++)
          insert.run(randomUUID(), id, i, splitAmount(total, count, i));
        if (typeof reimbursementCount === "number") {
          const add = db.prepare("INSERT INTO reimbursement (id,booking,position,amount) VALUES (?, ?, ?, ?)");
          for (let position = 1; position < reimbursementCount; position++)
            add.run(randomUUID(), id, position, splitAmount(total, reimbursementCount, position));
        }
        return summary(booking(id), playerId);
      }

      function pay(id: string, shareId: string, viewer?: unknown) {
        const row = booking(id);
        const share = db
          .prepare("SELECT paid FROM share WHERE id=? AND booking=?")
          .get(shareId, id);
        if (!share) throw new RequestError(404, "Cota de teste não encontrada.");
        if (row.status === "expired" || row.status === "cancelled")
          throw new RequestError(409, "Esta reserva de teste está encerrada.");
        if (share.paid) return summary(row, viewer);
        db.prepare("UPDATE share SET paid=1 WHERE id=?").run(shareId);
        if (!db.prepare("SELECT 1 FROM share WHERE booking=? AND paid=0").get(id)) {
          if (row.referee)
            db.prepare("INSERT INTO referee_order VALUES (?, ?, ?)").run(
              id,
              row.starts,
              refereeFee,
            );
          db.prepare("UPDATE booking SET status='confirmed' WHERE id=?").run(id);
        }
        return summary(booking(id), viewer);
      }

      function recordReimbursement(id: string, item: string, player: unknown, received: unknown) {
        const row = booking(id);
        if (!row.player_id || row.player_id !== player)
          throw new RequestError(403, "Apenas o responsável pode registrar o reembolso.");
        if (row.status !== "confirmed")
          throw new RequestError(409, "Os reembolsos podem ser registrados enquanto a reserva estiver confirmada.");
        if (typeof received !== "boolean") throw new RequestError(400, "Status de reembolso inválido.");
        const result = db.prepare("UPDATE reimbursement SET received=? WHERE booking=? AND id=?")
          .run(Number(received), id, item);
        if (!result.changes) throw new RequestError(404, "Reembolso não encontrado.");
        return { reimbursements: reimbursements(id) };
      }

      function cancel(id: string, player: unknown) {
        const row = booking(id);
        if (!row.player_id || row.player_id !== player)
          throw new RequestError(403, "Apenas o jogador responsável pode cancelar.");
        if (row.status === "expired") throw new RequestError(409, "Esta reserva de teste expirou.");
        if (row.status !== "cancelled")
          db.prepare("UPDATE booking SET status='cancelled' WHERE id=?").run(id);
        return summary(booking(id));
      }
      function list(account: string, column: "player_id" | "referee_id" | "field") {
        if (!/^[\w-]{1,80}$/.test(account)) throw new RequestError(400, "Identificador inválido.");
        return (
          db
            .prepare("SELECT * FROM booking WHERE " + column + "=? ORDER BY starts DESC")
            .all(account) as Booking[]
        ).map((row) => ({ ...detail(row), ...(column === "player_id" && { reimbursements: reimbursements(row.id) }) }));
      }
      server.middlewares.use(route, async (request, response) => {
        const socket = request.socket.remoteAddress;
        const host = request.headers.host ?? "";
        if (
          !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) ||
          !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(socket ?? "") ||
          (request.headers.origin && request.headers.origin !== "http://" + host)
        ) {
          response.writeHead(403).end();
          return;
        }
        response.setHeader("Content-Type", "application/json");
        response.setHeader("Cache-Control", "no-store");
        try {
          const url = new URL(request.url ?? "/", "http://localhost");
          const path = url.pathname;
          const match = /^\/([a-f0-9-]+)(?:\/([a-f0-9-]+))?$/.exec(path);
          let result;
          const cancelMatch = /^\/([a-f0-9-]+)\/cancel$/.exec(path);
          const reimbursementMatch = /^\/([a-f0-9-]+)\/reimbursements\/([a-f0-9-]+)$/.exec(path);
          if (request.method === "POST" && reimbursementMatch) {
            const body = await readBody(request);
            result = transact(() => recordReimbursement(reimbursementMatch[1], reimbursementMatch[2], body?.playerId, body?.received));
          } else if (request.method === "POST" && cancelMatch) {
            const body = await readBody(request);
            result = transact(() => cancel(cancelMatch[1], body?.playerId));
          } else if (request.method === "GET" && ["/player", "/referee", "/owner"].includes(path)) {
            const column =
              path === "/player" ? "player_id" : path === "/referee" ? "referee_id" : "field";
            result = transact(() => list(url.searchParams.get("id") ?? "", column));
          } else if (request.method === "GET" && path === "/agenda") {
            const field = new URL(request.url ?? "/", "http://localhost").searchParams.get("field");
            if (!field || !/^[\w-]{1,80}$/.test(field))
              throw new RequestError(400, "Campo inválido.");
            result = transact(() =>
              db
                .prepare(
                  "SELECT id, starts, duration, status FROM booking WHERE field=? AND status IN ('pending','confirmed') ORDER BY starts DESC",
                )
                .all(field),
            );
          } else if (request.method === "POST" && path === "/") {
            const body = await readBody(request);
            if (!body || typeof body !== "object" || Array.isArray(body))
              throw new RequestError(400, "Dados inválidos.");
            result = transact(() => reserve(body));
            response.statusCode = 201;
          } else if (request.method === "GET" && match && !match[2]) {
            result = transact(() => summary(booking(match[1]), url.searchParams.get("playerId")));
          } else if (request.method === "POST" && match?.[2]) {
            const body = await readBody(request, true);
            result = transact(() => pay(match[1], match[2], body?.playerId));
          } else throw new RequestError(404, "Operação de teste não encontrada.");
          response.end(JSON.stringify(result));
        } catch (error) {
          response.statusCode = error instanceof RequestError ? error.status : 500;
          response.end(
            JSON.stringify({
              error:
                error instanceof RequestError
                  ? error.message
                  : "Falha no servidor local de reservas.",
            }),
          );
        }
      });
    },
  };
}
