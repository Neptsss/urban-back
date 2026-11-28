import { verifyToken } from "../services/auth.js";

export function authenticate(req, res, next) {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const payload = match && verifyToken(match[1]);
  if (!payload) return res.status(401).json({ error: "Token tidak ada, tidak valid, atau sudah kedaluwarsa." });
  req.user = { id: payload.sub, email: payload.email, role: payload.role };
  return next();
}

export function allowRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role)) return res.status(403).json({ error: "Role tidak memiliki izin untuk tindakan ini." });
    return next();
  };
}
