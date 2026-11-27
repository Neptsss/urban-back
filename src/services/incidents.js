import { pool } from "./database.js";

const columns = `
  id, description, location, latitude, longitude, image_url AS "imageUrl",
  status, decision, created_at AS "createdAt", updated_at AS "updatedAt"
`;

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
  const { rows } = await pool.query(
    `UPDATE incidents
     SET status = $2, decision = COALESCE($3::jsonb, decision), updated_at = NOW()
     WHERE id = $1 RETURNING ${columns}`,
    [id, status, decision == null ? null : JSON.stringify(decision)],
  );
  return rows[0] || null;
}

export async function removeIncident(id) {
  const { rowCount } = await pool.query(
    "DELETE FROM incidents WHERE id = $1", [id],
  );
  return rowCount > 0;
}
