import { createUser, login } from "../services/auth.js";

export async function loginUser(req, res) {
  const { email, password } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    return res.status(400).json({ error: "email dan password wajib diisi." });
  }
  try {
    const result = await login(email, password);
    if (!result) return res.status(401).json({ error: "Email atau password salah." });
    return res.json(result);
  } catch (error) {
    console.error("[AUTH] Login gagal:", error.message);
    return res.status(500).json({ error: "Login gagal." });
  }
}

export async function createUserAccount(req, res) {
  const { email, name, password, role } = req.body || {};
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof name !== "string" || !name.trim() || name.trim().length > 120 ||
      typeof password !== "string" || password.length < 12 || password.length > 256 ||
      !["petugas", "warga"].includes(role)) {
    return res.status(400).json({ error: "email, name, password (minimal 12 karakter), atau role tidak valid." });
  }
  try {
    const user = await createUser({ email, name, password, role });
    return res.status(201).json({ user });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "Email sudah terdaftar." });
    console.error("[AUTH] Pembuatan pengguna gagal:", error.message);
    return res.status(500).json({ error: "Gagal membuat pengguna." });
  }
}

export async function registerUser(req, res) {
  const { email, name, password, role } = req.body || {};
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof name !== "string" || !name.trim() || name.trim().length > 120 ||
      typeof password !== "string" || password.length < 12 || password.length > 256 ||
      !["petugas", "warga"].includes(role)) {
    return res.status(400).json({ error: "email, name, password (minimal 12 karakter), atau role tidak valid." });
  }
  try {
    await createUser({ email, name, password, role });
    const session = await login(email, password);
    return res.status(201).json(session);
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "Email sudah terdaftar." });
    console.error("[AUTH] Registrasi gagal:", error.message);
    return res.status(500).json({ error: "Registrasi gagal." });
  }
}

export function currentUser(req, res) {
  return res.json({ user: req.user });
}
