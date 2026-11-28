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
    return `APP${crypto.randomBytes(9).toString("hex").slice(0, 17).toUpperCase()}`;
}

function isValidStudentId(id) {
    return typeof id === "string" && id.length > 0 && id.length <= 20;
}

function createApplicationsRouter(pool, { submissionLimiter = (_request, _response, next) => next() } = {}) {
    const router = express.Router();
    const authenticated = requireAuth(pool);
    const applicationFields = `student_id AS id, student_id AS reference_id, student_name, programme,
        email, phone, application_date, application_status AS status`;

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

        const applicationDate = new Date().toISOString().slice(0, 10);
        let studentId;
        for (let attempt = 0; attempt < 3; attempt += 1) {
            studentId = createReferenceId();
            try {
                await pool.execute(
                    `INSERT INTO students
                        (student_id, student_name, programme, email, phone, application_date,
                         application_status, created_by, updated_by)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        studentId,
                        value.student_name,
                        value.programme,
                        value.email.toLowerCase(),
                        value.phone || null,
                        applicationDate,
                        value.status || "Pending",
                        request.user ? request.user.id : null,
                        request.user ? request.user.id : null
                    ]
                );
                break;
            } catch (error) {
                if (error.code !== "ER_DUP_ENTRY" || attempt === 2) throw error;
            }
        }

        if (isStaff) {
            const [rows] = await pool.execute(
                `SELECT ${applicationFields} FROM students WHERE student_id = ? LIMIT 1`,
                [studentId]
            );
            return response.status(201).json({ application: rows[0] });
        }
        return response.status(201).json({
            application: {
                referenceId: studentId,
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
            filters.push("application_status = ?");
            values.push(status);
        }
        if (typeof search === "string" && search.trim()) {
            const term = `%${search.trim().slice(0, 100)}%`;
            filters.push("(student_name LIKE ? OR programme LIKE ? OR email LIKE ? OR student_id LIKE ?)");
            values.push(term, term, term, term);
        }

        const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
        const [rows] = await pool.execute(
            `SELECT ${applicationFields} FROM students ${where}
             ORDER BY application_date DESC, student_id DESC LIMIT 500`,
            values
        );
        return response.json({ applications: rows });
    }));

    router.get("/:id", requireAuth(pool), asyncRoute(async (request, response) => {
        const id = request.params.id;
        if (!isValidStudentId(id)) {
            return response.status(400).json({ error: "Invalid application ID." });
        }
        const [rows] = await pool.execute(
            `SELECT ${applicationFields} FROM students WHERE student_id = ? LIMIT 1`,
            [id]
        );
        if (!rows[0]) return response.status(404).json({ error: "Application not found." });
        return response.json({ application: rows[0] });
    }));

    router.put("/:id", requireAuth(pool), requireCsrf, requireRole("admin", "staff"), asyncRoute(async (request, response) => {
        const id = request.params.id;
        if (!isValidStudentId(id)) {
            return response.status(400).json({ error: "Invalid application ID." });
        }
        const { value, errors } = validateApplication(request.body, { partial: true, allowStatus: true });
        if (Object.keys(errors).length) return validationResponse(response, errors);

        const columns = {
            student_name: "student_name",
            programme: "programme",
            email: "email",
            phone: "phone",
            status: "application_status"
        };
        const updates = Object.keys(columns).filter((field) => Object.prototype.hasOwnProperty.call(value, field));
        if (updates.length === 0) return validationResponse(response, { body: "No editable fields supplied." });
        const setClause = updates.map((field) => `${columns[field]} = ?`).join(", ");
        const values = updates.map((field) => field === "email" ? value[field].toLowerCase() : value[field]);
        await pool.execute(
            `UPDATE students SET ${setClause}, updated_by = ? WHERE student_id = ?`,
            [...values, request.user.id, id]
        );
        const [rows] = await pool.execute(
            `SELECT ${applicationFields} FROM students WHERE student_id = ? LIMIT 1`,
            [id]
        );
        if (!rows[0]) return response.status(404).json({ error: "Application not found." });
        return response.json({ application: rows[0] });
    }));

    router.delete("/:id", requireAuth(pool), requireCsrf, requireRole("admin"), asyncRoute(async (request, response) => {
        const id = request.params.id;
        if (!isValidStudentId(id)) {
            return response.status(400).json({ error: "Invalid application ID." });
        }
        const [result] = await pool.execute("DELETE FROM students WHERE student_id = ?", [id]);
        if (result.affectedRows === 0) return response.status(404).json({ error: "Application not found." });
        return response.status(204).end();
    }));

    return router;
}

module.exports = createApplicationsRouter;
