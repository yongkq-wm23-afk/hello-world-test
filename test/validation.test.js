const assert = require("node:assert/strict");
const test = require("node:test");
const { validateApplication, validateStaff } = require("../server/lib/validation");

test("application validation requires valid applicant fields", () => {
    const valid = validateApplication({
        student_name: " A Student ",
        programme: "Engineering",
        email: "student@example.test",
        phone: "+1 555 555 1111"
    });
    assert.deepEqual(valid.errors, {});
    assert.equal(valid.value.student_name, "A Student");

    const invalid = validateApplication({
        student_name: "",
        programme: "Engineering",
        email: "not-an-email",
        phone: "x"
    });
    assert.ok(invalid.errors.student_name);
    assert.ok(invalid.errors.email);
    assert.ok(invalid.errors.phone);
});

test("staff passwords are checked by bcrypt-compatible byte length", () => {
    const invalid = validateStaff({
        name: "Staff",
        email: "staff@example.test",
        password: "short"
    });
    assert.ok(invalid.errors.password);

    const valid = validateStaff({
        name: "Staff",
        email: "staff@example.test",
        password: "a-secure-password"
    });
    assert.deepEqual(valid.errors, {});
});
