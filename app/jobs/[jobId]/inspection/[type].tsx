import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Image, Pressable, Text, TextInput, View } from "react-native";

import {
  Card,
  ErrorState,
  LoadingState,
  ZevversScreen,
} from "../../../../src/components/ZevversChrome";
import {
  deleteInspectionPhoto,
  loadInspection,
  saveInspectionRemarks,
} from "../../../../src/services/inspectionService";
import { styles } from "../../../../src/styles/InspectionScreen.styles";
import { colors } from "../../../../src/styles/zavverTheme";
import type {
  InspectionMedia,
  InspectionType,
} from "../../../../src/types/inspection";
import { saveInspectionSummary } from "../../../../src/utils/inspectionStorage";

const MAX_PHOTOS = 10;

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default function InspectionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const jobId = firstParam(params.jobId);
  const occurrenceId = firstParam(params.occurrenceId);
  const reviewId = firstParam(params.reviewId) ?? firstParam(params.review);
  const rawType = firstParam(params.type);
  const inspectionType: InspectionType = rawType === "post" ? "post" : "pre";
  const [remarks, setRemarks] = useState("");
  const [existingPhotos, setExistingPhotos] = useState<InspectionMedia[]>([]);
  const [deletedPhotoIds, setDeletedPhotoIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const title = inspectionType === "post" ? "Post-Inspection" : "Pre-Inspection";
  const subtitle = inspectionType === "post"
    ? "CAPTURE AND RECORD THE COMPLETED SITE CONDITION"
    : "CAPTURE AND RECORD THE SITE CONDITION";

  const returnParams = useMemo(
    () => ({
      pathname: "/jobs/[jobId]/timesheet" as const,
      params: {
        jobId: jobId ?? "",
        occurrenceId: occurrenceId ?? "",
      },
    }),
    [
      jobId,
      occurrenceId,
    ],
  );

  useEffect(() => {
    let active = true;

    async function load() {
      if (!reviewId) {
        setError("Job review information is missing. Return to the Timesheet and open Inspection again.");
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError("");
        const result = await loadInspection(reviewId, inspectionType);
        if (active) {
          setRemarks(result.remarks ?? "");
          setExistingPhotos(result.photos ?? []);
          setDeletedPhotoIds([]);
        }
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error ? caught.message : "Unable to load inspection.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [
    reviewId,
    inspectionType,
  ]);

  function showNativePickerNotice() {
    Alert.alert(
      "Photo capture not connected yet",
      "Wire this button to expo-image-picker for native camera/gallery uploads. Existing secure photos and remarks still load and save.",
    );
  }

  function removePhoto(id: string) {
    setExistingPhotos((previous) => previous.filter((photo) => photo.id !== id));
    setDeletedPhotoIds((previous) => (previous.includes(id) ? previous : [...previous, id]));
  }

  async function handleSave() {
    if (!jobId || !reviewId) {
      setError("Job review information is missing.");
      return;
    }

    try {
      setSaving(true);
      setError("");

      for (const mediaId of deletedPhotoIds) {
        await deleteInspectionPhoto(reviewId, inspectionType, mediaId);
      }

      await saveInspectionRemarks(reviewId, inspectionType, remarks.trim());
      await saveInspectionSummary(jobId, inspectionType, {
        photoCount: existingPhotos.length,
        hasRemarks: remarks.trim().length > 0,
      });
      router.replace(returnParams);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save inspection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ZevversScreen
      onBack={() => router.replace(returnParams)}
      showBack
      subtitle={subtitle}
      title={title}
    >
      {error ? <ErrorState message={error} /> : null}

      <Card>
        <View style={styles.sectionTitle}>
          <View style={styles.titleLeft}>
            <View style={styles.titleIcon}>
              <Ionicons color={colors.navy} name="camera-outline" size={18} />
            </View>
            <Text style={styles.heading}>Photos</Text>
          </View>
          <Text style={styles.photoCount}>{existingPhotos.length} of {MAX_PHOTOS} photos</Text>
        </View>

        {loading ? <LoadingState label="Loading inspection..." /> : null}
        {!loading ? (
          <>
            <View style={styles.photoGrid}>
              {existingPhotos.length < MAX_PHOTOS ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={showNativePickerNotice}
                  style={[styles.photoTile, styles.addTile]}
                >
                  <Ionicons color={colors.navy} name="add" size={23} />
                  <Text style={styles.addText}>Add Photo</Text>
                </Pressable>
              ) : null}
              {existingPhotos.map((photo) => (
                <View key={photo.id} style={styles.photoTile}>
                  <Image source={{ uri: photo.url }} style={styles.photo} />
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving}
                    onPress={() => removePhoto(photo.id)}
                    style={styles.deletePhoto}
                  >
                    <Ionicons color={colors.surface} name="close" size={13} />
                  </Pressable>
                  <Text numberOfLines={1} style={styles.photoName}>
                    {photo.originalFileName ?? "Inspection photo"}
                  </Text>
                </View>
              ))}
            </View>
            <View style={styles.photoActions}>
              <Pressable
                accessibilityRole="button"
                disabled={saving || existingPhotos.length >= MAX_PHOTOS}
                onPress={showNativePickerNotice}
                style={styles.photoAction}
              >
                <Ionicons color={colors.surface} name="camera-outline" size={16} />
                <Text style={styles.photoActionText}>Take Photo</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={saving || existingPhotos.length >= MAX_PHOTOS}
                onPress={showNativePickerNotice}
                style={[styles.photoAction, styles.uploadAction]}
              >
                <Ionicons color={colors.navy} name="cloud-upload-outline" size={16} />
                <Text style={styles.uploadActionText}>Upload Photo</Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </Card>

      <Card>
        <View style={styles.sectionTitle}>
          <View style={styles.titleLeft}>
            <View style={styles.titleIcon}>
              <Ionicons color={colors.navy} name="document-text-outline" size={17} />
            </View>
            <Text style={styles.heading}>Remarks</Text>
          </View>
          <Text style={styles.optional}>Optional</Text>
        </View>
        <View style={styles.textAreaWrap}>
          <TextInput
            editable={!loading && !saving}
            maxLength={500}
            multiline
            onChangeText={setRemarks}
            placeholder={inspectionType === "post" ? "Enter post-inspection remarks..." : "Enter inspection remarks..."}
            placeholderTextColor="#97a4b8"
            style={styles.textArea}
            textAlignVertical="top"
            value={remarks}
          />
          <Text style={styles.counter}>{remarks.length}/500</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={loading || saving || !reviewId}
          onPress={() => void handleSave()}
          style={[
            styles.saveButton,
            (loading || saving || !reviewId) && styles.saveButtonDisabled,
          ]}
        >
          <Ionicons color={colors.surface} name="save-outline" size={17} />
          <Text style={styles.saveText}>{saving ? "SAVING..." : "SAVE"}</Text>
        </Pressable>
      </Card>
    </ZevversScreen>
  );
}
