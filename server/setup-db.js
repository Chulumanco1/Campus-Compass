import "./config.js";
import fs from "node:fs/promises";
import pg from "pg";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

try {
  const schema = await fs.readFile(new URL("./schema.sql", import.meta.url), "utf8");
  await pool.query(schema);
  console.log("USPMS database schema created successfully.");
} catch (error) {
  console.error("Database setup failed:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
