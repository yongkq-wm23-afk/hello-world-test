require("dotenv").config();

const { pool, verifyDatabase } = require("../config/database");

async function checkDatabase() {
    try {
        await verifyDatabase();
        console.log("MySQL connection and required table columns verified.");
    } catch (error) {
        console.error("Database check failed:", error.code || error.message || error.name || "Database error");
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

checkDatabase();
