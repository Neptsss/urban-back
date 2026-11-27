
import { randomUUID } from "node:crypto";
import { incidentGraph } from "../graph/graph.js";
import { makeLog } from "../utils/logger.js";
import { demoDecision, demoStates } from "../utils/demo.js";
import { removeStoredImage } from "../services/imageStorage.js";

export const incidents = new Map();

const allowedStatusTransitions = {
    queued: ["processing"],
    processing: ["awaiting_approval", "flagged", "failed"],
    flagged: ["awaiting_approval", "approved", "rejected"],
    awaiting_approval: ["approved", "rejected"],
    completed: ["approved", "rejected"],
    approved: ["dispatched", "rejected"],
    dispatched: ["in_progress"],
    in_progress: ["resolved"],
    failed: ["queued"],
    rejected: ["queued"],
    resolved: ["queued"],
};

function setIncidentStatus(incident, status, { note = null, changedBy = "system" } = {}) {
    const fromStatus = incident.status;
    incident.status = status;
    incident.updatedAt = new Date().toISOString();
    if (status === "resolved") incident.resolvedAt = incident.updatedAt;
    else if (fromStatus === "resolved") incident.resolvedAt = null;
    incident.statusHistory ||= [];
    if (fromStatus !== status) {
        incident.statusHistory.push({
            fromStatus,
            toStatus: status,
            note,
            changedBy,
            createdAt: incident.updatedAt,
        });
    }
}

export async function createIncident(req, res) {
    const { description, location, latitude, longitude, imageUrl } = req.body || {};

    if (typeof description !== "string" || !description.trim()) {
        if (req.file) await removeStoredImage(`/uploads/${req.file.filename}`).catch(() => {});
        return res.status(400).json({
            error: "description wajib berupa string tidak kosong"
        });
    }

    const incident = {
        id: randomUUID(),
        description: description.trim(),
        location: location || null,
        latitude: latitude == null || latitude === "" ? undefined : Number(latitude),
        longitude: longitude == null || longitude === "" ? undefined : Number(longitude),
        imageUrl: req.file ? `/uploads/${req.file.filename}` : (imageUrl || undefined),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: "queued",
        decision: null,
        statusHistory: [{
            fromStatus: null,
            toStatus: "queued",
            note: "Laporan diterima.",
            changedBy: "system",
            createdAt: new Date().toISOString(),
        }],
    };

    incidents.set(incident.id, incident);

    return res.status(201).json({ incident });
}

export function getIncidents(req, res) {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
    const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
    const all = [...incidents.values()].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return res.json({ incidents: all.slice(offset, offset + limit), total: all.length, limit, offset });
}

export function getIncident(req, res) {
    const incident = incidents.get(req.params.id);
    if (!incident) return res.status(404).json({ error: "incident_id tidak ditemukan" });
    return res.json({ incident });
}

export function updateIncidentStatus(req, res) {
    const incident = incidents.get(req.params.id);
    if (!incident) return res.status(404).json({ error: "incident_id tidak ditemukan" });

    const { status, note, changedBy } = req.body || {};
    if (typeof status !== "string" || !Object.hasOwn(allowedStatusTransitions, status)) {
        return res.status(400).json({ error: "status tidak dikenal" });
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
    if (!allowedStatusTransitions[incident.status]?.includes(status)) {
        return res.status(409).json({
            error: `Perubahan status dari ${incident.status} ke ${status} tidak diizinkan.`,
        });
    }

    setIncidentStatus(incident, status, {
        note: note?.trim() || null,
        changedBy: changedBy?.trim() || "operator",
    });
    return res.json({ incident });
}

export async function updateIncident(req, res) {
    const incident = incidents.get(req.params.id);
    if (!incident) {
        if (req.file) await removeStoredImage(`/uploads/${req.file.filename}`).catch(() => {});
        return res.status(404).json({ error: "incident_id tidak ditemukan" });
    }

    const body = req.body || {};
    const updates = {};
    for (const key of ["description", "location", "latitude", "longitude", "imageUrl"]) {
        if (Object.hasOwn(body, key)) updates[key] = body[key];
    }
    if (req.file) updates.imageUrl = `/uploads/${req.file.filename}`;

    if (Object.hasOwn(updates, "description")) {
        if (typeof updates.description !== "string" || !updates.description.trim()) {
            if (req.file) await removeStoredImage(updates.imageUrl).catch(() => {});
            return res.status(400).json({ error: "description harus berupa string tidak kosong" });
        }
        updates.description = updates.description.trim();
    }
    for (const key of ["location", "imageUrl"]) {
        if (Object.hasOwn(updates, key) && updates[key] !== null && typeof updates[key] !== "string") {
            if (req.file) await removeStoredImage(`/uploads/${req.file.filename}`).catch(() => {});
            return res.status(400).json({ error: `${key} harus berupa string atau null` });
        }
    }
    for (const key of ["latitude", "longitude"]) {
        if (!Object.hasOwn(updates, key)) continue;
        if (updates[key] === "") updates[key] = null;
        if (updates[key] === null) continue;
        updates[key] = Number(updates[key]);
        const [min, max] = key === "latitude" ? [-90, 90] : [-180, 180];
        if (!Number.isFinite(updates[key]) || updates[key] < min || updates[key] > max) {
            if (req.file) await removeStoredImage(`/uploads/${req.file.filename}`).catch(() => {});
            return res.status(400).json({ error: `${key} di luar rentang yang valid` });
        }
    }
    if (!Object.keys(updates).length) {
        return res.status(400).json({ error: "Tidak ada field incident yang dapat diperbarui" });
    }

    const oldImage = incident.imageUrl;
    const oldStatus = incident.status;
    Object.assign(incident, updates, {
        status: "queued",
        decision: null,
        updatedAt: new Date().toISOString(),
    });
    if (oldStatus !== "queued") {
        incident.statusHistory ||= [];
        incident.statusHistory.push({
            fromStatus: oldStatus,
            toStatus: "queued",
            note: "Detail laporan berubah; keputusan perlu dianalisis ulang.",
            changedBy: "system",
            createdAt: incident.updatedAt,
        });
    }
    if (oldImage && oldImage !== incident.imageUrl) await removeStoredImage(oldImage);
    return res.json({ incident });
}

export async function deleteIncident(req, res) {
    const incident = incidents.get(req.params.id);
    if (!incident) return res.status(404).json({ error: "incident_id tidak ditemukan" });
    incidents.delete(req.params.id);
    await removeStoredImage(incident.imageUrl);
    return res.status(204).end();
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
    const incident = incidents.get(id);

    if (!incident) {
        return res.status(404).json({
            error: "incident_id tidak ditemukan"
        });
    }

    setIncidentStatus(incident, "processing");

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

        setIncidentStatus(incident, flagged ? "flagged" : "awaiting_approval");
        incident.decision = latest.decision;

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

        setIncidentStatus(incident, "failed");

    } finally {
        if (!disconnected) {
            res.end();
        }
    }
}
