import postgres from "postgres";
import { config } from "../../packages/contracts/index.ts";
import { buildApi } from "./server.ts";
const settings = config();
const api = await buildApi(postgres(settings.DATABASE_URL), settings);
console.log(await api.listen({ port: settings.API_PORT, host: "127.0.0.1" }));
