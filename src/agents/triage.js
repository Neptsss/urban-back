import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { z } from "zod";
import { readStoredImageDataUrl } from "../services/imageStorage.js";
const schema = z.object({
  category: z.string(),
  detectedObjects: z.array(z.string()),
  severityScore: z.number().min(0).max(100),
  impactRiskScore: z.number().min(0).max(100),
  summary: z.string(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
});

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

async function toImageDataUrl(imageUrl) {
  if (typeof imageUrl !== "string" || !imageUrl.trim()) return undefined;

  if (imageUrl.startsWith("/uploads/")) {
    return readStoredImageDataUrl(imageUrl);
  }

  // LangChain's Gemini integration expects image_url to contain a data URL,
  // not a plain https URL.
  if (imageUrl.startsWith("data:")) {
    const match = imageUrl.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([\s\S]+)$/i);
    if (!match) throw new Error("imageUrl data URL harus berupa gambar base64 (JPEG, PNG, WEBP, atau GIF).");
    const bytes = Buffer.from(match[2], "base64");
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) {
      throw new Error("Ukuran gambar harus lebih dari 0 dan maksimal 10 MB.");
    }
    return `data:${match[1].toLowerCase()};base64,${bytes.toString("base64")}`;
  }

  let url;
  try {
    url = new URL(imageUrl);
  } catch {
    throw new Error("imageUrl harus berupa URL HTTPS atau data URL base64.");
  }
  if (url.protocol !== "https:") {
    throw new Error("imageUrl URL harus menggunakan HTTPS.");
  }

  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Gagal mengambil gambar dari imageUrl (HTTP ${response.status}).`);

  const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
    throw new Error("imageUrl harus mengarah ke gambar JPEG, PNG, WEBP, atau GIF.");
  }
  const declaredSize = Number(response.headers.get("content-length"));
  if (declaredSize > MAX_IMAGE_BYTES) throw new Error("Ukuran gambar maksimal 10 MB.");

  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) {
    throw new Error("Ukuran gambar harus lebih dari 0 dan maksimal 10 MB.");
  }
  return `data:${contentType};base64,${bytes.toString("base64")}`;
}

export async function runTriage(incident) {
  const model = new ChatGoogleGenerativeAI({
    model: "gemini-3.5-flash-lite",
    temperature: 0.2,
  }).withStructuredOutput(schema);
  const text = `Analisis laporan insiden perkotaan. Keluarkan kategori, objek, skor severity S (0-100), impact risk R (0-100), ringkasan, dan koordinat jika tersedia. Jangan mengarang koordinat.\nLaporan: ${incident.description}\nLokasi: ${incident.location || "tidak disebutkan"}\nKoordinat: ${incident.latitude ?? ""}, ${incident.longitude ?? ""}`;
  const content = [{ type: "text", text }];
  const imageDataUrl = await toImageDataUrl(incident.imageUrl);
  if (imageDataUrl) content.push({ type: "image_url", image_url: imageDataUrl });
  return model.invoke([{ role: "user", content }]);
}
