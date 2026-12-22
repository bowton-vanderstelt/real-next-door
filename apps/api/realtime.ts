import type { FastifyInstance } from "fastify";
import type postgres from "postgres";
import { Server } from "socket.io";
import { type Actor, digest } from "./authority.ts";
import { authority, type Job } from "./job-data.ts";

export function realtime(
	api: FastifyInstance,
	sql: postgres.Sql,
	origin: string | undefined,
	prod: boolean,
	cookieName: string,
) {
	const io = new Server(api.server, {
		transports: ["websocket"],
		maxHttpBufferSize: 1024,
		allowRequest: (req, done) =>
			done(null, !!origin && req.headers.origin === origin),
	});
	async function subscriptions(hash: string) {
		return sql.begin(async (tx) => {
			const [a] = await tx<
				Actor[]
			>`select u.id,u.neighborhood,u.adult_verified,s.role from sessions s join users u on s.user_id=u.id join neighborhood_memberships m on m.user_id=u.id and m.neighborhood=u.neighborhood and m.status='active' where s.token_hash=${hash} and expires_at>now() and (not u.fixture or ${!prod})`;
			if (!a) return null;
			const jobs = await tx<
				Job[]
			>`select * from jobs j where neighborhood=${a.neighborhood} and worker is not null and not exists(select from reports r join moderation_actions m on m.report=r.id where r.job=j.id and m.hide)`;
			const rooms = new Set<string>();
			for (const j of jobs) {
				const access = await authority(tx, a, j);
				if (access.party && access.contact) rooms.add(j.id);
			}
			return { rooms, role: a.role };
		});
	}
	io.use(async (socket, next) => {
		try {
			const hash = digest(
				api.parseCookie(socket.handshake.headers.cookie ?? "")[cookieName] ??
					"",
			);
			const current = await subscriptions(hash);
			if (!current) return next(Error("Unauthorized"));
			socket.data = { hash, ...current };
			next();
		} catch {
			next(Error("Unavailable"));
		}
	});
	// Never send conversation contents or identifiers over the invalidation channel.
	async function refresh(notify: boolean, thread?: string) {
		await Promise.all(
			[...io.sockets.sockets.values()].map(async (socket) => {
				try {
					const current = await subscriptions(socket.data.hash);
					if (
						!current ||
						current.role !== socket.data.role ||
						[...socket.data.rooms].some((id) => !current.rooms.has(id))
					) {
						socket.emit("revoked");
						socket.disconnect(true);
						return;
					}
					socket.data.rooms = current.rooms;
					if (notify && (!thread || current.rooms.has(thread)))
						socket.emit("refresh");
				} catch {
					socket.disconnect(true);
				}
			}),
		);
	}
	api.addHook("onSend", async (req, res, payload) => {
		if (
			req.method === "POST" &&
			req.url !== "/api/board/preview" &&
			res.statusCode < 400
		) {
			const input = req.body as { action?: string; job?: string; id?: string };
			const thread =
				input?.action === "message"
					? input.id
					: ["reviewText", "receipt"].includes(input?.action ?? "")
						? input.job
						: undefined;
			await refresh(true, thread);
		}
		return payload;
	});
	const timer = setInterval(() => void refresh(false), 10000);
	timer.unref();
	api.addHook("preClose", async () => {
		clearInterval(timer);
		io.disconnectSockets(true);
		io.engine.close();
	});
}
