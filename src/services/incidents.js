import { pool } from "./database.js";

const columns = `
  id, description, location, latitude, longitude, image_url AS "imageUrl",
  status, decision, created_at AS "createdAt", updated_at AS "updatedAt",
  resolved_at AS "resolvedAt"
`;

const allowedStatusTransitions = {
  queued: ["processing"],
  processing: ["awaiting_approval", "flagged", "failed"],
  flagged: ["awaiting_approval", "approved", "rejected"],
  awaiting_approval: ["approved", "rejected"],
  completed: ["approved", "rejected"],
  approved: ["dispatched", "rejected"],
  dispatched: ["in_progress"],
  in_progress: ["resolved"],
  resolved: ["queued"],
  failed: ["queued"],
  rejected: ["queued"],
};

export async function insertIncident(incident) {
  const { rows } = await pool.query(
    `INSERT INTO incidents (id, description, location, latitude, longitude, image_url, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${columns}`,
    [incident.id, incident.description, incident.location, incident.latitude,
      incident.longitude, incident.imageUrl, incident.status],
  );
  return rows[0];
}

export async function findIncident(id) {
  const { rows } = await pool.query(
    `SELECT ${columns} FROM incidents WHERE id = $1`, [id],
  );
  return rows[0] || null;
}

export async function listIncidents(limit, offset) {
  const { rows } = await pool.query(
    `SELECT ${columns} FROM incidents ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return rows;
}

export async function updateIncident(id, updates) {
  const allowed = {
    description: "description",
    location: "location",
    latitude: "latitude",
    longitude: "longitude",
    imageUrl: "image_url",
  };
  const entries = Object.entries(updates).filter(([key]) => allowed[key]);
  if (!entries.length) return findIncident(id);

  const assignments = entries.map(([key], index) => `${allowed[key]} = $${index + 2}`);
  assignments.push("updated_at = NOW()");
  const values = entries.map(([, value]) => value);
  const { rows } = await pool.query(
    `UPDATE incidents SET ${assignments.join(", ")} WHERE id = $1 RETURNING ${columns}`,
    [id, ...values],
  );
  return rows[0] || null;
}

export async function saveIncidentResult(id, { status, decision }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT status FROM incidents WHERE id = $1 FOR UPDATE", [id]);
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const fromStatus = current.rows[0].status;
    const { rows } = await client.query(
      `UPDATE incidents
       SET status = $2, decision = COALESCE($3::jsonb, decision), updated_at = NOW()
       WHERE id = $1 RETURNING ${columns}`,
      [id, status, decision == null ? null : JSON.stringify(decision)],
    );
    if (fromStatus !== status) {
      await client.query(
        `INSERT INTO incident_status_history (incident_id, from_status, to_status, note, changed_by)
         VALUES ($1, $2, $3, $4, 'system')`,
        [id, fromStatus, status, `Status otomatis diperbarui oleh pipeline ke ${status}.`],
      );
    }
    await client.query("COMMIT");
    return rows[0] || null;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function updateIncidentStatus(id, { status, note, changedBy }) {
  if (!Object.hasOwn(allowedStatusTransitions, status)) {
    const error = new Error("Status tidak dikenal.");
    error.code = "INVALID_STATUS";
    throw error;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT status FROM incidents WHERE id = $1 FOR UPDATE", [id]);
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const fromStatus = current.rows[0].status;
    if (!allowedStatusTransitions[fromStatus]?.includes(status)) {
      const error = new Error(`Perubahan status dari ${fromStatus} ke ${status} tidak diizinkan.`);
      error.code = "INVALID_STATUS_TRANSITION";
      throw error;
    }
    const { rows } = await client.query(
      `UPDATE incidents
       SET status = $2::varchar(30),
           resolved_at = CASE WHEN $3::boolean THEN NOW() WHEN $4::boolean THEN NULL ELSE resolved_at END,
           updated_at = NOW()
       WHERE id = $1 RETURNING ${columns}`,
      [id, status, status === "resolved", fromStatus === "resolved"],
    );
    await client.query(
      `INSERT INTO incident_status_history (incident_id, from_status, to_status, note, changed_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, fromStatus, status, note || null, changedBy || "operator"],
    );
    await client.query("COMMIT");
    return rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getIncidentStatusHistory(id) {
  const { rows } = await pool.query(
    `SELECT id, from_status AS "fromStatus", to_status AS "toStatus", note,
            changed_by AS "changedBy", created_at AS "createdAt"
     FROM incident_status_history WHERE incident_id = $1 ORDER BY created_at ASC, id ASC`,
    [id],
  );
  return rows;
}

export async function removeIncident(id) {
  const { rowCount } = await pool.query(
    "DELETE FROM incidents WHERE id = $1", [id],
  );
  return rowCount > 0;
}
