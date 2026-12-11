import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "project-condition-media";
const READ_SECONDS = 60 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STORAGE_PREFIX = "/storage/v1/object/";
const STORAGE_ROUTE = /^(?:(?:public|sign|authenticated)\/)?project-condition-media\/(.+)$/;
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

const url = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !serviceRoleKey) throw new Error("Missing Supabase function environment.");
const projectOrigin = new URL(url).origin;
const supabase = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type MediaRow = { id: string; mediaType: string; filePath: string };

function failure(status: number, message: string) {
  return Response.json({ success: false, message }, { status, headers });
}

async function loadReviewMedia(reviewId: string, token: string): Promise<MediaRow[] | Response> {
  const { data, error } = await supabase.rpc("mobile_get_job_history_detail", {
    p_review_id: reviewId,
    p_token: token,
  });
  if (/invalid or expired mobile session|session has expired/i.test(error?.message ?? "")) {
    return failure(401, "Your session has expired. Please log in again.");
  }
  if (error?.code === "PGRST202" || error?.code === "42883") {
    return failure(503, "Completed job access is unavailable. Please try again later.");
  }
  const job = data?.data?.job;
  if (error || data?.success !== true || job?.reviewId !== reviewId) {
    return failure(403, "You cannot view property condition media for this completed job.");
  }
  if (typeof job.projectId !== "string" || !UUID.test(job.projectId)) {
    return failure(503, "The completed job's project is unavailable.");
  }

  // Property condition media belongs to the project recorded on the authorized review.
  const { data: media, error: mediaError } = await supabase.from("project_media")
    .select("id,mediaType:media_type,filePath:file_path")
    .eq("project_id", job.projectId)
    .order("uploaded_at", { ascending: true })
    .order("id", { ascending: true });
  if (mediaError || !Array.isArray(media)) {
    return failure(503, "Unable to load property condition. Please try again.");
  }
  return media;
}

async function loadAssignedMedia(projectId: string, token: string): Promise<MediaRow[] | Response> {
  const { data, error } = await supabase.rpc("mobile_get_project_condition", {
    p_project_id: projectId,
    p_token: token,
  });
  if (/invalid or expired mobile session/i.test(error?.message ?? "")) {
    return failure(401, "Your session has expired. Please log in again.");
  }
  if (/not assigned to this project/i.test(error?.message ?? "")) {
    return failure(403, "You are not assigned to this project.");
  }
  if (error || data?.success !== true || !Array.isArray(data.data?.media)) {
    return failure(503, "Unable to load property condition. Please try again.");
  }
  return data.data.media;
}

function mediaLocation(value: string) {
  const filePath = value.trim();
  if (/^data:image\//i.test(filePath)) return { filePath };

  try {
    const parsed = /^https?:\/\//i.test(filePath) ? new URL(filePath) : null;
    if (parsed && (parsed.origin !== projectOrigin || !parsed.pathname.startsWith(STORAGE_PREFIX))) {
      return { filePath };
    }

    // Public and expired signed URLs are stored as references to private objects.
    const pathname = parsed?.pathname ?? filePath;
    const objectPath = pathname.startsWith(STORAGE_PREFIX)
      ? decodeURIComponent(pathname.slice(STORAGE_PREFIX.length).match(STORAGE_ROUTE)?.[1] ?? "")
      : pathname.replace(/^project-condition-media\//, "");
    if (!objectPath || objectPath.includes(":") || objectPath.includes("\\") ||
      objectPath.split("/").some(segment => !segment || segment === "." || segment === "..")) {
      return null;
    }

    return { objectPath };
  } catch {
    return null;
  }
}

export async function handlePropertyCondition(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return failure(405, "Method not allowed.");

  const body = await request.json().catch(() => null);
  if (typeof body?.token !== "string" || !body.token.trim()) {
    return failure(401, "Your session has expired. Please log in again.");
  }
  const { projectId, reviewId, token } = body;
  if (reviewId !== undefined && (projectId !== undefined || typeof reviewId !== "string" || !UUID.test(reviewId))) {
    return failure(400, "Completed job information is invalid.");
  }
  if (reviewId === undefined && (typeof projectId !== "string" || !UUID.test(projectId))) {
    return failure(400, "Project information is invalid.");
  }

  try {
    const rows = reviewId === undefined
      ? await loadAssignedMedia(projectId, token)
      : await loadReviewMedia(reviewId.toLowerCase(), token);
    if (rows instanceof Response) return rows;

    const entries = rows.map(row => ({
      id: row.id,
      mediaType: row.mediaType,
      location: typeof row.filePath === "string" ? mediaLocation(row.filePath) : null,
    }));
    const paths = [...new Set(entries.flatMap(({ location }) => location?.objectPath ? [location.objectPath] : []))];
    const expiresAt = Date.now() + READ_SECONDS * 1000;
    const urls = new Map<string, string>();
    if (paths.length) {
      const { data: signed, error: signingError } = await supabase.storage.from(BUCKET).createSignedUrls(paths, READ_SECONDS);
      if (signingError || !signed) return failure(503, "Unable to create property condition media links. Please try again.");
      for (const entry of signed) {
        if (entry.path && entry.signedUrl) urls.set(entry.path, entry.signedUrl);
      }
    }

    const media = entries.flatMap(({ id, mediaType, location }) => {
      if (location?.filePath) return [{ id, mediaType, filePath: location.filePath }];
      const filePath = location?.objectPath && urls.get(location.objectPath);
      return filePath ? [{ id, mediaType, filePath, expiresAt }] : [];
    });
    return Response.json({ success: true, data: { media } }, { headers });
  } catch {
    return failure(503, "Unable to load property condition. Please try again.");
  }
}

Deno.serve(handlePropertyCondition);
