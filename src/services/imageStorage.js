import { mkdir, readFile, rm } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import multer from "multer";

export const uploadDirectory = path.resolve(process.cwd(), "storage", "uploads");
mkdirSync(uploadDirectory, { recursive: true });

const imageTypes = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => {
    mkdir(uploadDirectory, { recursive: true })
      .then(() => callback(null, uploadDirectory))
      .catch(callback);
  },
  filename: (_req, file, callback) => {
    callback(null, `${randomUUID()}${imageTypes[file.mimetype] || ".img"}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!imageTypes[file.mimetype]) {
      return callback(new Error("Format gambar harus JPEG, PNG, WEBP, atau GIF."));
    }
    callback(null, true);
  },
});

export function receiveIncidentImage(req, res, next) {
  upload.single("image")(req, res, (error) => {
    if (!error) return next();
    const message = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
      ? "Ukuran gambar maksimal 10 MB."
      : error.message;
    return res.status(400).json({ error: message });
  });
}

function storedFilename(imageUrl) {
  if (typeof imageUrl !== "string" || !imageUrl.startsWith("/uploads/")) return null;
  const filename = imageUrl.slice("/uploads/".length);
  return /^[0-9a-f-]+\.(?:jpg|png|webp|gif)$/i.test(filename) ? filename : null;
}

export async function removeStoredImage(imageUrl) {
  const filename = storedFilename(imageUrl);
  if (!filename) return;
  await rm(path.join(uploadDirectory, filename), { force: true });
}

export async function readStoredImageDataUrl(imageUrl) {
  const filename = storedFilename(imageUrl);
  if (!filename) throw new Error("Path gambar upload tidak valid.");
  const mimeType = Object.entries(imageTypes).find(([, ext]) => ext === path.extname(filename))?.[0];
  const bytes = await readFile(path.join(uploadDirectory, filename));
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) {
    throw new Error("Ukuran gambar harus lebih dari 0 dan maksimal 10 MB.");
  }
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}
