
import { randomUUID } from "node:crypto";
import { incidentGraph } from "../graph/graph.js";
import { makeLog } from "../utils/logger.js";
import { demoDecision } from "../utils/demo.js";
import {
    findIncident,
    insertIncident,
    listIncidents,
    removeIncident,
    saveIncidentResult,
    updateIncident as updateIncidentRecord,
    updateIncidentStatus as updateIncidentStatusRecord,
    getIncidentStatusHistory,
} from "../services/incidents.js";
import { removeStoredImage } from "../services/imageStorage.js";

function validationError(req, res, message) {
    if (req.file) {
        void removeStoredImage(`/uploads/${req.file.filename}`).catch(() => {});
    }
    return res.status(400).json({ error: message });
}

export async function createIncident(req, res) {
    const { description, location, latitude, longitude, imageUrl } = req.body || {};

    if (typeof description !== "string" || !description.trim()) {
        return validationError(req, res, "description wajib berupa string tidak kosong");
    }

    if (location != null && typeof location !== "string") {
        return validationError(req, res, "location harus berupa string atau null");
    }
    if (!req.file && imageUrl != null && typeof imageUrl !== "string") {
        return validationError(req, res, "imageUrl harus berupa string atau null");
    }
    for (const [key, value, min, max] of [
        ["latitude", latitude, -90, 90],
        ["longitude", longitude, -180, 180],
    ]) {
        if (value != null && (!Number.isFinite(Number(value)) || Number(value) < min || Number(value) > max)) {
            return validationError(req, res, `${key} di luar rentang yang valid`);
        }
    }

    const incident = {
        id: randomUUID(),
        description: description.trim(),
        location: location || null,
        latitude: latitude == null ? undefined : Number(latitude),
        longitude: longitude == null ? undefined : Number(longitude),
        imageUrl: req.file ? `/uploads/${req.file.filename}` : (imageUrl || undefined),
        createdAt: new Date().toISOString(),
        status: "queued"
    };

    try {
        const saved = await insertIncident(incident);
        return res.status(201).json({ incident: saved });
    } catch (error) {
        if (req.file) await removeStoredImage(`/uploads/${req.file.filename}`).catch(() => {});
        console.error("[DB] Gagal menyimpan incident:", error);
        return res.status(500).json({ error: "Gagal menyimpan incident." });
    }
}

export async function getIncidents(req, res) {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
    const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
    try {
        const incidents = await listIncidents(limit, offset);
        return res.json({ incidents, limit, offset });
    } catch (error) {
        console.error("[DB] Gagal membaca incidents:", error);
        return res.status(500).json({ error: "Gagal membaca daftar incident." });
    }
}

export async function getIncident(req, res) {
    try {
        const incident = await findIncident(req.params.id);
        if (!incident) return res.status(404).json({ error: "incident_id tidak ditemukan" });
        const statusHistory = await getIncidentStatusHistory(req.params.id);
        return res.json({ incident: { ...incident, statusHistory } });
    } catch (error) {
        console.error("[DB] Gagal membaca incident:", error);
        return res.status(500).json({ error: "Gagal membaca incident." });
    }
}

export async function updateIncidentStatus(req, res) {
    const { status, note, changedBy } = req.body || {};
    if (typeof status !== "string") {
        return res.status(400).json({ error: "status wajib berupa string" });
    }
    if (note != null && typeof note !== "string") {
        return res.status(400).json({ error: "note harus berupa string" });
    }
    if (changedBy != null && (typeof changedBy !== "string" || !changedBy.trim())) {
        return res.status(400).json({ error: "changedBy harus berupa string tidak kosong" });
    }
    if (["approved", "resolved", "rejected"].includes(status) && !note?.trim()) {
        return res.status(400).json({ error: `note wajib diisi untuk status ${status}` });
    }
    try {
        const incident = await updateIncidentStatusRecord(req.params.id, {
            status,
            note: note?.trim() || null,
            changedBy: changedBy?.trim() || "operator",
        });
        if (!incident) return res.status(404).json({ error: "incident_id tidak ditemukan" });
        return res.json({ incident });
    } catch (error) {
        if (error.code === "INVALID_STATUS") {
            return res.status(400).json({ error: error.message });
        }
        if (error.code === "INVALID_STATUS_TRANSITION") {
            return res.status(409).json({ error: error.message });
        }
        console.error("[DB] Gagal memperbarui status incident:", error);
        return res.status(500).json({ error: "Gagal memperbarui status incident." });
    }
}

export async function updateIncident(req, res) {
    const body = req.body || {};
    const updates = {};
    for (const key of ["description", "location", "latitude", "longitude", "imageUrl"]) {
        if (Object.hasOwn(body, key)) updates[key] = body[key];
    }
    if (req.file) updates.imageUrl = `/uploads/${req.file.filename}`;
    if (Object.hasOwn(updates, "description") &&
        (typeof updates.description !== "string" || !updates.description.trim())) {
        return validationError(req, res, "description harus berupa string tidak kosong");
    }
    if (Object.hasOwn(updates, "description")) updates.description = updates.description.trim();
    for (const key of ["location", "imageUrl"]) {
        if (Object.hasOwn(updates, key) && updates[key] !== null && typeof updates[key] !== "string") {
            return validationError(req, res, `${key} harus berupa string atau null`);
        }
    }
    for (const key of ["latitude", "longitude"]) {
        if (Object.hasOwn(updates, key) && updates[key] !== null) {
            updates[key] = Number(updates[key]);
            if (!Number.isFinite(updates[key])) {
                return validationError(req, res, `${key} harus berupa angka atau null`);
            }
            const [min, max] = key === "latitude" ? [-90, 90] : [-180, 180];
            if (updates[key] < min || updates[key] > max) {
                return validationError(req, res, `${key} di luar rentang yang valid`);
            }
        }
    }
    if (!Object.keys(updates).length) {
        return validationError(req, res, "Tidak ada field incident yang dapat diperbarui");
    }
    try {
        const previous = await findIncident(req.params.id);
        if (!previous) {
            if (req.file) await removeStoredImage(`/uploads/${req.file.filename}`).catch(() => {});
            return res.status(404).json({ error: "incident_id tidak ditemukan" });
        }
        const incident = await updateIncidentRecord(req.params.id, updates);
        if (previous.imageUrl && previous.imageUrl !== incident?.imageUrl) {
            await removeStoredImage(previous.imageUrl);
        }
        return res.json({ incident });
    } catch (error) {
        if (req.file) await removeStoredImage(`/uploads/${req.file.filename}`).catch(() => {});
        console.error("[DB] Gagal memperbarui incident:", error);
        return res.status(500).json({ error: "Gagal memperbarui incident." });
    }
}

export async function deleteIncident(req, res) {
    try {
        const incident = await findIncident(req.params.id);
        if (!incident) return res.status(404).json({ error: "incident_id tidak ditemukan" });
        const deleted = await removeIncident(req.params.id);
        if (!deleted) return res.status(404).json({ error: "incident_id tidak ditemukan" });
        await removeStoredImage(incident.imageUrl);
        return res.status(204).end();
    } catch (error) {
        console.error("[DB] Gagal menghapus incident:", error);
        return res.status(500).json({ error: "Gagal menghapus incident." });
    }
}

function writeEvent(res, event, payload) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

const agentNames = {
    triage: "Triage Agent",
    policy: "Policy Agent",
    optimizer: "Optimizer Agent",
    critic: "Critic Agent"
};

function makeAgentStates(logs, currentNode = null, flagged = false) {
    const roles = ["triage", "policy", "optimizer", "critic"];

    return roles.map((role) => {
        const roleLogs = logs.filter((l) => l.agentRole === role);

        let status = "pending";
        let progress = 0;
        let activity = "Menunggu proses";

        if (role === currentNode) {
            status = "running";
            progress = 50;
            activity = "Sedang menjalankan analisis";
        } else if (roleLogs.length > 0) {
            status = flagged && role === "critic" ? "flagged" : "completed";
            progress = 100;
            activity = "Selesai";
        }

        return {
            role,
            name: agentNames[role],
            title: role,
            status,
            progress,
            currentActivity: activity,
            logs: roleLogs,
            metrics: {
                logCount: roleLogs.length
            }
        };
    });
}

export async function streamIncident(req, res) {
    const id = req.query.incident_id;
    let incident;
    try {
        incident = await findIncident(id);
    } catch (error) {
        console.error("[DB] Gagal mengambil incident untuk stream:", error);
        return res.status(500).json({ error: "Gagal membaca incident dari database." });
    }

    if (!incident) {
        return res.status(404).json({
            error: "incident_id tidak ditemukan"
        });
    }

    try {
        await saveIncidentResult(id, { status: "processing", decision: null });
    } catch (error) {
        console.error("[DB] Gagal memperbarui status incident:", error);
        return res.status(500).json({ error: "Gagal memperbarui status incident." });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    let disconnected = false;

    res.on("close", () => {
        disconnected = true;
    });

    const send = (event, payload) => {
        if (!disconnected) {
            writeEvent(res, event, payload);
        }
    };

    const initialLogs = Object.entries(agentNames).map(([role, name]) =>
        makeLog(role, name, "thought", "Menunggu proses agent.")
    );

    send("message", {
        type: "state_update",
        states: makeAgentStates([], null)
    });

    initialLogs.forEach((log) => {
        send("message", {
            type: "log",
            log
        });
    });

    try {
        const latest = {
            incident,
            triageResult: {},
            policyResult: {},
            optimizerResult: {},
            criticResult: {},
            attempt: 0,
            flagged: false,
            decision: null,
            logs: []
        };

        try {
            for await (const chunk of await incidentGraph.stream(
                {
                    incident,
                    attempt: 0,
                    logs: []
                },
                {
                    streamMode: "updates"
                }
            )) {
                for (const [nodeName, update] of Object.entries(chunk)) {
                    console.log(`[GRAPH] ${nodeName} completed`);

                    Object.assign(latest, update);

                    if (update.logs) {
                        latest.logs = latest.logs.concat(update.logs);

                        update.logs.forEach((log) => {
                            send("message", {
                                type: "log",
                                log
                            });
                        });
                    }

                    const role =
                        nodeName === "finalize"
                            ? "critic"
                            : nodeName;

                    send("message", {
                        type: "state_update",
                        states: makeAgentStates(
                            latest.logs,
                            null,
                            latest.flagged
                        )
                    });

                    send("message", {
                        type: "agent_progress",
                        agent: role,
                        node: nodeName,
                        status: "completed"
                    });
                }
            }
        } catch (error) {
            console.error("[GRAPH ERROR]", error);

            if (process.env.DEMO_MODE !== "true") {
                throw error;
            }

            const demo = await demoDecision(incident);
            latest.decision = demo.decision;
            latest.flagged = false;
            latest.logs = demo.logs;
        }

        if (
            process.env.DEMO_MODE === "true" &&
            !latest.decision
        ) {
            const demo = await demoDecision(incident);
            latest.decision = demo.decision;
            latest.logs = demo.logs;
        }

        const flagged = Boolean(latest.flagged);

        send("message", {
            type: "state_update",
            states: makeAgentStates(
                latest.logs,
                null,
                flagged
            )
        });

        send("message", {
            type: "decision_ready",
            decision: latest.decision
        });

        await saveIncidentResult(id, {
            status: flagged ? "flagged" : "awaiting_approval",
            decision: latest.decision,
        });

    } catch (err) {
        console.error("[PIPELINE ERROR]", err);

        const log = makeLog(
            "critic",
            "System",
            "thought",
            `Pipeline gagal: ${err.message}`,
            { error: true }
        );

        send("message", {
            type: "log",
            log
        });

        send("message", {
            type: "error",
            error: "Pipeline gagal. Coba lagi atau aktifkan DEMO_MODE."
        });

        try {
            await saveIncidentResult(id, { status: "failed", decision: null });
        } catch (saveError) {
            console.error("[DB] Gagal menyimpan status failed:", saveError);
        }

    } finally {
        if (!disconnected) {
            res.end();
        }
    }
}
