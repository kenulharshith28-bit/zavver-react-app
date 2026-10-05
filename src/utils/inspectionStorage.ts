import AsyncStorage from "@react-native-async-storage/async-storage";

import type { InspectionType } from "../types/inspection";

export type InspectionSummary = {
  photoCount: number;
  hasRemarks: boolean;
};

function keyFor(jobId: string, type: InspectionType) {
  return `zavver_inspection_summary:${jobId}:${type}`;
}

export async function saveInspectionSummary(
  jobId: string,
  type: InspectionType,
  summary: InspectionSummary,
) {
  await AsyncStorage.setItem(keyFor(jobId, type), JSON.stringify(summary));
}

export async function getInspectionSummary(
  jobId: string,
  type: InspectionType,
): Promise<InspectionSummary | null> {
  const saved = await AsyncStorage.getItem(keyFor(jobId, type));

  if (!saved) {
    return null;
  }

  try {
    return JSON.parse(saved) as InspectionSummary;
  } catch {
    return null;
  }
}
