import Fastify from "fastify";
import { config, health } from "../../packages/contracts/index.ts";
const settings = config();
const api = Fastify();
api.get("/health", () => health.parse({ status: "ok", simulation: true }));
console.log(await api.listen({ port: settings.API_PORT, host: "127.0.0.1" }));
