const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const bcrypt = require("bcrypt");
const session = require("express-session");
const { createApp } = require("../server/app");

const users = [];
const students = [];
let nextUserId = 1;

function staffApiRow(user) {
    return {
        id: user.user_id,
        username: user.username,
        name: user.full_name,
        is_active: user.is_active,
        created_at: user.created_at
    };
}

function applicationApiRow(student) {
    return {
        id: student.student_id,
        reference_id: student.student_id,
        student_name: student.student_name,
        programme: student.programme,
        email: student.email,
        phone: student.phone,
        application_date: student.application_date,
        status: student.application_status
    };
}

const pool = {
    async execute(sql, values = []) {
        if (sql.includes("FROM users WHERE user_id = ? AND role = 'staff'")) {
            const user = users.find((item) => item.user_id === Number(values[0]) && item.role === "staff");
            return [[user ? staffApiRow(user) : undefined].filter(Boolean), []];
        }
        if (sql.includes("FROM users WHERE user_id = ?")) {
            const user = users.find((item) => item.user_id === Number(values[0]));
            return [[user ? {
                id: user.user_id,
                username: user.username,
                name: user.full_name,
                role: user.role,
                is_active: user.is_active
            } : undefined].filter(Boolean), []];
        }
        if (sql.includes("FROM users WHERE username = ?")) {
            const user = users.find((item) => item.username === values[0]);
            return [[user ? {
                id: user.user_id,
                username: user.username,
                name: user.full_name,
                password_hash: user.password_hash,
                role: user.role,
                is_active: user.is_active
            } : undefined].filter(Boolean), []];
        }
        if (sql.includes("FROM users WHERE role = 'staff'")) {
            return [users.filter((item) => item.role === "staff").map(staffApiRow), []];
        }
        if (sql.startsWith("INSERT INTO users")) {
            if (users.some((item) => item.username === values[0])) {
                const error = new Error("Duplicate username");
                error.code = "ER_DUP_ENTRY";
                throw error;
            }
            const user = {
                user_id: nextUserId++,
                username: values[0],
                full_name: values[1],
                password_hash: values[2],
                role: "staff",
                is_active: 1,
                created_at: new Date()
            };
            users.push(user);
            return [{ insertId: user.user_id, affectedRows: 1 }, []];
        }
        if (sql.startsWith("UPDATE users SET is_active")) {
            const user = users.find((item) => item.user_id === Number(values[1]) && item.role === "staff");
            if (user) user.is_active = values[0];
            return [{ affectedRows: user ? 1 : 0 }, []];
        }
        if (sql.startsWith("UPDATE users SET password_hash")) {
            const user = users.find((item) => item.user_id === Number(values[1]) && item.role === "staff");
            if (user) user.password_hash = values[0];
            return [{ affectedRows: user ? 1 : 0 }, []];
        }
        if (sql.startsWith("UPDATE users SET")) {
            const user = users.find((item) => item.user_id === Number(values[values.length - 1]) && item.role === "staff");
            if (!user) return [{ affectedRows: 0 }, []];
            const fields = sql.slice(sql.indexOf("SET ") + 4, sql.indexOf(" WHERE")).split(", ");
            fields.forEach((field, index) => {
                const column = field.split(" = ")[0];
                user[column] = values[index];
            });
            return [{ affectedRows: 1 }, []];
        }
        if (sql.startsWith("INSERT INTO students")) {
            if (students.some((item) => item.student_id === values[0])) {
                const error = new Error("Duplicate student ID");
                error.code = "ER_DUP_ENTRY";
                throw error;
            }
            students.push({
                student_id: values[0],
                student_name: values[1],
                programme: values[2],
                email: values[3],
                phone: values[4],
                application_date: values[5],
                application_status: values[6],
                created_by: values[7],
                updated_by: values[8]
            });
            return [{ affectedRows: 1 }, []];
        }
        if (sql.startsWith("DELETE FROM students")) {
            const index = students.findIndex((item) => item.student_id === values[0]);
            if (index < 0) return [{ affectedRows: 0 }, []];
            students.splice(index, 1);
            return [{ affectedRows: 1 }, []];
        }
        if (sql.includes("FROM students WHERE student_id = ?")) {
            const student = students.find((item) => item.student_id === values[0]);
            return [[student ? applicationApiRow(student) : undefined].filter(Boolean), []];
        }
        if (sql.startsWith("SELECT student_id AS id") && sql.includes("FROM students")) {
            let rows = [...students];
            if (sql.includes("application_status = ?")) {
                const status = values.shift();
                rows = rows.filter((item) => item.application_status === status);
            }
            if (sql.includes("student_name LIKE")) {
                const term = values[0].replace(/%/g, "").toLowerCase();
                rows = rows.filter((item) =>
                    [item.student_name, item.programme, item.email, item.student_id]
                        .some((value) => String(value || "").toLowerCase().includes(term))
                );
            }
            return [rows.map(applicationApiRow), []];
        }
        if (sql.startsWith("UPDATE students SET")) {
            const studentId = values[values.length - 1];
            const student = students.find((item) => item.student_id === studentId);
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
        async login(username, password) {
            await this.request("GET", "/api/auth/csrf");
            return this.request("POST", "/api/auth/login", { username, password });
        }
    };
}

let server;
let baseUrl;

before(async () => {
    users.length = 0;
    students.length = 0;
    nextUserId = 1;
    users.push({
        user_id: nextUserId++,
        username: "adminuser",
        full_name: "Test Admin",
        password_hash: await bcrypt.hash("correct-admin-password", 4),
        role: "admin",
        is_active: 1,
        created_at: new Date()
    });
    users.push({
        user_id: nextUserId++,
        username: "staffuser",
        full_name: "Test Staff",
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
    assert.match(submitted.result.application.referenceId, /^APP[A-F0-9]{17}$/);
    assert.ok(submitted.result.application.referenceId.length <= 20);
    assert.equal(submitted.result.application.status, "Pending");
    assert.equal("email" in submitted.result.application, false);
    assert.equal(students[0].created_by, null);
    assert.equal(students[0].updated_by, null);

    const staff = makeClient(baseUrl);
    const staffLogin = await staff.login("staffuser", "correct-staff-password");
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
    assert.equal(applicationId.length, 20);
    assert.equal(students[1].created_by, 2);
    assert.equal((await staff.request("GET", `/api/applications/${applicationId}`)).response.status, 200);
    const staffEdit = await staff.request("PUT", `/api/applications/${applicationId}`, {
        status: "Under Review"
    });
    assert.equal(staffEdit.response.status, 200);
    assert.equal(staffEdit.result.application.status, "Under Review");
    assert.equal(students[1].updated_by, 2);
    const filtered = await staff.request("GET", "/api/applications?status=Under%20Review&search=Mathematics");
    assert.equal(filtered.response.status, 200);
    assert.equal(filtered.result.applications.length, 1);
    assert.equal((await staff.request("DELETE", `/api/applications/${applicationId}`)).response.status, 403);
    assert.equal((await staff.request("GET", "/api/staff")).response.status, 403);

    const admin = makeClient(baseUrl);
    const adminLogin = await admin.login("adminuser", "correct-admin-password");
    assert.equal(adminLogin.response.status, 200);
    const createdStaff = await admin.request("POST", "/api/staff", {
        full_name: "Managed Staff",
        username: "manageduser",
        password: "managed-staff-password"
    });
    assert.equal(createdStaff.response.status, 201);
    const managedId = createdStaff.result.staff.id;
    const editedStaff = await admin.request("PUT", `/api/staff/${managedId}`, {
        full_name: "Managed Staff Updated"
    });
    assert.equal(editedStaff.response.status, 200);
    assert.equal(editedStaff.result.staff.name, "Managed Staff Updated");
    const managedSession = makeClient(baseUrl);
    assert.equal((await managedSession.login("manageduser", "managed-staff-password")).response.status, 200);
    assert.equal((await admin.request("PUT", `/api/staff/${managedId}/password`, {
        password: "new-managed-staff-password"
    })).response.status, 204);
    assert.equal((await makeClient(baseUrl).login("manageduser", "managed-staff-password")).response.status, 401);
    assert.equal((await makeClient(baseUrl).login("manageduser", "new-managed-staff-password")).response.status, 200);
    const staffStatus = await admin.request("PATCH", `/api/staff/${managedId}/status`, { isActive: false });
    assert.equal(staffStatus.response.status, 200);
    const inactiveLogin = makeClient(baseUrl);
    assert.equal((await managedSession.request("GET", "/api/applications")).response.status, 401);
    assert.equal((await inactiveLogin.login("manageduser", "new-managed-staff-password")).response.status, 401);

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
