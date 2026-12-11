import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Image, Pressable, Text, TextInput, View } from "react-native";

import {
  Card,
  ErrorState,
  LoadingState,
  ZevversScreen,
} from "../../../../src/components/ZevversChrome";
import { MediaGalleryModal } from "../../../../src/components/MediaGalleryModal";
import {
  deleteInspectionPhoto,
  loadInspection,
  saveInspectionRemarks,
  uploadInspectionPhoto,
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
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);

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
        reviewId: reviewId ?? "",
      },
    }),
    [
      jobId,
      occurrenceId,
      reviewId,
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

  async function uploadSelectedImages(
    selectedImages: ImagePicker.ImagePickerAsset[],
  ) {
    if (!reviewId) {
      Alert.alert(
        "Error",
        "Job review ID not found.",
      );
      return;
    }

    const remainingSlots =
      MAX_PHOTOS -
      existingPhotos.length;

    if (remainingSlots <= 0) {
      Alert.alert(
        "Photo limit reached",
        `You can upload up to ${MAX_PHOTOS} inspection photos.`,
      );
      return;
    }

    const imagesToUpload =
      selectedImages.slice(
        0,
        remainingSlots,
      );

    if (
      selectedImages.length >
      remainingSlots
    ) {
      Alert.alert(
        "Photo limit",
        `Only ${remainingSlots} more ${remainingSlots === 1 ? "photo can" : "photos can"} be uploaded.`,
      );
    }

    try {
      setUploading(true);
      setError("");

      const uploadedPhotos:
        InspectionMedia[] = [];

      for (const image of imagesToUpload) {
        const uploaded =
          await uploadInspectionPhoto(
            reviewId,
            inspectionType,
            {
              uri:
                image.uri,
              name:
                image.fileName ||
                `inspection-${Date.now()}.jpg`,
              type:
                image.mimeType ||
                "image/jpeg",
              size:
                image.fileSize,
            },
          );

        uploadedPhotos.push(
          uploaded,
        );
      }

      setExistingPhotos(
        (previous) => [
          ...previous,
          ...uploadedPhotos,
        ],
      );

      Alert.alert(
        "Success",
        uploadedPhotos.length === 1
          ? "Photo uploaded successfully!"
          : "Inspection photos uploaded successfully!",
      );
    } catch (caught) {
      console.error(
        "Image upload error:",
        caught,
      );

      Alert.alert(
        "Upload Failed",
        caught instanceof Error
          ? caught.message
          : "Unable to upload image.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleAddPhoto() {
    const permission =
      await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permission.granted) {
      Alert.alert(
        "Permission Required",
        "Please allow access to your photo library.",
      );
      return;
    }

    const remainingSlots =
      MAX_PHOTOS -
      existingPhotos.length;

    const result =
      await ImagePicker.launchImageLibraryAsync({
        mediaTypes: [
          "images",
        ],
        allowsMultipleSelection:
          true,
        selectionLimit:
          remainingSlots,
        quality:
          0.8,
      });

    if (result.canceled) {
      return;
    }

    await uploadSelectedImages(
      result.assets,
    );
  }

  async function handleTakePhoto() {
    const permission =
      await ImagePicker.requestCameraPermissionsAsync();

    if (!permission.granted) {
      Alert.alert(
        "Permission Required",
        "Please allow access to the camera.",
      );
      return;
    }

    const result =
      await ImagePicker.launchCameraAsync({
        mediaTypes: [
          "images",
        ],
        quality:
          0.8,
      });

    if (result.canceled) {
      return;
    }

    await uploadSelectedImages([
      result.assets[0],
    ]);
  }

  function showPhotoSourceOptions() {
    Alert.alert(
      "Add Photo",
      "Choose a photo source.",
      [
        {
          text:
            "Take Photo",
          onPress:
            () => void handleTakePhoto(),
        },
        {
          text:
            "Choose from Gallery",
          onPress:
            () => void handleAddPhoto(),
        },
        {
          text:
            "Cancel",
          style:
            "cancel",
        },
      ],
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
                  disabled={saving || uploading}
                  onPress={showPhotoSourceOptions}
                  style={[styles.photoTile, styles.addTile]}
                >
                  <Ionicons color={colors.navy} name="add" size={23} />
                  <Text style={styles.addText}>Add Photo</Text>
                </Pressable>
              ) : null}
              {existingPhotos.map((photo, index) => (
                <Pressable
                  key={photo.id}
                  accessibilityLabel={`Open inspection photo ${index + 1}`}
                  accessibilityRole="button"
                  onPress={() => setGalleryIndex(index)}
                  style={styles.photoTile}
                >
                  <Image source={{ uri: photo.url }} style={styles.photo} />
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving || uploading}
                    onPress={(event) => { event.stopPropagation(); removePhoto(photo.id); }}
                    style={styles.deletePhoto}
                  >
                    <Ionicons color={colors.surface} name="close" size={13} />
                  </Pressable>
                  <Text numberOfLines={1} style={styles.photoName}>
                    {photo.originalFileName ?? "Inspection photo"}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.photoActions}>
              <Pressable
                accessibilityRole="button"
                disabled={saving || uploading || existingPhotos.length >= MAX_PHOTOS}
                onPress={() => void handleTakePhoto()}
                style={styles.photoAction}
              >
                <Ionicons color={colors.surface} name="camera-outline" size={16} />
                <Text style={styles.photoActionText}>Take Photo</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={saving || uploading || existingPhotos.length >= MAX_PHOTOS}
                onPress={() => void handleAddPhoto()}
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
          disabled={loading || saving || uploading || !reviewId}
          onPress={() => void handleSave()}
          style={[
            styles.saveButton,
            (loading || saving || uploading || !reviewId) && styles.saveButtonDisabled,
          ]}
        >
          <Ionicons color={colors.surface} name="save-outline" size={17} />
          <Text style={styles.saveText}>{saving ? "SAVING..." : uploading ? "UPLOADING..." : "SAVE"}</Text>
        </Pressable>
      </Card>

      <MediaGalleryModal
        index={galleryIndex}
        items={existingPhotos.map((photo, index) => ({
          id: photo.id,
          mediaType: "photo" as const,
          uri: photo.url,
          title: photo.originalFileName ?? `Inspection photo ${index + 1}`,
        }))}
        onClose={() => setGalleryIndex(null)}
        onIndexChange={setGalleryIndex}
        title={`${title} Photos`}
      />
    </ZevversScreen>
  );
}
