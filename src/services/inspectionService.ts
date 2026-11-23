import { decode } from "base64-arraybuffer";
import * as FileSystem from "expo-file-system/legacy";

import { supabase } from "../lib/supabase";
import { clearCurrentSession, getMobileSessionToken } from "../utils/currentUser";
import type {
  InspectionData,
  InspectionMedia,
  InspectionType,
  InspectionUploadTicket,
} from "../types/inspection";

const FUNCTION_NAME = "mobile-inspection-media";
const BUCKET_NAME = "job-inspections";

type FunctionResponse<T> = {
  success: boolean;
  message?: string;
  data?: T;
};

type NativeUploadFile = {
  uri: string;
  name: string;
  type: string;
  size?: number;
};

async function requireToken() {
  const token = await getMobileSessionToken();

  if (!token) {
    throw new Error("Your login session has expired. Please login again.");
  }

  return token;
}

async function callInspectionFunction<T>(
  payload: Record<string, unknown>,
  functionName = FUNCTION_NAME,
): Promise<T> {
  const action = String(payload.action ?? "unknown");

  console.log("[Inspection] Calling:", action);

  const { data, error } = await supabase.functions.invoke(functionName, {
    body: {
      ...payload,
      token: await requireToken(),
    },
  });

  if (error) {
    let message = error.message || "Inspection request failed.";

    const context = (error as { context?: unknown }).context as {
      status?: number;
      text?: () => Promise<string>;
      json?: () => Promise<unknown>;
    } | undefined;

    let responseBody = "";

    try {
      if (typeof context?.text === "function") {
        responseBody = await context.text();
      } else if (typeof context?.json === "function") {
        responseBody = JSON.stringify(await context.json());
      }
    } catch (readError) {
      console.warn("[Inspection] Could not read error response", readError);
    }

    try {
      const parsed = JSON.parse(responseBody);

      if (typeof parsed.message === "string") {
        message = parsed.message;
      } else if (typeof parsed.error === "string") {
        message = parsed.error;
      }
    } catch {
      if (responseBody) message = responseBody;
    }

    console.error("[INSPECTION REAL ERROR]", {
      action,
      status: context?.status,
      message,
      responseBody,
    });

    if (/mobile session|session has expired/i.test(message)) {
      await clearCurrentSession();
    }

    throw new Error(`${action} failed: ${message}`);
  }

  const response = data as FunctionResponse<T> | undefined;

  if (!response?.success) {
    throw new Error(
      `${action} failed: ${
        response?.message ??
        "Inspection request was unsuccessful."
      }`,
    );
  }

  if (response.data === undefined) {
    throw new Error("Inspection service returned no data.");
  }

  return response.data;
}

export async function loadInspection(
  reviewId: string,
  inspectionType: InspectionType,
): Promise<InspectionData> {
  return callInspectionFunction<InspectionData>({
    action: "list",
    reviewId,
    inspectionType,
  });
}

type InspectionSummary = { photoCount: number; remarks: string };
export type InspectionSummaries = Record<InspectionType, InspectionSummary | null>;

export async function loadInspectionSummaries(reviewId: string): Promise<InspectionSummaries> {
  const [pre, post] = await Promise.allSettled([
    loadInspection(reviewId, "pre"),
    loadInspection(reviewId, "post"),
  ]);
  const summarize = (result: PromiseSettledResult<InspectionData>) =>
    result.status === "fulfilled" && Array.isArray(result.value?.photos)
      ? { photoCount: result.value.photos.length, remarks: result.value.remarks }
      : null;
  return { pre: summarize(pre), post: summarize(post) };
}

/** Completed reviews use history access, independent of current project roles. */
export async function loadHistoryInspection(
  reviewId: string,
  inspectionType: InspectionType,
): Promise<InspectionData> {
  return callInspectionFunction<InspectionData>({
    action: "list",
    reviewId,
    inspectionType,
  }, "mobile-history-inspection");
}

async function createUploadTicket(
  reviewId: string,
  inspectionType: InspectionType,
  file: NativeUploadFile,
): Promise<InspectionUploadTicket> {
  return callInspectionFunction<InspectionUploadTicket>({
    action: "create_upload",
    reviewId,
    inspectionType,
    fileName: file.name,
    mimeType: file.type,
    fileSizeBytes: file.size ?? null,
  });
}

async function finalizeUpload(
  reviewId: string,
  inspectionType: InspectionType,
  ticket: InspectionUploadTicket,
  file: NativeUploadFile,
): Promise<InspectionMedia> {
  return callInspectionFunction<InspectionMedia>({
    action: "finalize_upload",
    reviewId,
    inspectionType,
    storagePath: ticket.path,
    originalFileName: file.name,
    mimeType: file.type,
    fileSizeBytes: file.size ?? null,
  });
}

export async function uploadInspectionPhoto(
  reviewId: string,
  inspectionType: InspectionType,
  file: NativeUploadFile,
): Promise<InspectionMedia> {
  try {
    console.log("Starting image upload...");

    if (!file.uri) {
      throw new Error("Image URI is missing.");
    }

    console.log("Selected image:", file.uri);

    const ticket = await createUploadTicket(reviewId, inspectionType, file);

    console.log("Upload ticket received:", {
      bucket: ticket.bucket,
      path: ticket.path,
    });

    const base64 = await FileSystem.readAsStringAsync(file.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    if (!base64) {
      throw new Error("Unable to read image.");
    }

    console.log("Image successfully converted.");

    const arrayBuffer = decode(base64);

    console.log("Image size:", arrayBuffer.byteLength);

    const bucket = ticket.bucket || BUCKET_NAME;

    const {
      data,
      error: uploadError,
    } = await supabase.storage
      .from(bucket)
      .uploadToSignedUrl(ticket.path, ticket.token, arrayBuffer, {
        contentType: file.type || "image/jpeg",
        cacheControl: "3600",
      });

    if (uploadError) {
      console.error("SUPABASE STORAGE UPLOAD ERROR:", {
        message: uploadError.message,
        statusCode:
          "statusCode" in uploadError
            ? uploadError.statusCode
            : undefined,
        bucket,
        path: ticket.path,
      });

      throw new Error(`Image upload failed: ${uploadError.message}`);
    }

    console.log("Image uploaded to Storage:", data);

    const savedMedia = await finalizeUpload(
      reviewId,
      inspectionType,
      ticket,
      file,
    );

    console.log("Image saved in database:", savedMedia);

    return savedMedia;
  } catch (error) {
    console.error("INSPECTION IMAGE UPLOAD FAILED:", error);

    throw error;
  }
}

export async function deleteInspectionPhoto(
  reviewId: string,
  inspectionType: InspectionType,
  mediaId: string,
): Promise<{ deletedId: string }> {
  return callInspectionFunction<{ deletedId: string }>({
    action: "delete",
    reviewId,
    inspectionType,
    mediaId,
  });
}

export async function saveInspectionRemarks(
  reviewId: string,
  inspectionType: InspectionType,
  remarks: string,
): Promise<{ remarks: string }> {
  return callInspectionFunction<{ remarks: string }>({
    action: "save_remarks",
    reviewId,
    inspectionType,
    remarks,
  });
}
