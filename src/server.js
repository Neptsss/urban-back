import "dotenv/config";
import { initializeDatabase, pool } from "./services/database.js";
import app from "./app.js";
const port = Number(process.env.PORT) || 8000;
if (!process.env.GEMINI_API_KEY && process.env.DEMO_MODE !== "true")
  console.warn(
    "GEMINI_API_KEY belum diatur. Server akan gagal menjalankan agen AI kecuali DEMO_MODE=true.",
  );
try {
  await initializeDatabase();
  console.log("Tabel PostgreSQL siap.");
  app.listen(port, () =>
    console.log(`Urban Incident Coordinator backend berjalan di http://localhost:${port}`),
  );
} catch (error) {
  console.error("Gagal menginisialisasi PostgreSQL:", error.message);
  await pool.end();
  process.exit(1);
}
