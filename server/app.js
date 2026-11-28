const path = require("path");
const express = require("express");
const session = require("express-session");
const MySQLStoreFactory = require("express-mysql-session");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const createAuthRouter = require("./routes/auth");
const createApplicationsRouter = require("./routes/applications");
const createStaffRouter = require("./routes/staff");

function createApp({ pool, sessionStore, sessionSecret = process.env.SESSION_SECRET } = {}) {
    if (!pool) throw new Error("A MySQL pool is required.");
    if (!sessionSecret || sessionSecret.length < 32) {
        throw new Error("SESSION_SECRET must contain at least 32 characters.");
    }

    const app = express();
    const secureCookie = process.env.COOKIE_SECURE === "true" || process.env.NODE_ENV === "production";

    if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);
    app.disable("x-powered-by");
    app.use(helmet());
    app.use(express.json({ limit: "32kb" }));
    app.use(express.urlencoded({ extended: false, limit: "16kb" }));

    const apiLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 300,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: "Too many requests. Please try again later." }
    });
    const loginLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: "Too many login attempts. Please try again later." }
    });
    const applicationLimiter = rateLimit({
        windowMs: 60 * 60 * 1000,
        limit: 10,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: "Too many applications submitted. Please try again later." }
    });

    const SessionStore = MySQLStoreFactory(session);
    const store = sessionStore || new SessionStore({
        createDatabaseTable: true,
        clearExpired: true,
        expiration: 8 * 60 * 60 * 1000,
        checkExpirationInterval: 15 * 60 * 1000,
        endConnectionOnClose: false
    }, pool);
    app.locals.sessionStore = store;

    app.use(session({
        name: "sid",
        secret: sessionSecret,
        store,
        resave: false,
        saveUninitialized: false,
        rolling: true,
        cookie: {
            httpOnly: true,
            secure: secureCookie,
            sameSite: "strict",
            maxAge: 8 * 60 * 60 * 1000
        }
    }));
    app.use("/api", apiLimiter);
    app.get("/api/health", (_request, response) => response.json({ status: "ok" }));
    app.use("/api/auth/login", loginLimiter);
    app.use("/api/applications", createApplicationsRouter(pool, { submissionLimiter: applicationLimiter }));
    app.use("/api/auth", createAuthRouter(pool));
    app.use("/api/staff", createStaffRouter(pool));
    app.use(express.static(path.join(__dirname, "..", "public")));

    app.use((error, _request, response, _next) => {
        if (error && error.type === "entity.parse.failed") {
            return response.status(400).json({ error: "Invalid JSON request body." });
        }
        console.error("Request failed:", error && (error.code || error.name || "Error"));
        return response.status(500).json({ error: "An unexpected server error occurred." });
    });

    return app;
}

module.exports = { createApp };
