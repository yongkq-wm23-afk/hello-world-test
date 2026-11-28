require("dotenv").config();

const { createApp } = require("./app");
const { pool, verifyDatabase } = require("./config/database");

function validateEnvironment() {
    const required = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME", "SESSION_SECRET"];
    const missing = required.filter((name) => !process.env[name]);
    if (missing.length) {
        throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
    }
    if (process.env.SESSION_SECRET.length < 32) {
        throw new Error("SESSION_SECRET must contain at least 32 characters.");
    }
}

async function startServer() {
    validateEnvironment();
    await verifyDatabase();

    const app = createApp({ pool });
    await app.locals.sessionStore.onReady();
    const host = process.env.HOST || "127.0.0.1";
    const port = Number(process.env.PORT || 3000);
    const server = app.listen(port, host, () => {
        console.log(`Server listening on http://${host}:${port}`);
    });

    const shutdown = () => {
        server.close(async () => {
            try {
                await app.locals.sessionStore.close();
                await pool.end();
                process.exit(0);
            } catch (error) {
                console.error("Shutdown failed:", error.code || error.name || "Error");
                process.exit(1);
            }
        });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    return server;
}

if (require.main === module) {
    startServer().catch(async (error) => {
        console.error("Server startup failed:", error.code || error.message || error.name || "Startup error");
        await pool.end().catch(() => {});
        process.exitCode = 1;
    });
}

module.exports = { startServer, validateEnvironment };
