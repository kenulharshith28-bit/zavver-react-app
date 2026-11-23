import { supabase } from "../lib/supabase";
import { getMobileSessionToken } from "../utils/currentUser";

export type PropertyConditionMedia = {
  id: string;
  mediaType: "photo" | "video";
  filePath: string;
};

export type PropertyConditionData = {
  media: PropertyConditionMedia[];
};

type RpcResponse = {
  success?: boolean;
  message?: string;
  data?: {
    media?: unknown[];
  };
};

export async function loadPropertyCondition(projectId: string): Promise<PropertyConditionData> {
  const token = await getMobileSessionToken();
  if (!token) {
    throw new Error("Your session has expired. Please log in again.");
  }

  const { data, error } = await supabase.rpc("mobile_get_project_condition", {
    p_project_id: projectId,
    p_token: token,
  });

  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") {
      throw new Error("Property condition requires the latest Supabase migration.");
    }
    throw new Error(error.message || "Unable to load property condition.");
  }

  const response = data as RpcResponse | null;
  if (!response?.success || !response.data) {
    throw new Error(response?.message || "Unable to load property condition.");
  }

  if (!Array.isArray(response.data.media)) throw new Error("Unable to load property condition.");

  const media: PropertyConditionMedia[] = [];
  for (const item of response.data.media) {
    if (!item || typeof item !== "object") continue;
    const { id, mediaType, filePath } = item as Record<string, unknown>;
    if (typeof id !== "string" || typeof mediaType !== "string" || typeof filePath !== "string") continue;
    const kind = mediaType.trim().toLowerCase();
    const url = filePath.trim();
    if (!/^https?:\/\//i.test(url)) continue;
    if (kind === "photo" || kind === "image" || kind.startsWith("image/")) {
      media.push({ id, mediaType: "photo", filePath: url });
    } else if (kind === "video" || kind.startsWith("video/")) {
      media.push({ id, mediaType: "video", filePath: url });
    }
  }

  return { media };
}
