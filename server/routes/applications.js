const crypto = require("crypto");
const express = require("express");
const { requireAuth, requireCsrf, requireRole } = require("../middleware/auth");
const { APPLICATION_STATUSES, validateApplication } = require("../lib/validation");

function asyncRoute(handler) {
    return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
}

function validationResponse(response, errors) {
    return response.status(400).json({ error: "Validation failed.", fields: errors });
}

function createReferenceId() {
    return `APP-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
}

function createApplicationsRouter(pool, { submissionLimiter = (_request, _response, next) => next() } = {}) {
    const router = express.Router();
    const authenticated = requireAuth(pool);

    router.post("/", submissionLimiter, requireCsrf, asyncRoute(async (request, response, next) => {
        if (request.session && request.session.user) {
            return authenticated(request, response, (error) => {
                if (error) return next(error);
                return next();
            });
        }
        return next();
    }), asyncRoute(async (request, response) => {
        const isStaff = Boolean(request.user);
        const { value, errors } = validateApplication(request.body, { allowStatus: isStaff });
        if (Object.keys(errors).length) return validationResponse(response, errors);

        const applicationDate = new Date();
        let result;
        let referenceId;
        for (let attempt = 0; attempt < 3; attempt += 1) {
            referenceId = createReferenceId();
            try {
                [result] = await pool.execute(
                    `INSERT INTO students
                        (reference_id, student_name, programme, email, phone, application_date, status)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [
                        referenceId,
                        value.student_name,
                        value.programme,
                        value.email.toLowerCase(),
                        value.phone,
                        applicationDate,
                        value.status || "Pending"
                    ]
                );
                break;
            } catch (error) {
                if (error.code !== "ER_DUP_ENTRY" || attempt === 2) throw error;
            }
        }

        if (isStaff) {
            const [rows] = await pool.execute(
                "SELECT id, reference_id, student_name, programme, email, phone, application_date, status FROM students WHERE id = ? LIMIT 1",
                [result.insertId]
            );
            return response.status(201).json({ application: rows[0] });
        }
        return response.status(201).json({
            application: {
                referenceId,
                status: value.status || "Pending",
                applicationDate
            }
        });
    }));

    router.get("/", requireAuth(pool), asyncRoute(async (request, response) => {
        const filters = [];
        const values = [];
        const status = request.query.status;
        const search = request.query.search;

        if (typeof status === "string" && status) {
            if (!APPLICATION_STATUSES.includes(status)) {
                return response.status(400).json({ error: "Invalid status filter." });
            }
            filters.push("status = ?");
            values.push(status);
        }
        if (typeof search === "string" && search.trim()) {
            const term = `%${search.trim().slice(0, 100)}%`;
            filters.push("(student_name LIKE ? OR programme LIKE ? OR email LIKE ? OR reference_id LIKE ?)");
            values.push(term, term, term, term);
        }

        const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
        const [rows] = await pool.execute(
            `SELECT id, reference_id, student_name, programme, email, phone, application_date, status
             FROM students ${where} ORDER BY application_date DESC, id DESC LIMIT 500`,
            values
        );
        return response.json({ applications: rows });
    }));

    router.get("/:id", requireAuth(pool), asyncRoute(async (request, response) => {
        const id = Number(request.params.id);
        if (!Number.isSafeInteger(id) || id < 1) {
            return response.status(400).json({ error: "Invalid application ID." });
        }
        const [rows] = await pool.execute(
            "SELECT id, reference_id, student_name, programme, email, phone, application_date, status FROM students WHERE id = ? LIMIT 1",
            [id]
        );
        if (!rows[0]) return response.status(404).json({ error: "Application not found." });
        return response.json({ application: rows[0] });
    }));

    router.put("/:id", requireAuth(pool), requireCsrf, requireRole("admin", "staff"), asyncRoute(async (request, response) => {
        const id = Number(request.params.id);
        if (!Number.isSafeInteger(id) || id < 1) {
            return response.status(400).json({ error: "Invalid application ID." });
        }
        const { value, errors } = validateApplication(request.body, { partial: true, allowStatus: true });
        if (Object.keys(errors).length) return validationResponse(response, errors);

        const columns = ["student_name", "programme", "email", "phone", "status"];
        const updates = columns.filter((field) => Object.prototype.hasOwnProperty.call(value, field));
        if (updates.length === 0) return validationResponse(response, { body: "No editable fields supplied." });
        const setClause = updates.map((field) => `${field} = ?`).join(", ");
        const values = updates.map((field) => field === "email" ? value[field].toLowerCase() : value[field]);
        const [result] = await pool.execute(
            `UPDATE students SET ${setClause} WHERE id = ?`,
            [...values, id]
        );
        if (result.affectedRows === 0) return response.status(404).json({ error: "Application not found." });
        const [rows] = await pool.execute(
            "SELECT id, reference_id, student_name, programme, email, phone, application_date, status FROM students WHERE id = ? LIMIT 1",
            [id]
        );
        return response.json({ application: rows[0] });
    }));

    router.delete("/:id", requireAuth(pool), requireCsrf, requireRole("admin"), asyncRoute(async (request, response) => {
        const id = Number(request.params.id);
        if (!Number.isSafeInteger(id) || id < 1) {
            return response.status(400).json({ error: "Invalid application ID." });
        }
        const [result] = await pool.execute("DELETE FROM students WHERE id = ?", [id]);
        if (result.affectedRows === 0) return response.status(404).json({ error: "Application not found." });
        return response.status(204).end();
    }));

    return router;
}

module.exports = createApplicationsRouter;
