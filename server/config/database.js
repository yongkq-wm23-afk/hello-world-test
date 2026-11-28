const fs = require("fs");
const mysql = require("mysql2/promise");

function databaseOptions() {
    const options = {
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME || "uni_db",
        waitForConnections: true,
        connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
        queueLimit: 0,
        charset: "utf8mb4",
        timezone: "Z"
    };

    if (process.env.DB_SSL === "true") {
        options.ssl = {
            rejectUnauthorized: true
        };
        if (process.env.DB_SSL_CA) {
            options.ssl.ca = fs.readFileSync(process.env.DB_SSL_CA, "utf8");
        }
    }

    return options;
}

const pool = mysql.createPool(databaseOptions());

const requiredColumns = {
    users: ["id", "name", "email", "password_hash", "role", "is_active", "created_at"],
    students: [
        "id",
        "reference_id",
        "student_name",
        "programme",
        "email",
        "phone",
        "application_date",
        "status"
    ]
};

async function verifyDatabase() {
    await pool.query("SELECT 1");

    for (const [table, required] of Object.entries(requiredColumns)) {
        const [rows] = await pool.query(`SHOW COLUMNS FROM \`${table}\``);
        const columns = new Set(rows.map((row) => row.Field));
        const missing = required.filter((column) => !columns.has(column));
        if (missing.length > 0) {
            throw new Error(
                `Database schema mismatch: table "${table}" is missing required columns: ${missing.join(", ")}. ` +
                "Review database/schema.sql against the existing table before applying any migration."
            );
        }

        const [indexes] = await pool.query(`SHOW INDEX FROM \`${table}\``);
        const uniqueColumns = new Map();
        for (const index of indexes.filter((row) => row.Non_unique === 0)) {
            if (!uniqueColumns.has(index.Key_name)) uniqueColumns.set(index.Key_name, []);
            uniqueColumns.get(index.Key_name)[index.Seq_in_index - 1] = index.Column_name;
        }
        const requiredUniqueColumn = table === "users" ? "email" : "reference_id";
        const hasRequiredUniqueIndex = [...uniqueColumns.values()]
            .some((columns) => columns.length === 1 && columns[0] === requiredUniqueColumn);
        if (!hasRequiredUniqueIndex) {
            throw new Error(
                `Database schema mismatch: table "${table}" needs a unique index on "${requiredUniqueColumn}". ` +
                "Review database/schema.sql against the existing table before applying any migration."
            );
        }
    }
}

module.exports = { pool, verifyDatabase, databaseOptions };
