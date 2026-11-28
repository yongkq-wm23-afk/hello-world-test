let csrfToken = "";

async function getCsrfToken() {
    const response = await fetch("/api/auth/csrf", { credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to initialize the session.");
    csrfToken = data.csrfToken;
    return csrfToken;
}

async function apiRequest(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (options.method && !["GET", "HEAD"].includes(options.method.toUpperCase())) {
        if (!csrfToken) await getCsrfToken();
        headers.set("X-CSRF-Token", csrfToken);
    }

    const response = await fetch(url, { ...options, headers, credentials: "same-origin" });
    const data = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(data && data.error ? data.error : "Request failed.");
    return data;
}

function showMessage(message, isError = false) {
    const element = document.getElementById("form-message");
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("message-error", isError);
}

function formValues(form) {
    return Object.fromEntries(new FormData(form).entries());
}

function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function formatDate(value) {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString();
}

const loginForm = document.getElementById("login-form");
if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
            await getCsrfToken();
            const result = await apiRequest("/api/auth/login", {
                method: "POST",
                body: JSON.stringify(formValues(loginForm))
            });
            csrfToken = result.csrfToken;
            window.location.assign(result.user.role === "admin" ? "/admin/" : "/staff/");
        } catch (error) {
            showMessage(error.message, true);
        }
    });
}

const publicApplicationForm = document.getElementById("application-form");
if (publicApplicationForm && !document.querySelector(".dashboard")) {
    publicApplicationForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
            const result = await apiRequest("/api/applications", {
                method: "POST",
                body: JSON.stringify(formValues(publicApplicationForm))
            });
            publicApplicationForm.reset();
            showMessage(`Application received. Reference: ${result.application.referenceId}`);
        } catch (error) {
            showMessage(error.message, true);
        }
    });
}

const dashboard = document.querySelector(".dashboard");
if (dashboard) {
    const role = dashboard.dataset.dashboard;
    let applications = [];

    async function loadApplications() {
        const filters = document.getElementById("application-filters");
        const values = formValues(filters);
        const query = new URLSearchParams();
        if (values.search) query.set("search", values.search);
        if (values.status) query.set("status", values.status);
        const result = await apiRequest(`/api/applications?${query}`);
        applications = result.applications;
        const body = document.getElementById("applications-list");
        body.innerHTML = applications.map((application) => `
            <tr>
                <td>${escapeHtml(application.reference_id)}</td>
                <td>${escapeHtml(application.student_name)}</td>
                <td>${escapeHtml(application.programme)}</td>
                <td>${escapeHtml(application.email)}</td>
                <td>${escapeHtml(application.phone)}</td>
                <td>${escapeHtml(formatDate(application.application_date))}</td>
                <td>${escapeHtml(application.status)}</td>
                <td>
                    <button type="button" data-edit-application="${escapeHtml(application.id)}">Edit</button>
                    ${role === "admin" ? `<button type="button" data-delete-application="${escapeHtml(application.id)}">Delete</button>` : ""}
                </td>
            </tr>`).join("");
    }

    async function loadStaff() {
        const result = await apiRequest("/api/staff");
        const body = document.getElementById("staff-list");
        body.innerHTML = result.staff.map((staff) => `
            <tr>
                <td>${escapeHtml(staff.name)}</td>
                <td>${escapeHtml(staff.username)}</td>
                <td>${Number(staff.is_active) === 1 ? "Active" : "Inactive"}</td>
                <td>
                    <button type="button" data-edit-staff="${Number(staff.id)}">Edit</button>
                    <button type="button" data-password-staff="${Number(staff.id)}">Reset password</button>
                    <button type="button" data-toggle-staff="${Number(staff.id)}" data-active="${Number(staff.is_active) === 1 ? "true" : "false"}">
                        ${Number(staff.is_active) === 1 ? "Deactivate" : "Reactivate"}
                    </button>
                </td>
            </tr>`).join("");
    }

    (async () => {
        try {
            await getCsrfToken();
            const result = await apiRequest("/api/auth/me");
            if (result.user.role !== role) {
                window.location.replace(result.user.role === "admin" ? "/admin/" : "/staff/");
                return;
            }
            await loadApplications();
            if (role === "admin") await loadStaff();
        } catch (_error) {
            window.location.replace("/login.html");
        }
    })();

    document.getElementById("application-filters").addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
            await loadApplications();
            showMessage("");
        } catch (error) {
            showMessage(error.message, true);
        }
    });

    const addApplicationForm = document.getElementById("application-form");
    addApplicationForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
            await apiRequest("/api/applications", {
                method: "POST",
                body: JSON.stringify(formValues(addApplicationForm))
            });
            addApplicationForm.reset();
            await loadApplications();
            showMessage("Application added.");
        } catch (error) {
            showMessage(error.message, true);
        }
    });

    dashboard.addEventListener("click", async (event) => {
        const target = event.target;
        try {
            if (target.matches("[data-edit-application]")) {
                const id = target.dataset.editApplication;
                const current = applications.find((item) => String(item.id) === id);
                if (!current) return;
                const student_name = window.prompt("Student name", current.student_name);
                if (student_name === null) return;
                const programme = window.prompt("Programme", current.programme);
                if (programme === null) return;
                const email = window.prompt("Email", current.email);
                if (email === null) return;
                const phone = window.prompt("Phone", current.phone || "");
                if (phone === null) return;
                const status = window.prompt("Status: Pending, Under Review, Approved, Rejected", current.status);
                if (status === null) return;
                await apiRequest(`/api/applications/${encodeURIComponent(id)}`, {
                    method: "PUT",
                    body: JSON.stringify({ student_name, programme, email, phone, status })
                });
                await loadApplications();
                showMessage("Application updated.");
            } else if (target.matches("[data-delete-application]")) {
                if (!window.confirm("Delete this application?")) return;
                await apiRequest(`/api/applications/${encodeURIComponent(target.dataset.deleteApplication)}`, { method: "DELETE" });
                await loadApplications();
                showMessage("Application deleted.");
            } else if (target.matches("[data-edit-staff]")) {
                const id = Number(target.dataset.editStaff);
                const result = await apiRequest("/api/staff");
                const current = result.staff.find((item) => Number(item.id) === id);
                if (!current) return;
                const name = window.prompt("Staff full name", current.name);
                if (name === null) return;
                const username = window.prompt("Staff username", current.username);
                if (username === null) return;
                await apiRequest(`/api/staff/${id}`, {
                    method: "PUT",
                    body: JSON.stringify({ full_name: name, username })
                });
                await loadStaff();
                showMessage("Staff account updated.");
            } else if (target.matches("[data-toggle-staff]")) {
                const isActive = target.dataset.active !== "true";
                await apiRequest(`/api/staff/${Number(target.dataset.toggleStaff)}/status`, {
                    method: "PATCH",
                    body: JSON.stringify({ isActive })
                });
                await loadStaff();
                showMessage(isActive ? "Staff account reactivated." : "Staff account deactivated.");
            } else if (target.matches("[data-password-staff]")) {
                const password = window.prompt("Enter a new password (at least 12 characters):");
                if (password === null) return;
                await apiRequest(`/api/staff/${Number(target.dataset.passwordStaff)}/password`, {
                    method: "PUT",
                    body: JSON.stringify({ password })
                });
                showMessage("Staff password reset.");
            }
        } catch (error) {
            showMessage(error.message, true);
        }
    });

    const staffForm = document.getElementById("staff-form");
    if (staffForm) {
        staffForm.addEventListener("submit", async (event) => {
            event.preventDefault();
            try {
                await apiRequest("/api/staff", { method: "POST", body: JSON.stringify(formValues(staffForm)) });
                staffForm.reset();
                await loadStaff();
                showMessage("Staff account created.");
            } catch (error) {
                showMessage(error.message, true);
            }
        });
    }

    document.querySelector(".logout-button").addEventListener("click", async () => {
        try {
            await getCsrfToken();
            await apiRequest("/api/auth/logout", { method: "POST" });
            window.location.replace("/login.html");
        } catch (error) {
            showMessage(error.message, true);
        }
    });
}
