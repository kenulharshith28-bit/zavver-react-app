import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "job-inspections";
const READ_SECONDS = 60 * 60;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type MediaRow = {
  id: string;
  job_review_id: string;
  inspection_type: "pre" | "post";
  uploaded_by: string | null;
  storage_bucket: string;
  storage_path: string;
  original_file_name: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  created_at: string;
};

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function json(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: corsHeaders });
}

const url = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !serviceRoleKey) throw new Error("Missing Supabase function environment.");
const supabase = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export async function handleHistoryInspection(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json(405, { success: false, message: "Method not allowed." });

  try {
    let body;
    try { body = await request.json(); }
    catch { throw new HttpError(400, "Inspection request is invalid."); }
    if (!body || typeof body !== "object" || body.action !== "list") {
      throw new HttpError(400, "Only reading completed inspection photos is supported.");
    }
    const { token, reviewId, inspectionType } = body;
    if (typeof token !== "string" || !token.trim()) {
      throw new HttpError(401, "Your session has expired. Please login again.");
    }
    if (typeof reviewId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reviewId)) {
      throw new HttpError(400, "Job review information is invalid.");
    }
    if (inspectionType !== "pre" && inspectionType !== "post") {
      throw new HttpError(400, "Inspection type is invalid.");
    }

    // Authenticate and authorize the exact historical review before querying
    // media or issuing any signed URL. Current team assignments are irrelevant.
    const { data: detail, error: accessError } = await supabase.rpc("mobile_get_job_history_detail", {
      p_review_id: reviewId, p_token: token,
    });
    if (accessError) {
      if (/invalid or expired mobile session|session has expired/i.test(accessError.message)) {
        throw new HttpError(401, "Your session has expired. Please login again.");
      }
      if (accessError.code === "PGRST202" || accessError.code === "42883") {
        throw new HttpError(503, "Completed inspection access is unavailable. Please try again later.");
      }
      throw new HttpError(403, "You cannot view inspections for this completed job.");
    }
    const job = detail?.data?.job;
    if (detail?.success !== true || job?.reviewId !== reviewId) {
      throw new HttpError(403, "You cannot view inspections for this completed job.");
    }

    const { data: bucket, error: bucketError } = await supabase.storage.getBucket(BUCKET);
    if (bucketError || !bucket || bucket.public !== false) {
      throw new HttpError(500, "Private inspection storage is unavailable.");
    }
    const { data: rows, error: mediaError } = await supabase.from("job_inspection_media")
      .select("id, job_review_id, inspection_type, uploaded_by, storage_bucket, storage_path, original_file_name, mime_type, file_size_bytes, created_at")
      .eq("job_review_id", reviewId)
      .eq("inspection_type", inspectionType)
      .order("created_at", { ascending: true });
    if (mediaError) throw new HttpError(500, "Unable to load saved inspection photos.");

    const photos = await Promise.all(((rows ?? []) as MediaRow[]).map(async row => {
      if (row.job_review_id !== reviewId || row.inspection_type !== inspectionType || row.storage_bucket !== BUCKET) {
        throw new HttpError(500, "Saved inspection photo information is invalid.");
      }
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(row.storage_path, READ_SECONDS);
      if (error || !data?.signedUrl) throw new HttpError(500, "Unable to create photo preview links.");
      return {
        id: row.id,
        jobReviewId: row.job_review_id,
        inspectionType: row.inspection_type,
        uploadedBy: row.uploaded_by,
        storageBucket: row.storage_bucket,
        storagePath: row.storage_path,
        originalFileName: row.original_file_name,
        mimeType: row.mime_type,
        fileSizeBytes: row.file_size_bytes,
        createdAt: row.created_at,
        url: data.signedUrl,
      };
    }));
    return json(200, {
      success: true,
      data: { remarks: (inspectionType === "pre" ? job.preRemarks : job.postRemarks) ?? "", photos },
    });
  } catch (error) {
    return json(error instanceof HttpError ? error.status : 500, {
      success: false,
      message: error instanceof HttpError ? error.message : "Unable to load completed inspection photos.",
    });
  }
}

Deno.serve(handleHistoryInspection);
