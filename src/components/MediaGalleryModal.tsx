import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useEffect, useMemo, useRef } from "react";
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { colors } from "../styles/zavverTheme";
import { GalleryVideo } from "./GalleryVideo";

export type MediaGalleryItem = {
  id: string;
  mediaType: "photo" | "video";
  uri: string;
  title?: string | null;
  resolveVideoUri?: () => string | Promise<string>;
};

export function MediaGalleryModal({
  items,
  index,
  onIndexChange,
  onClose,
  title = "Gallery",
}: {
  items: MediaGalleryItem[];
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  title?: string;
}) {
  const thumbnailsRef = useRef<FlatList<MediaGalleryItem>>(null);
  const visible = index !== null && items.length > 0;
  const safeIndex = visible ? Math.min(Math.max(index ?? 0, 0), items.length - 1) : 0;
  const current = items[safeIndex];

  useEffect(() => {
    if (index !== null && items.length === 0) onClose();
  }, [index, items.length, onClose]);

  useEffect(() => {
    if (!visible || safeIndex === index) return;
    onIndexChange(safeIndex);
  }, [index, onIndexChange, safeIndex, visible]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      try {
        thumbnailsRef.current?.scrollToIndex({
          animated: true,
          index: safeIndex,
          viewPosition: 0.5,
        });
      } catch {
        // The thumbnail strip can still be used even if layout is not ready yet.
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [safeIndex, visible]);

  const counter = useMemo(
    () => (items.length ? `${safeIndex + 1} / ${items.length}` : "0 / 0"),
    [items.length, safeIndex],
  );

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      {visible && current ? (
        <View style={styles.backdrop}>
          <View style={styles.topBar}>
            <View style={styles.topCopy}>
              <Text numberOfLines={1} style={styles.title}>{title}</Text>
              <Text style={styles.counter}>{counter}</Text>
            </View>
            <Pressable
              accessibilityLabel="Close gallery"
              accessibilityRole="button"
              onPress={onClose}
              style={styles.closeButton}
            >
              <Ionicons color={colors.surface} name="close" size={23} />
            </Pressable>
          </View>

          <View style={styles.stage}>
            {current.mediaType === "photo" ? (
              <Image
                accessibilityLabel={current.title || "Gallery photo"}
                accessible
                contentFit="contain"
                source={{ uri: current.uri }}
                style={styles.fullMedia}
              />
            ) : (
              <GalleryVideo
                key={current.id}
                resolveUri={current.resolveVideoUri}
                uri={current.uri}
              />
            )}

            <Pressable
              accessibilityLabel="Previous media"
              accessibilityRole="button"
              disabled={safeIndex === 0}
              onPress={() => onIndexChange(safeIndex - 1)}
              style={[styles.navButton, styles.navLeft, safeIndex === 0 && styles.navDisabled]}
            >
              <Ionicons color={colors.surface} name="chevron-back" size={29} />
            </Pressable>

            <Pressable
              accessibilityLabel="Next media"
              accessibilityRole="button"
              disabled={safeIndex >= items.length - 1}
              onPress={() => onIndexChange(safeIndex + 1)}
              style={[
                styles.navButton,
                styles.navRight,
                safeIndex >= items.length - 1 && styles.navDisabled,
              ]}
            >
              <Ionicons color={colors.surface} name="chevron-forward" size={29} />
            </Pressable>
          </View>

          {current.title ? (
            <Text numberOfLines={1} style={styles.mediaName}>{current.title}</Text>
          ) : null}

          <FlatList
            ref={thumbnailsRef}
            contentContainerStyle={styles.thumbnailList}
            data={items}
            getItemLayout={(_, itemIndex) => ({
              index: itemIndex,
              length: 70,
              offset: 70 * itemIndex,
            })}
            horizontal
            keyExtractor={(item) => item.id}
            onScrollToIndexFailed={({ index: failedIndex }) => {
              setTimeout(() => {
                thumbnailsRef.current?.scrollToOffset({
                  animated: true,
                  offset: Math.max(0, failedIndex * 70 - 70),
                });
              }, 40);
            }}
            renderItem={({ item, index: itemIndex }) => (
              <Pressable
                accessibilityLabel={`Open ${item.mediaType} ${itemIndex + 1}`}
                accessibilityRole="button"
                onPress={() => onIndexChange(itemIndex)}
                style={[styles.thumbnail, itemIndex === safeIndex && styles.thumbnailActive]}
              >
                {item.mediaType === "photo" ? (
                  <Image contentFit="cover" source={{ uri: item.uri }} style={styles.thumbnailImage} />
                ) : (
                  <View style={styles.thumbnailVideo}>
                    <Ionicons color={colors.surface} name="play" size={18} />
                  </View>
                )}
              </Pressable>
            )}
            showsHorizontalScrollIndicator={false}
            style={styles.thumbnailStrip}
          />
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(5,10,25,0.98)",
    paddingHorizontal: 16,
    paddingBottom: 26,
    paddingTop: 48,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 14,
  },
  topCopy: { flex: 1 },
  title: { color: colors.surface, fontSize: 18, fontWeight: "900" },
  counter: { color: "rgba(255,255,255,0.68)", fontSize: 11, fontWeight: "800", marginTop: 3 },
  closeButton: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 21,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  stage: {
    flex: 1,
    minHeight: 160,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: 18,
    backgroundColor: "#0b1334",
  },
  fullMedia: { width: "100%", height: "100%" },
  navButton: {
    position: "absolute",
    top: "50%",
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 23,
    backgroundColor: "rgba(11,19,58,0.72)",
    transform: [{ translateY: -23 }],
  },
  navLeft: { left: 10 },
  navRight: { right: 10 },
  navDisabled: { opacity: 0.22 },
  mediaName: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 11,
    fontWeight: "800",
    marginTop: 12,
    textAlign: "center",
  },
  thumbnailStrip: { flexGrow: 0 },
  thumbnailList: { gap: 8, paddingHorizontal: 2, paddingTop: 14 },
  thumbnail: {
    width: 62,
    height: 62,
    overflow: "hidden",
    borderRadius: 11,
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: "#1a2753",
  },
  thumbnailActive: { borderColor: colors.teal },
  thumbnailImage: { width: "100%", height: "100%" },
  thumbnailVideo: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.navy },
});
