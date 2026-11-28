const bcrypt = require("bcrypt");
const express = require("express");
const { createCsrfToken, requireAuth, requireCsrf } = require("../middleware/auth");

function asyncRoute(handler) {
    return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
}

function createAuthRouter(pool) {
    const router = express.Router();

    router.get("/csrf", (request, response, next) => {
        if (!request.session.csrfToken) request.session.csrfToken = createCsrfToken();
        request.session.save((error) => {
            if (error) return next(error);
            return response.json({ csrfToken: request.session.csrfToken });
        });
    });

    router.post("/login", requireCsrf, asyncRoute(async (request, response) => {
        const { username, password } = request.body || {};
        if (
            typeof username !== "string" ||
            typeof password !== "string" ||
            username.length > 50 ||
            Buffer.byteLength(password, "utf8") > 72
        ) {
            return response.status(400).json({ error: "Enter a valid username and password." });
        }

        const [rows] = await pool.execute(
            "SELECT user_id AS id, username, full_name AS name, password_hash, role, is_active FROM users WHERE username = ? LIMIT 1",
            [username.trim()]
        );
        const account = rows[0];
        const passwordMatches = account && account.password_hash
            ? await bcrypt.compare(password, account.password_hash)
            : false;

        if (!account || Number(account.is_active) !== 1 || !passwordMatches || !["admin", "staff"].includes(account.role)) {
            return response.status(401).json({ error: "Invalid username or password." });
        }

        await new Promise((resolve, reject) => {
            request.session.regenerate((error) => error ? reject(error) : resolve());
        });
        request.session.user = {
            id: account.id,
            name: account.name,
            username: account.username,
            role: account.role
        };
        request.session.csrfToken = createCsrfToken();

        await new Promise((resolve, reject) => {
            request.session.save((error) => error ? reject(error) : resolve());
        });

        return response.json({
            user: request.session.user,
            csrfToken: request.session.csrfToken
        });
    }));

    router.get("/me", requireAuth(pool), (request, response) => {
        response.json({ user: request.user });
    });

    router.post("/logout", requireCsrf, (request, response, next) => {
        if (!request.session) return response.status(204).end();
        request.session.destroy((error) => {
            if (error) return next(error);
            response.clearCookie("sid");
            return response.status(204).end();
        });
    });

    return router;
}

module.exports = createAuthRouter;
