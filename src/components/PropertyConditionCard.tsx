import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useCallback, useMemo, useState, useEffect } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { MediaGalleryModal, type MediaGalleryItem } from "./MediaGalleryModal";
import {
  loadHistoryPropertyCondition,
  loadPropertyCondition,
  type PropertyConditionMedia,
} from "../services/propertyConditionService";
import { colors } from "../styles/zavverTheme";

const VIDEO_LINK_REFRESH_WINDOW = 5 * 60 * 1000;
const EMPTY_MEDIA: PropertyConditionMedia[] = [];

export function PropertyConditionCard({
  projectId,
  reviewId,
  remarks,
}: {
  remarks?: string | null;
} & ({ projectId: string; reviewId?: never } | { reviewId: string; projectId?: never })) {
  const loadMedia = useCallback(
    () => reviewId === undefined ? loadPropertyCondition(projectId) : loadHistoryPropertyCondition(reviewId),
    [projectId, reviewId],
  );
  const [result, setResult] = useState<{
    loadMedia: typeof loadMedia;
    media: PropertyConditionMedia[];
    error?: string;
  } | null>(null);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const current = result?.loadMedia === loadMedia ? result : null;
  const media = current?.media ?? EMPTY_MEDIA;
  const hasPropertyMedia = media.length > 0;
  const error = current?.error;
  const loading = !current;
  const galleryItems = useMemo<MediaGalleryItem[]>(
    () => media.map((item, index) => ({
      id: item.id,
      mediaType: item.mediaType,
      uri: item.filePath,
      title: item.mediaType === "video"
        ? `Property condition video ${index + 1}`
        : `Property condition photo ${index + 1}`,
      resolveVideoUri: item.mediaType === "video" ? () => {
        if (item.expiresAt === undefined || item.expiresAt - Date.now() > VIDEO_LINK_REFRESH_WINDOW) {
          return item.filePath;
        }
        return loadMedia().then(({ media: refreshed }) => {
          const video = refreshed.find(entry => entry.id === item.id && entry.mediaType === "video");
          if (!video) throw new Error("Property condition video is unavailable.");
          return video.filePath;
        });
      } : undefined,
    })),
    [media, loadMedia],
  );

  useEffect(() => {
    let active = true;

    void loadMedia()
      .then(({ media }) => { if (active) setResult({ loadMedia, media }); })
      .catch((caught: unknown) => {
        const message = caught instanceof Error ? caught.message : "Unable to load property condition.";
        if (active) setResult({ loadMedia, media: [], error: message });
      });

    return () => { active = false; };
  }, [loadMedia]);

  function hideFailedPhoto(item: PropertyConditionMedia) {
    setResult((previous) => {
      if (previous?.loadMedia !== loadMedia) return previous;
      const remaining = previous.media.filter(
        (entry) => entry.id !== item.id || entry.filePath !== item.filePath,
      );
      return remaining.length === previous.media.length ? previous : { ...previous, media: remaining };
    });
  }

  return (
    <>
      <View style={styles.card}>
        <View style={styles.head}>
          <View style={styles.iconWrap}>
            <Ionicons color="#243875" name="images-outline" size={24} />
          </View>
          <Text style={styles.title}>Property Condition</Text>
          {hasPropertyMedia ? <Text style={styles.count}>{media.length}</Text> : null}
        </View>

        {loading ? <Text style={styles.muted}>Loading property condition...</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}

        {hasPropertyMedia ? (
          <>
            <View style={styles.previewRow}>
              {media.slice(0, 3).map((item, index) =>
                item.mediaType === "photo" ? (
                  <Pressable
                    key={item.id}
                    accessibilityLabel={`Open property condition photo ${index + 1}`}
                    accessibilityRole="button"
                    onPress={() => setGalleryIndex(index)}
                    style={styles.previewItem}
                  >
                    <Image
                      source={{ uri: item.filePath }}
                      style={styles.previewImage}
                      onError={() => hideFailedPhoto(item)}
                    />
                  </Pressable>
                ) : (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Open property condition video ${index + 1}`}
                    onPress={() => setGalleryIndex(index)}
                    style={[styles.previewItem, styles.previewVideo]}
                  >
                    <View style={styles.previewPlay}>
                      <Ionicons color={colors.surface} name="play" size={20} />
                    </View>
                    <Text style={styles.previewVideoText}>Video</Text>
                  </Pressable>
                ),
              )}
            </View>
            <Pressable accessibilityRole="button" onPress={() => setGalleryIndex(0)} style={styles.viewButton}>
              <Text style={styles.viewButtonText}>View Property Condition</Text>
              <Ionicons color="#243875" name="chevron-forward" size={22} />
            </Pressable>
          </>
        ) : !loading && !error ? (
          <View style={styles.noPropertyMedia}>
            <Ionicons color="#8A97B5" name="images-outline" size={30} />
            <Text style={styles.noPropertyMediaTitle}>No image or video uploaded</Text>
          </View>
        ) : null}

        {remarks?.trim() ? (
          <View style={styles.remarksBox}>
            <Text style={styles.remarksLabel}>Property Condition Remarks</Text>
            <Text style={styles.remarksText}>{remarks}</Text>
          </View>
        ) : null}
      </View>

      <MediaGalleryModal
        index={galleryIndex}
        items={galleryItems}
        onClose={() => setGalleryIndex(null)}
        onIndexChange={setGalleryIndex}
        title="Property Condition"
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 17,
    borderWidth: 1,
    borderColor: "#dfe7f2",
    backgroundColor: colors.surface,
    padding: 14,
    gap: 12,
  },
  head: { flexDirection: "row", alignItems: "center", gap: 9 },
  iconWrap: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: "#eaf4ff",
  },
  title: { flex: 1, color: colors.dark, fontSize: 15, fontWeight: "900" },
  count: {
    minWidth: 27,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#eef4fb",
    color: colors.navy,
    fontSize: 9,
    fontWeight: "900",
    textAlign: "center",
  },
  muted: { color: colors.muted, fontSize: 9, lineHeight: 14 },
  error: { color: colors.danger, fontSize: 9, lineHeight: 14 },
  noPropertyMedia: {
    minHeight: 130,
    borderRadius: 18,
    backgroundColor: "#F4F7FC",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  noPropertyMediaTitle: {
    marginTop: 10,
    fontSize: 15,
    fontWeight: "700",
    color: "#243875",
  },
  previewRow: { flexDirection: "row", gap: 8 },
  previewItem: { flex: 1, height: 82, overflow: "hidden", borderRadius: 11 },
  previewImage: { width: "100%", height: "100%", backgroundColor: "#edf2f7" },
  previewVideo: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.navy,
  },
  previewPlay: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingLeft: 2,
  },
  previewVideoText: { color: colors.surface, fontSize: 8, fontWeight: "900", marginTop: 5 },
  viewButton: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 11,
    backgroundColor: "#f3f7fc",
    paddingHorizontal: 12,
  },
  viewButtonText: { color: colors.navy, fontSize: 10, fontWeight: "900" },
  remarksBox: { borderRadius: 11, backgroundColor: "#f4f7fb", padding: 12 },
  remarksLabel: { color: colors.navy, fontSize: 9, fontWeight: "900", marginBottom: 5 },
  remarksText: { color: colors.muted, fontSize: 10, lineHeight: 16 },
});
