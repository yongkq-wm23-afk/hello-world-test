const bcrypt = require("bcrypt");
const express = require("express");
const { requireAuth, requireCsrf, requireRole } = require("../middleware/auth");
const { validateStaff } = require("../lib/validation");

function asyncRoute(handler) {
    return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
}

function validationResponse(response, errors) {
    return response.status(400).json({ error: "Validation failed.", fields: errors });
}

function createStaffRouter(pool) {
    const router = express.Router();
    const adminOnly = [requireAuth(pool), requireCsrf, requireRole("admin")];

    router.get("/", requireAuth(pool), requireRole("admin"), asyncRoute(async (_request, response) => {
        const [staff] = await pool.execute(
            "SELECT id, name, email, is_active, created_at FROM users WHERE role = 'staff' ORDER BY name"
        );
        return response.json({ staff });
    }));

    router.post("/", ...adminOnly, asyncRoute(async (request, response) => {
        const { value, errors } = validateStaff(request.body);
        if (Object.keys(errors).length) return validationResponse(response, errors);

        const passwordHash = await bcrypt.hash(value.password, 12);
        try {
            const [result] = await pool.execute(
                "INSERT INTO users (name, email, password_hash, role, is_active) VALUES (?, ?, ?, 'staff', 1)",
                [value.name, value.email.toLowerCase(), passwordHash]
            );
            const [rows] = await pool.execute(
                "SELECT id, name, email, is_active, created_at FROM users WHERE id = ? LIMIT 1",
                [result.insertId]
            );
            return response.status(201).json({ staff: rows[0] });
        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") {
                return response.status(409).json({ error: "An account with that email already exists." });
            }
            throw error;
        }
    }));

    router.put("/:id", ...adminOnly, asyncRoute(async (request, response) => {
        const id = Number(request.params.id);
        if (!Number.isSafeInteger(id) || id < 1) {
            return response.status(400).json({ error: "Invalid staff ID." });
        }
        const { value, errors } = validateStaff(request.body, { partial: true });
        if (Object.keys(errors).length) return validationResponse(response, errors);

        const fields = ["name", "email"];
        const updates = fields.filter((field) => Object.prototype.hasOwnProperty.call(value, field));
        if (!updates.length) return validationResponse(response, { body: "No editable fields supplied." });
        const setClause = updates.map((field) => `${field} = ?`).join(", ");
        const values = updates.map((field) => field === "email" ? value[field].toLowerCase() : value[field]);
        try {
            const [result] = await pool.execute(
                `UPDATE users SET ${setClause} WHERE id = ? AND role = 'staff'`,
                [...values, id]
            );
            if (result.affectedRows === 0) return response.status(404).json({ error: "Staff account not found." });
            const [rows] = await pool.execute(
                "SELECT id, name, email, is_active, created_at FROM users WHERE id = ? LIMIT 1",
                [id]
            );
            return response.json({ staff: rows[0] });
        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") {
                return response.status(409).json({ error: "An account with that email already exists." });
            }
            throw error;
        }
    }));

    router.patch("/:id/status", ...adminOnly, asyncRoute(async (request, response) => {
        const id = Number(request.params.id);
        if (!Number.isSafeInteger(id) || id < 1) {
            return response.status(400).json({ error: "Invalid staff ID." });
        }
        if (!request.body || typeof request.body.isActive !== "boolean") {
            return validationResponse(response, { isActive: "A boolean is required." });
        }
        const [result] = await pool.execute(
            "UPDATE users SET is_active = ? WHERE id = ? AND role = 'staff'",
            [request.body.isActive ? 1 : 0, id]
        );
        if (result.affectedRows === 0) return response.status(404).json({ error: "Staff account not found." });
        return response.json({ id, isActive: request.body.isActive });
    }));

    router.put("/:id/password", ...adminOnly, asyncRoute(async (request, response) => {
        const id = Number(request.params.id);
        const password = request.body && request.body.password;
        if (!Number.isSafeInteger(id) || id < 1) {
            return response.status(400).json({ error: "Invalid staff ID." });
        }
        if (typeof password !== "string" || password.length < 12 || Buffer.byteLength(password, "utf8") > 72) {
            return validationResponse(response, { password: "Password must be at least 12 characters and no more than 72 bytes." });
        }
        const passwordHash = await bcrypt.hash(password, 12);
        const [result] = await pool.execute(
            "UPDATE users SET password_hash = ? WHERE id = ? AND role = 'staff'",
            [passwordHash, id]
        );
        if (result.affectedRows === 0) return response.status(404).json({ error: "Staff account not found." });
        return response.status(204).end();
    }));

    return router;
}

module.exports = createStaffRouter;
