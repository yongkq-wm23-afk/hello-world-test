const crypto = require("crypto");

function requireAuth(pool) {
    return async (request, response, next) => {
        if (!request.session || !request.session.user) {
            return response.status(401).json({ error: "Authentication required." });
        }

        try {
            const [rows] = await pool.execute(
                "SELECT user_id AS id, username, full_name AS name, role, is_active FROM users WHERE user_id = ? LIMIT 1",
                [request.session.user.id]
            );
            const user = rows[0];
            if (!user || Number(user.is_active) !== 1) {
                return request.session.destroy(() => {
                    response.clearCookie("sid");
                    response.status(401).json({ error: "Authentication required." });
                });
            }
            if (!["admin", "staff"].includes(user.role)) {
                return response.status(403).json({ error: "Access denied." });
            }
            request.user = {
                id: user.id,
                name: user.name,
                username: user.username,
                role: user.role
            };
            return next();
        } catch (error) {
            return next(error);
        }
    };
}

function requireRole(...roles) {
    return (request, response, next) => {
        if (!request.user) {
            return response.status(401).json({ error: "Authentication required." });
        }
        if (!roles.includes(request.user.role)) {
            return response.status(403).json({ error: "Access denied." });
        }
        return next();
    };
}

function createCsrfToken() {
    return crypto.randomBytes(32).toString("hex");
}

function requireCsrf(request, response, next) {
    const expected = request.session && request.session.csrfToken;
    const actual = request.get("x-csrf-token");
    if (
        typeof expected !== "string" ||
        typeof actual !== "string" ||
        expected.length !== actual.length ||
        !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(actual))
    ) {
        return response.status(403).json({ error: "Invalid or missing CSRF token." });
    }
    return next();
}

module.exports = { requireAuth, requireRole, createCsrfToken, requireCsrf };
