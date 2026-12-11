import { supabase } from "../lib/supabase";
import { getMobileSessionToken } from "../utils/currentUser";

const INLINE_PHOTO = /^data:image\/(?:jpeg|png|gif|webp|avif);base64,[A-Za-z0-9+/]+={0,2}$/i;

export type PropertyConditionMedia = {
  id: string;
  mediaType: "photo" | "video";
  filePath: string;
  expiresAt?: number;
};

export type PropertyConditionData = {
  media: PropertyConditionMedia[];
};

type MediaResponse = {
  success?: boolean;
  message?: string;
  data?: { media?: unknown[] };
};

function normalizeMediaType(rawType: string, filePath: string): PropertyConditionMedia["mediaType"] | null {
  const kind = rawType.trim().toLowerCase();
  const path = filePath.split(/[?#]/, 1)[0];

  if (kind.includes("video") || /\.(mp4|mov|m4v|webm|3gp|3gpp|avi|mkv)$/i.test(path)) return "video";
  if (/photo|image/.test(kind) || /\.(jpg|jpeg|png|gif|webp|avif|heic|heif)$/i.test(path)) return "photo";
  return null;
}

export async function loadPropertyCondition(projectId: string): Promise<PropertyConditionData> {
  return fetchPropertyCondition({ projectId });
}

export async function loadHistoryPropertyCondition(reviewId: string): Promise<PropertyConditionData> {
  return fetchPropertyCondition({ reviewId });
}

async function fetchPropertyCondition(
  scope: { projectId: string } | { reviewId: string },
): Promise<PropertyConditionData> {
  const token = await getMobileSessionToken();
  if (!token) throw new Error("Your session has expired. Please log in again.");

  const { data, error } = await supabase.functions.invoke<MediaResponse>("mobile-property-condition", {
    body: { ...scope, token },
  });

  if (error) {
    const context = (error as { context?: Response }).context;
    const body = await context?.json?.().catch(() => null) as MediaResponse | null | undefined;
    throw new Error(body?.message || "Unable to load property condition. Please try again.");
  }

  if (!data?.success || !Array.isArray(data.data?.media)) {
    throw new Error(data?.message || "Unable to load property condition.");
  }

  const media: PropertyConditionMedia[] = [];
  for (const rawItem of data.data.media) {
    if (!rawItem || typeof rawItem !== "object") continue;

    const item = rawItem as Record<string, unknown>;
    const id = item.id;
    const rawMediaType = item.mediaType ?? item.media_type;
    const rawFilePath = item.filePath ?? item.file_path;
    const expiresAt = item.expiresAt;
    if (typeof id !== "string" || typeof rawMediaType !== "string" || typeof rawFilePath !== "string") continue;

    const filePath = rawFilePath.trim();
    const mediaType = normalizeMediaType(rawMediaType, filePath);
    if (!mediaType) continue;
    if (!/^https?:\/\//i.test(filePath) && !(mediaType === "photo" && INLINE_PHOTO.test(filePath))) continue;

    media.push({ id, mediaType, filePath, ...(typeof expiresAt === "number" ? { expiresAt } : {}) });
  }
  return { media };
}
