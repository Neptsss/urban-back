import express from "express";
import cors from "cors";
import incidentRoutes from "./routes/incidentRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import { checkDatabase } from "./services/database.js";
import { uploadDirectory } from "./services/imageStorage.js";

const app = express();

app.use(
    cors({
        origin: process.env.CORS_ORIGIN?.split(",") || true,
    }),
);

app.use((req, res, next) => {
    console.log(
        `[${new Date().toLocaleTimeString()}] ${req.method} ${req.url}`
    );
    next();
});


app.use(express.json({ limit: "10mb" }));
app.use("/uploads", express.static(uploadDirectory, { dotfiles: "deny", index: false }));

app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
});

app.get("/health/db", async (_req, res) => {
    try {
        const database = await checkDatabase();
        if (!database.configured || !database.connected) {
            return res.status(503).json({ status: "error", database });
        }
        return res.json({ status: "ok", database });
    } catch (error) {
        return res.status(503).json({
            status: "error",
            database: { configured: true, connected: false },
            error: error.message,
        });
    }
});

app.use("/api/auth", authRoutes);
app.use("/api", incidentRoutes);

app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
});

export default app;
