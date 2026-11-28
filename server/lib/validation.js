const APPLICATION_STATUSES = ["Pending", "Under Review", "Approved", "Rejected"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readText(value, field, maxLength, errors, required) {
    if (typeof value !== "string") {
        if (required) errors[field] = "This field is required.";
        return undefined;
    }

    const normalized = value.trim();
    if (!normalized && required) {
        errors[field] = "This field is required.";
        return undefined;
    }
    if (normalized.length > maxLength) {
        errors[field] = `Must be ${maxLength} characters or fewer.`;
        return undefined;
    }
    return normalized || undefined;
}

function validateApplication(body, { partial = false, allowStatus = false } = {}) {
    const errors = {};
    if (!isPlainObject(body)) {
        return { value: null, errors: { body: "A JSON object is required." } };
    }

    const value = {};
    const fields = [
        ["student_name", 100, true],
        ["programme", 100, true],
        ["email", 150, true],
        ["phone", 30, false]
    ];

    for (const [field, maxLength, requiredOnCreate] of fields) {
        const required = !partial && requiredOnCreate;
        if (partial && !Object.prototype.hasOwnProperty.call(body, field)) continue;
        if (field === "phone" && (body.phone === null || (typeof body.phone === "string" && !body.phone.trim()))) {
            value.phone = null;
            continue;
        }
        const text = readText(body[field], field, maxLength, errors, required);
        if (text !== undefined) value[field] = text;
    }

    if (value.email && !EMAIL_PATTERN.test(value.email)) {
        errors.email = "Enter a valid email address.";
    }
    if (typeof value.phone === "string" && value.phone && !/^[+()\d.\-\s]{6,30}$/.test(value.phone)) {
        errors.phone = "Enter a valid phone number.";
    }

    if (allowStatus && Object.prototype.hasOwnProperty.call(body, "status")) {
        if (!APPLICATION_STATUSES.includes(body.status)) {
            errors.status = `Must be one of: ${APPLICATION_STATUSES.join(", ")}.`;
        } else {
            value.status = body.status;
        }
    }

    if (partial && Object.keys(value).length === 0 && Object.keys(errors).length === 0) {
        errors.body = "Provide at least one valid field to update.";
    }

    return { value, errors };
}

function validateStaff(body, { partial = false } = {}) {
    const errors = {};
    if (!isPlainObject(body)) {
        return { value: null, errors: { body: "A JSON object is required." } };
    }

    const value = {};
    for (const [field, maxLength] of [["full_name", 100], ["username", 50]]) {
        if (partial && !Object.prototype.hasOwnProperty.call(body, field)) continue;
        const text = readText(body[field], field, maxLength, errors, !partial);
        if (text !== undefined) value[field] = text;
    }

    if (partial && Object.prototype.hasOwnProperty.call(body, "password")) {
        errors.password = "Use the password reset endpoint to change a staff password.";
    } else if (!partial) {
        if (
            typeof body.password !== "string" ||
            body.password.length < 12 ||
            Buffer.byteLength(body.password, "utf8") > 72
        ) {
            errors.password = "Password must be at least 12 characters and no more than 72 bytes.";
        } else {
            value.password = body.password;
        }
    }

    if (partial && Object.keys(value).length === 0 && Object.keys(errors).length === 0) {
        errors.body = "Provide at least one valid field to update.";
    }

    return { value, errors };
}

module.exports = {
    APPLICATION_STATUSES,
    validateApplication,
    validateStaff,
    isPlainObject
};
