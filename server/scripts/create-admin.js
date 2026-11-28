require("dotenv").config();

const readline = require("readline");
const bcrypt = require("bcrypt");
const { pool, verifyDatabase } = require("../config/database");

function readHidden(prompt) {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
        return Promise.reject(new Error("Run this command in an interactive terminal."));
    }

    return new Promise((resolve, reject) => {
        const input = process.stdin;
        const output = process.stdout;
        let value = "";
        output.write(prompt);
        input.setRawMode(true);
        input.resume();
        const finish = (error) => {
            input.setRawMode(false);
            input.pause();
            input.removeListener("data", onData);
            output.write("\n");
            if (error) reject(error);
            else resolve(value);
        };
        const onData = (chunk) => {
            for (const character of chunk.toString("utf8")) {
                if (character === "\u0003") return finish(new Error("Cancelled."));
                if (character === "\r" || character === "\n") return finish();
                if (character === "\u007f" || character === "\b") {
                    value = value.slice(0, -1);
                    output.write("\b \b");
                } else if (character >= " ") {
                    value += character;
                    output.write("*");
                }
            }
        };
        input.on("data", onData);
    });
}

async function createFirstAdmin() {
    const [inputUsername, ...nameParts] = process.argv.slice(2);
    const username = inputUsername && inputUsername.trim();
    const fullName = nameParts.join(" ").trim();
    if (!username || username.length > 50 || !fullName || fullName.length > 100) {
        throw new Error('Usage: npm run create-admin -- adminusername "Admin Full Name"');
    }

    await verifyDatabase();
    const [admins] = await pool.execute("SELECT user_id FROM users WHERE role = 'admin' LIMIT 1");
    if (admins.length) throw new Error("An admin account already exists; this script only creates the first admin.");

    const password = await readHidden("New admin password (12-72 bytes): ");
    const confirmation = await readHidden("Confirm password: ");
    if (password.length < 12 || Buffer.byteLength(password, "utf8") > 72) {
        throw new Error("Password must be at least 12 characters and no more than 72 bytes.");
    }
    if (password !== confirmation) throw new Error("Passwords do not match.");

    const passwordHash = await bcrypt.hash(password, 12);
    await pool.execute(
        "INSERT INTO users (username, full_name, password_hash, role, is_active) VALUES (?, ?, ?, 'admin', 1)",
        [username.trim(), fullName, passwordHash]
    );
    console.log("First admin account created.");
}

createFirstAdmin()
    .catch((error) => {
        console.error("Admin creation failed:", error.message);
        process.exitCode = 1;
    })
    .finally(() => pool.end());
