import pg from "pg";

const { Pool } = pg;
const configured = Boolean(process.env.DATABASE_URL || process.env.PGHOST);

const pool = new Pool({
  ...(process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
        host: process.env.PGHOST || "localhost",
        port: Number(process.env.PGPORT) || 5432,
        database: process.env.PGDATABASE || "urban_incident_coordinator",
        user: process.env.PGUSER || "postgres",
        password: process.env.PGPASSWORD,
      }),
  ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: true } : undefined,
  max: Number(process.env.PGPOOL_MAX) || 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on("error", (error) => {
  console.error("[POSTGRES] Koneksi idle mengalami error:", error.message);
});

export async function checkDatabase() {
  if (!configured) return { configured: false, connected: false };
  const result = await pool.query("SELECT 1 AS ok");
  return { configured: true, connected: result.rows[0]?.ok === 1 };
}

export async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS incidents (
      id UUID PRIMARY KEY,
      description TEXT NOT NULL,
      location TEXT,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      image_url TEXT,
      status VARCHAR(30) NOT NULL DEFAULT 'queued',
      decision JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS incidents_created_at_idx ON incidents (created_at DESC)`);
}

export { pool };
