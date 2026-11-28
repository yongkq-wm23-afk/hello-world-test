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
    users: ["user_id", "username", "full_name", "password_hash", "role", "is_active", "created_at", "updated_at"],
    students: [
        "student_id",
        "student_name",
        "programme",
        "email",
        "phone",
        "application_date",
        "application_status",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
    ]
};

const requiredTypes = {
    users: {
        user_id: /^int(?:\(\d+\))? unsigned$/,
        username: /^varchar\(50\)$/,
        full_name: /^varchar\(100\)$/,
        password_hash: /^varchar\(255\)$/,
        role: /^enum\('admin','staff'\)$/,
        is_active: /^tinyint\(1\)$/,
        created_at: /^timestamp$/,
        updated_at: /^timestamp$/
    },
    students: {
        student_id: /^varchar\(20\)$/,
        student_name: /^varchar\(100\)$/,
        programme: /^varchar\(100\)$/,
        email: /^varchar\(150\)$/,
        phone: /^varchar\(30\)$/,
        application_date: /^date$/,
        application_status: /^enum\('pending','under review','approved','rejected'\)$/i,
        created_by: /^int(?:\(\d+\))? unsigned$/,
        updated_by: /^int(?:\(\d+\))? unsigned$/,
        created_at: /^timestamp$/,
        updated_at: /^timestamp$/
    }
};

async function verifyDatabase() {
    await pool.query("SELECT 1");

    for (const [table, required] of Object.entries(requiredColumns)) {
        const [rows] = await pool.query(`SHOW COLUMNS FROM \`${table}\``);
        const columns = new Map(rows.map((row) => [row.Field, row]));
        const missing = required.filter((column) => !columns.has(column));
        if (missing.length > 0) {
            throw new Error(
                `Database schema mismatch: table "${table}" is missing required columns: ${missing.join(", ")}. ` +
                "Check the actual table definition; the application does not modify existing tables."
            );
        }

        for (const [column, pattern] of Object.entries(requiredTypes[table])) {
            const type = String(columns.get(column).Type).toLowerCase().replace(/\s+/g, " ").trim();
            if (!pattern.test(type)) {
                throw new Error(
                    `Database schema mismatch: "${table}.${column}" has incompatible type "${type}".`
                );
            }
        }
        if (table === "students" && columns.get("phone").Null !== "YES") {
            throw new Error('Database schema mismatch: "students.phone" must allow NULL.');
        }
        if (
            table === "students" &&
            ["created_by", "updated_by"].some((column) => columns.get(column).Null !== "YES")
        ) {
            throw new Error("Database schema mismatch: students.created_by and students.updated_by must allow NULL.");
        }

        const [indexes] = await pool.query(`SHOW INDEX FROM \`${table}\``);
        const uniqueColumns = new Map();
        for (const index of indexes.filter((row) => row.Non_unique === 0)) {
            if (!uniqueColumns.has(index.Key_name)) uniqueColumns.set(index.Key_name, []);
            uniqueColumns.get(index.Key_name)[index.Seq_in_index - 1] = index.Column_name;
        }
        const requiredUniqueColumn = table === "users" ? "username" : "student_id";
        const hasRequiredUniqueIndex = [...uniqueColumns.values()]
            .some((columns) => columns.length === 1 && columns[0] === requiredUniqueColumn);
        if (!hasRequiredUniqueIndex) {
            throw new Error(
                `Database schema mismatch: table "${table}" needs a unique index on "${requiredUniqueColumn}". ` +
                "Check the actual table definition; the application does not modify existing tables."
            );
        }
    }

    const [foreignKeys] = await pool.execute(
        `SELECT k.COLUMN_NAME, k.REFERENCED_TABLE_NAME, k.REFERENCED_COLUMN_NAME, r.DELETE_RULE
         FROM information_schema.KEY_COLUMN_USAGE k
         JOIN information_schema.REFERENTIAL_CONSTRAINTS r
           ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
          AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
          AND r.TABLE_NAME = k.TABLE_NAME
         WHERE k.TABLE_SCHEMA = ? AND k.TABLE_NAME = 'students'
           AND k.COLUMN_NAME IN ('created_by', 'updated_by')`,
        [process.env.DB_NAME || "uni_db"]
    );
    for (const column of ["created_by", "updated_by"]) {
        const foreignKey = foreignKeys.find((row) => row.COLUMN_NAME === column);
        if (
            !foreignKey ||
            foreignKey.REFERENCED_TABLE_NAME !== "users" ||
            foreignKey.REFERENCED_COLUMN_NAME !== "user_id" ||
            foreignKey.DELETE_RULE !== "SET NULL"
        ) {
            throw new Error(
                `Database schema mismatch: students.${column} must reference users.user_id with ON DELETE SET NULL.`
            );
        }
    }
}

module.exports = { pool, verifyDatabase, databaseOptions };
