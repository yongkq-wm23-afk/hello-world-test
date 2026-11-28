const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const bcrypt = require("bcrypt");
const session = require("express-session");
const { createApp } = require("../server/app");

const users = [];
const students = [];
let nextUserId = 1;
let nextStudentId = 1;

const pool = {
    async execute(sql, values = []) {
        if (sql.includes("FROM users WHERE id = ?")) {
            const user = users.find((item) => item.id === Number(values[0]));
            return [[user].filter(Boolean), []];
        }
        if (sql.includes("FROM users WHERE email = ?")) {
            const user = users.find((item) => item.email === values[0]);
            return [[user].filter(Boolean), []];
        }
        if (sql.includes("FROM users WHERE role = 'staff'")) {
            return [users.filter((item) => item.role === "staff").map(publicStaff), []];
        }
        if (sql.startsWith("INSERT INTO users")) {
            if (users.some((item) => item.email === values[1])) {
                const error = new Error("Duplicate email");
                error.code = "ER_DUP_ENTRY";
                throw error;
            }
            const user = {
                id: nextUserId++,
                name: values[0],
                email: values[1],
                password_hash: values[2],
                role: "staff",
                is_active: 1,
                created_at: new Date()
            };
            users.push(user);
            return [{ insertId: user.id, affectedRows: 1 }, []];
        }
        if (sql.startsWith("UPDATE users SET is_active")) {
            const user = users.find((item) => item.id === Number(values[1]) && item.role === "staff");
            if (user) user.is_active = values[0];
            return [{ affectedRows: user ? 1 : 0 }, []];
        }
        if (sql.startsWith("UPDATE users SET password_hash")) {
            const user = users.find((item) => item.id === Number(values[1]) && item.role === "staff");
            if (user) user.password_hash = values[0];
            return [{ affectedRows: user ? 1 : 0 }, []];
        }
        if (sql.startsWith("UPDATE users SET")) {
            const user = users.find((item) => item.id === Number(values[values.length - 1]) && item.role === "staff");
            if (!user) return [{ affectedRows: 0 }, []];
            const fields = sql.slice(sql.indexOf("SET ") + 4, sql.indexOf(" WHERE")).split(", ");
            fields.forEach((field, index) => {
                const column = field.split(" = ")[0];
                user[column] = values[index];
            });
            return [{ affectedRows: 1 }, []];
        }
        if (sql.startsWith("INSERT INTO students")) {
            if (students.some((item) => item.reference_id === values[0])) {
                const error = new Error("Duplicate reference");
                error.code = "ER_DUP_ENTRY";
                throw error;
            }
            const student = {
                id: nextStudentId++,
                reference_id: values[0],
                student_name: values[1],
                programme: values[2],
                email: values[3],
                phone: values[4],
                application_date: values[5],
                status: values[6]
            };
            students.push(student);
            return [{ insertId: student.id, affectedRows: 1 }, []];
        }
        if (sql.startsWith("DELETE FROM students")) {
            const index = students.findIndex((item) => item.id === Number(values[0]));
            if (index < 0) return [{ affectedRows: 0 }, []];
            students.splice(index, 1);
            return [{ affectedRows: 1 }, []];
        }
        if (sql.includes("FROM students WHERE id = ?")) {
            const student = students.find((item) => item.id === Number(values[0]));
            return [[student].filter(Boolean), []];
        }
        if (sql.startsWith("SELECT id, reference_id") && sql.includes("FROM students")) {
            let rows = [...students];
            if (sql.includes("status = ?")) {
                const status = values.shift();
                rows = rows.filter((item) => item.status === status);
            }
            if (sql.includes("student_name LIKE")) {
                const term = values[0].replace(/%/g, "").toLowerCase();
                rows = rows.filter((item) =>
                    [item.student_name, item.programme, item.email, item.reference_id]
                        .some((value) => value.toLowerCase().includes(term))
                );
            }
            return [rows, []];
        }
        if (sql.startsWith("UPDATE students SET")) {
            const student = students.find((item) => item.id === Number(values[values.length - 1]));
            if (!student) return [{ affectedRows: 0 }, []];
            const fields = sql.slice(sql.indexOf("SET ") + 4, sql.indexOf(" WHERE")).split(", ");
            fields.forEach((field, index) => {
                student[field.split(" = ")[0]] = values[index];
            });
            return [{ affectedRows: 1 }, []];
        }
        throw new Error(`Unexpected SQL in API test: ${sql}`);
    }
};

function publicStaff(user) {
    return {
        id: user.id,
        name: user.name,
        email: user.email,
        is_active: user.is_active,
        created_at: user.created_at
    };
}

function makeClient(baseUrl) {
    let cookie = "";
    let csrfToken = "";
    return {
        async request(method, path, body, { omitCsrf = false } = {}) {
            const headers = {};
            if (cookie) headers.Cookie = cookie;
            if (body !== undefined) headers["Content-Type"] = "application/json";
            if (!omitCsrf && !["GET", "HEAD"].includes(method)) {
                headers["X-CSRF-Token"] = csrfToken;
            }
            const response = await fetch(`${baseUrl}${path}`, {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body)
            });
            const setCookie = response.headers.get("set-cookie");
            if (setCookie) cookie = setCookie.split(";")[0];
            const result = response.status === 204 ? null : await response.json();
            if (path === "/api/auth/csrf" && result) csrfToken = result.csrfToken;
            if (path === "/api/auth/login" && result && result.csrfToken) csrfToken = result.csrfToken;
            return { response, result };
        },
        async login(email, password) {
            await this.request("GET", "/api/auth/csrf");
            return this.request("POST", "/api/auth/login", { email, password });
        }
    };
}

let server;
let baseUrl;

before(async () => {
    users.length = 0;
    students.length = 0;
    nextUserId = 1;
    nextStudentId = 1;
    users.push({
        id: nextUserId++,
        name: "Test Admin",
        email: "admin@example.test",
        password_hash: await bcrypt.hash("correct-admin-password", 4),
        role: "admin",
        is_active: 1,
        created_at: new Date()
    });
    users.push({
        id: nextUserId++,
        name: "Test Staff",
        email: "staff@example.test",
        password_hash: await bcrypt.hash("correct-staff-password", 4),
        role: "staff",
        is_active: 1,
        created_at: new Date()
    });

    const app = createApp({
        pool,
        sessionStore: new session.MemoryStore(),
        sessionSecret: "this-is-a-test-session-secret-with-more-than-32-characters"
    });
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
});

test("public application, staff permissions, admin CRUD, and inactive-account rejection", async () => {
    const anonymous = makeClient(baseUrl);
    const deniedList = await anonymous.request("GET", "/api/applications");
    assert.equal(deniedList.response.status, 401);

    await anonymous.request("GET", "/api/auth/csrf");
    const csrfDenied = await anonymous.request("POST", "/api/applications", {
        student_name: "No Token",
        programme: "Science",
        email: "no-token@example.test",
        phone: "555 555 0101"
    }, { omitCsrf: true });
    assert.equal(csrfDenied.response.status, 403);
    const submitted = await anonymous.request("POST", "/api/applications", {
        student_name: "Public Applicant",
        programme: "Computer Science",
        email: "applicant@example.test",
        phone: "+1 555 555 1212"
    });
    assert.equal(submitted.response.status, 201);
    assert.match(submitted.result.application.referenceId, /^APP-\d{8}-[A-F0-9]{10}$/);
    assert.equal(submitted.result.application.status, "Pending");
    assert.equal("email" in submitted.result.application, false);

    const staff = makeClient(baseUrl);
    const staffLogin = await staff.login("staff@example.test", "correct-staff-password");
    assert.equal(staffLogin.response.status, 200);
    assert.equal(staffLogin.result.user.role, "staff");
    const staffList = await staff.request("GET", "/api/applications");
    assert.equal(staffList.response.status, 200);
    assert.equal(staffList.result.applications.length, 1);

    const staffAdd = await staff.request("POST", "/api/applications", {
        student_name: "Staff Added",
        programme: "Mathematics",
        email: "staff-added@example.test",
        phone: "555 555 3434"
    });
    assert.equal(staffAdd.response.status, 201);
    const applicationId = staffAdd.result.application.id;
    assert.equal((await staff.request("GET", `/api/applications/${applicationId}`)).response.status, 200);
    const staffEdit = await staff.request("PUT", `/api/applications/${applicationId}`, {
        status: "Under Review"
    });
    assert.equal(staffEdit.response.status, 200);
    assert.equal(staffEdit.result.application.status, "Under Review");
    const filtered = await staff.request("GET", "/api/applications?status=Under%20Review&search=Mathematics");
    assert.equal(filtered.response.status, 200);
    assert.equal(filtered.result.applications.length, 1);
    assert.equal((await staff.request("DELETE", `/api/applications/${applicationId}`)).response.status, 403);
    assert.equal((await staff.request("GET", "/api/staff")).response.status, 403);

    const admin = makeClient(baseUrl);
    const adminLogin = await admin.login("admin@example.test", "correct-admin-password");
    assert.equal(adminLogin.response.status, 200);
    const createdStaff = await admin.request("POST", "/api/staff", {
        name: "Managed Staff",
        email: "managed@example.test",
        password: "managed-staff-password"
    });
    assert.equal(createdStaff.response.status, 201);
    const managedId = createdStaff.result.staff.id;
    const editedStaff = await admin.request("PUT", `/api/staff/${managedId}`, {
        name: "Managed Staff Updated"
    });
    assert.equal(editedStaff.response.status, 200);
    assert.equal(editedStaff.result.staff.name, "Managed Staff Updated");
    const managedSession = makeClient(baseUrl);
    assert.equal((await managedSession.login("managed@example.test", "managed-staff-password")).response.status, 200);
    assert.equal((await admin.request("PUT", `/api/staff/${managedId}/password`, {
        password: "new-managed-staff-password"
    })).response.status, 204);
    assert.equal((await makeClient(baseUrl).login("managed@example.test", "managed-staff-password")).response.status, 401);
    assert.equal((await makeClient(baseUrl).login("managed@example.test", "new-managed-staff-password")).response.status, 200);
    const staffStatus = await admin.request("PATCH", `/api/staff/${managedId}/status`, { isActive: false });
    assert.equal(staffStatus.response.status, 200);
    const inactiveLogin = makeClient(baseUrl);
    assert.equal((await managedSession.request("GET", "/api/applications")).response.status, 401);
    assert.equal((await inactiveLogin.login("managed@example.test", "new-managed-staff-password")).response.status, 401);

    const deleted = await admin.request("DELETE", `/api/applications/${applicationId}`);
    assert.equal(deleted.response.status, 204);
    const notFound = await admin.request("GET", `/api/applications/${applicationId}`);
    assert.equal(notFound.response.status, 404);
});

test("existing public and dashboard pages are served", async () => {
    for (const page of ["/login.html", "/apply.html", "/admin/", "/staff/", "/css/styles.css", "/js/main.js"]) {
        const response = await fetch(`${baseUrl}${page}`);
        assert.equal(response.status, 200, page);
    }
});
