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

async function callInspectionFunction<T>(payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(FUNCTION_NAME, {
    body: {
      ...payload,
      token: await requireToken(),
    },
  });

  if (error) {
    const message = error.message || "Unable to complete the inspection request.";

    if (/mobile session|session has expired/i.test(message)) {
      void clearCurrentSession();
    }

    throw new Error(message);
  }

  const response = data as FunctionResponse<T> | undefined;

  if (!response?.success) {
    throw new Error(response?.message ?? "Unable to complete the inspection request.");
  }

  if (response.data === undefined) {
    throw new Error("Inspection service did not return the requested data.");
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
  const ticket = await createUploadTicket(reviewId, inspectionType, file);
  const response = await fetch(file.uri);
  const blob = await response.blob();

  const { error } = await supabase.storage
    .from(ticket.bucket || BUCKET_NAME)
    .uploadToSignedUrl(ticket.path, ticket.token, blob, {
      contentType: file.type,
      cacheControl: "3600",
    });

  if (error) {
    throw new Error("Unable to upload the selected photo.");
  }

  return finalizeUpload(reviewId, inspectionType, ticket, file);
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
