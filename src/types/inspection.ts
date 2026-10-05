export type InspectionType =
  | "pre"
  | "post";

export type InspectionMedia = {
  id: string;
  jobReviewId: string;
  inspectionType: InspectionType;
  uploadedBy: string | null;
  storageBucket: string;
  storagePath: string;
  originalFileName: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  createdAt: string;
  url: string;
};

export type InspectionData = {
  remarks: string;
  photos: InspectionMedia[];
};

export type InspectionUploadTicket = {
  bucket: string;
  path: string;
  token: string;
};

export type InspectionPendingPhoto = {
  id: string;
  file: File;
  name: string;
  previewUrl: string;
};
