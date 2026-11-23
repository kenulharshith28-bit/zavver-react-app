import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useEffect, useState } from "react";
import {
  Alert,
  FlatList,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  loadPropertyCondition,
  type PropertyConditionMedia,
} from "../services/propertyConditionService";
import { colors } from "../styles/zavverTheme";

export function PropertyConditionCard({
  projectId,
  remarks,
}: {
  projectId: string;
  remarks: string | null | undefined;
}) {
  const [result, setResult] = useState<{
    projectId: string;
    media: PropertyConditionMedia[];
    error?: string;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const current = result?.projectId === projectId ? result : null;
  const media = current?.media ?? [];
  const hasPropertyMedia = media.length > 0;
  const error = current?.error;
  const loading = !current;

  useEffect(() => {
    let active = true;

    void loadPropertyCondition(projectId)
      .then(({ media }) => { if (active) setResult({ projectId, media }); })
      .catch((caught: unknown) => {
        const message = caught instanceof Error ? caught.message : "Unable to load property condition.";
        if (active) setResult({ projectId, media: [], error: message });
      });

    return () => { active = false; };
  }, [projectId]);

  async function openVideo(url: string) {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert("Video unavailable", "This property condition video could not be opened.");
    }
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
              {media.slice(0, 3).map((item) =>
                item.mediaType === "photo" ? (
                  <Image key={item.id} source={{ uri: item.filePath }} style={styles.previewImage} />
                ) : (
                  <Pressable key={item.id} accessibilityRole="button" accessibilityLabel="Open property condition video"
                    onPress={() => void openVideo(item.filePath)} style={styles.previewVideo}>
                    <Ionicons color={colors.surface} name="play" size={20} />
                  </Pressable>
                ),
              )}
            </View>
            <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.viewButton}>
              <Text style={styles.viewButtonText}>View Property Condition</Text>
              <Ionicons color="#243875" name="chevron-forward" size={22} />
            </Pressable>
          </>
        ) : !loading && !error ? (
          <View style={styles.noPropertyMedia}>
            <Ionicons color="#8A97B5" name="images-outline" size={30} />
            <Text style={styles.noPropertyMediaTitle}>No image or video found</Text>
            <Text style={styles.noPropertyMediaText}>No property condition media has been uploaded.</Text>
          </View>
        ) : null}

        {remarks?.trim() ? (
          <View style={styles.remarksBox}>
            <Text style={styles.remarksLabel}>Property Condition Remarks</Text>
            <Text style={styles.remarksText}>{remarks}</Text>
          </View>
        ) : null}
      </View>

      <Modal animationType="slide" onRequestClose={() => setOpen(false)} transparent visible={open && hasPropertyMedia}>
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Property Condition</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close property condition"
                onPress={() => setOpen(false)} style={styles.closeButton}>
                <Ionicons color={colors.navy} name="close" size={20} />
              </Pressable>
            </View>

            <FlatList
              data={media}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.mediaList}
              renderItem={({ item }) =>
                item.mediaType === "photo" ? (
                  <Image accessible accessibilityLabel="Property condition photo" contentFit="contain"
                    source={{ uri: item.filePath }} style={styles.fullImage} />
                ) : (
                  <Pressable accessibilityRole="button" onPress={() => void openVideo(item.filePath)} style={styles.videoRow}>
                    <View style={styles.videoIcon}>
                      <Ionicons color={colors.surface} name="play" size={20} />
                    </View>
                    <Text style={styles.videoTitle}>Open property condition video</Text>
                    <Ionicons color={colors.navy} name="open-outline" size={17} />
                  </Pressable>
                )
              }
            />
          </View>
        </View>
      </Modal>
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
  noPropertyMediaText: {
    marginTop: 4,
    fontSize: 12,
    color: "#7F8AA5",
    textAlign: "center",
  },
  previewRow: { flexDirection: "row", gap: 8 },
  previewImage: { flex: 1, height: 82, borderRadius: 11, backgroundColor: "#edf2f7" },
  previewVideo: {
    flex: 1,
    height: 82,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: colors.navy,
  },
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
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(11,19,58,0.45)" },
  sheet: {
    maxHeight: "88%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: colors.surface,
    padding: 18,
  },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  sheetTitle: { color: colors.dark, fontSize: 19, fontWeight: "900" },
  closeButton: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 19,
    backgroundColor: "#f1f5fa",
  },
  mediaList: { gap: 12, paddingBottom: 24 },
  fullImage: { width: "100%", height: 240, borderRadius: 15, backgroundColor: "#edf2f7" },
  videoRow: {
    minHeight: 74,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 14,
    backgroundColor: "#f3f7fc",
    padding: 12,
  },
  videoIcon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 21,
    backgroundColor: colors.navy,
  },
  videoTitle: { flex: 1, color: colors.dark, fontSize: 13, fontWeight: "900" },
});
