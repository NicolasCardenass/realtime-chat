import { loadConfig } from "./config.js";
import { buildApp } from "./server.js";

const config = loadConfig();
const app = await buildApp(config);

await app.http.listen({ host: config.HOST, port: config.PORT });

// Graceful shutdown: finish in-flight requests and tell sockets to reconnect elsewhere.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    app.http.log.info({ signal }, "shutting down");
    app
      .close()
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        app.http.log.error(error, "error during shutdown");
        process.exit(1);
      });
  });
}
