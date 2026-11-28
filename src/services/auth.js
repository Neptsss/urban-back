import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHmac } from "node:crypto";
import { promisify } from "node:util";
import { pool } from "./database.js";

const scrypt = promisify(scryptCallback);
const roles = new Set(["petugas", "warga"]);
const tokenLifetimeSeconds = 60 * 60 * 8;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

async function verifyPassword(password, encoded) {
  const [saltHex, hashHex] = (encoded || "").split(":");
  if (!/^[a-f0-9]{32}$/.test(saltHex || "") || !/^[a-f0-9]{128}$/.test(hashHex || "")) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(expected, actual);
}

function secret() {
  const value = process.env.AUTH_JWT_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_JWT_SECRET wajib diisi minimal 32 karakter");
  return value;
}

export function validateAuthConfig() {
  secret();
}

function sign(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const input = `${header}.${body}`;
  const signature = createHmac("sha256", secret()).update(input).digest("base64url");
  return `${input}.${signature}`;
}

export function verifyToken(token) {
  try {
    const [header, body, signature] = token.split(".");
    if (!header || !body || !signature) return null;
    const input = `${header}.${body}`;
    const expected = createHmac("sha256", secret()).update(input).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function createUser({ email, name, password, role }) {
  if (!roles.has(role)) throw new Error("Role harus petugas atau warga");
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);
  const { rows } = await pool.query(
    "INSERT INTO users (id, email, name, password_hash, role) VALUES ($1, $2, $3, $4, $5) RETURNING id, email, name, role, created_at",
    [randomUUID(), normalizedEmail, name.trim(), passwordHash, role],
  );
  return rows[0];
}

export async function login(email, password) {
  const { rows } = await pool.query("SELECT id, email, name, role, password_hash FROM users WHERE email = $1", [email.trim().toLowerCase()]);
  const user = rows[0];
  if (!user || !(await verifyPassword(password, user.password_hash))) return null;
  const now = Math.floor(Date.now() / 1000);
  const token = sign({ sub: user.id, email: user.email, role: user.role, iat: now, exp: now + tokenLifetimeSeconds });
  return { token, expiresIn: tokenLifetimeSeconds, user: { id: user.id, email: user.email, name: user.name, role: user.role } };
}

export async function createBootstrapPetugas() {
  const email = process.env.PETUGAS_EMAIL?.trim().toLowerCase();
  const password = process.env.PETUGAS_PASSWORD;
  if (!email && !password) return;
  if (!email || !password || password.length < 12) throw new Error("PETUGAS_EMAIL dan PETUGAS_PASSWORD minimal 12 karakter harus diatur bersama");
  const { rowCount } = await pool.query("SELECT 1 FROM users WHERE role = 'petugas' LIMIT 1");
  if (rowCount) return;
  try {
    await createUser({ email, name: process.env.PETUGAS_NAME || "Petugas", password, role: "petugas" });
    console.log("Akun petugas awal berhasil dibuat.");
  } catch (error) {
    if (error.code !== "23505") throw error;
  }
}

export async function createBootstrapWarga() {
  const email = process.env.WARGA_EMAIL?.trim().toLowerCase();
  const password = process.env.WARGA_PASSWORD;
  if (!email && !password) return;
  if (!email || !password || password.length < 12) throw new Error("WARGA_EMAIL dan WARGA_PASSWORD minimal 12 karakter harus diatur bersama");
  const { rowCount } = await pool.query("SELECT 1 FROM users WHERE email = $1 LIMIT 1", [email]);
  if (rowCount) return;
  try {
    await createUser({ email, name: process.env.WARGA_NAME || "Warga", password, role: "warga" });
    console.log("Akun warga awal berhasil dibuat.");
  } catch (error) {
    if (error.code !== "23505") throw error;
  }
}

export { roles };
