import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Image, Modal, Pressable, Text, View } from "react-native";

import {
  Card,
  ErrorState,
  LoadingState,
  StatusPill,
  ZevversScreen,
} from "../../src/components/ZevversChrome";
import { loadJobHistoryDetail } from "../../src/services/historyService";
import { loadInspection } from "../../src/services/inspectionService";
import { styles } from "../../src/styles/HistoryJobDetailsScreen.styles";
import { colors } from "../../src/styles/zavverTheme";
import type {
  HistoryBreak,
  HistoryDetail,
} from "../../src/types/history";
import type { InspectionType } from "../../src/types/inspection";

type Photo = {
  id: string;
  url: string;
  name: string;
};

type InspectionView = {
  photos: Photo[];
  savedCount: number;
  loading: boolean;
  error: string | null;
};

type TimelineEntry = {
  id: string;
  time: string;
  label: string;
  kind: "in" | "break" | "out";
};

const emptyInspection: InspectionView = {
  photos: [],
  savedCount: 0,
  loading: false,
  error: null,
};

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function dateLabel(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) {
    return "Date unavailable";
  }
  return new Date(year, month - 1, day).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function timeLabel(value: string | null) {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return date.toLocaleTimeString("en-AU", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Australia/Melbourne",
  });
}

function hoursLabel(hours: number) {
  const minutes = Math.max(0, Math.round(Number(hours || 0) * 60));
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

function timelineFor(
  signIn: string | null,
  signOut: string | null,
  breaks: HistoryBreak[],
): TimelineEntry[] {
  const events: TimelineEntry[] = [];
  if (signIn) {
    events.push({ id: "sign-in", time: signIn, label: "Sign In", kind: "in" });
  }
  breaks.forEach((item) => {
    if (item.startTime) {
      events.push({ id: `${item.id}-start`, time: item.startTime, label: "Break Start", kind: "break" });
    }
    if (item.endTime) {
      events.push({ id: `${item.id}-end`, time: item.endTime, label: "Break End", kind: "break" });
    }
  });
  if (signOut) {
    events.push({ id: "sign-out", time: signOut, label: "Sign Out", kind: "out" });
  }
  return events.sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
}

function normalizePhoto(value: unknown, index: number): Photo | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const record = value as Record<string, unknown>;
  const url = [
    record.url,
    record.signedUrl,
    record.previewUrl,
  ].find((candidate) => typeof candidate === "string" && candidate.startsWith("https://"));

  if (typeof url !== "string") {
    return null;
  }

  return {
    id: typeof record.id === "string" ? record.id : `photo-${index}`,
    url,
    name: typeof record.name === "string" ? record.name : `Inspection photo ${index + 1}`,
  };
}

function InspectionCard({
  type,
  title,
  count,
  remarks,
  state,
  onOpen,
}: {
  type: InspectionType;
  title: string;
  count: number;
  remarks: string | null;
  state: InspectionView;
  onOpen: (photos: Photo[], position: number) => void;
}) {
  const visibleCount = state.error ? count : state.savedCount;
  const preview = state.photos.slice(0, 3);
  const remaining = Math.max(0, visibleCount - preview.length);

  return (
    <Card>
      <View style={styles.inspectionTitle}>
        <View style={[styles.inspectionIcon, type === "post" && styles.inspectionIconPost]}>
          <Ionicons color={colors.surface} name="camera-outline" size={18} />
        </View>
        <View style={styles.inspectionCopy}>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.cardSubtitle}>{visibleCount} {visibleCount === 1 ? "Photo" : "Photos"}</Text>
        </View>
      </View>
      {state.loading ? (
        <Text style={styles.galleryNotice}>Loading saved photos...</Text>
      ) : preview.length > 0 ? (
        <View style={styles.photoStrip}>
          {preview.map((photo, index) => (
            <Pressable
              accessibilityRole="imagebutton"
              key={photo.id}
              onPress={() => onOpen(state.photos, index)}
              style={styles.photoThumb}
            >
              <Image source={{ uri: photo.url }} style={styles.photo} />
            </Pressable>
          ))}
          {remaining > 0 ? (
            <Pressable
              accessibilityRole="button"
              disabled={state.photos.length <= preview.length}
              onPress={() => onOpen(state.photos, preview.length)}
              style={styles.photoExtra}
            >
              <Text style={styles.photoExtraText}>+{remaining}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <Text style={styles.galleryNotice}>
          {visibleCount === 0 ? "No inspection photos saved" : "Photos are saved, but secure previews are unavailable."}
        </Text>
      )}
      {state.error ? <Text style={styles.galleryError}>Photo previews unavailable. {state.error}</Text> : null}
      <View style={styles.remarksTitle}>
        <Ionicons color={colors.navy} name="document-text-outline" size={15} />
        <Text style={styles.remarksHeading}>Remarks</Text>
      </View>
      <Text style={styles.remarksText}>{remarks?.trim() || "No remarks recorded."}</Text>
    </Card>
  );
}

export default function HistoryJobDetailsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const reviewId = firstParam(params.reviewId);
  const missingReviewId = !reviewId;
  const [detail, setDetail] = useState<HistoryDetail | null>(null);
  const [loading, setLoading] = useState(Boolean(reviewId));
  const [error, setError] = useState("");
  const [pre, setPre] = useState<InspectionView>(emptyInspection);
  const [post, setPost] = useState<InspectionView>(emptyInspection);
  const [lightbox, setLightbox] = useState<{ photos: Photo[]; index: number } | null>(null);

  useEffect(() => {
    if (missingReviewId) {
      return;
    }

    let active = true;

    async function load() {
      await Promise.resolve();

      const selectedReviewId = reviewId;

      if (!active || !selectedReviewId) {
        return;
      }

      setLoading(true);
      setError("");
      setDetail(null);
      setPre(emptyInspection);
      setPost(emptyInspection);

      try {
        const result = await loadJobHistoryDetail(selectedReviewId);
        if (!active) {
          return;
        }

        setDetail(result);
        setPre({ ...emptyInspection, savedCount: result.job.prePhotoCount, loading: true });
        setPost({ ...emptyInspection, savedCount: result.job.postPhotoCount, loading: true });
        setLoading(false);

        async function read(type: InspectionType): Promise<InspectionView> {
          const fallback = type === "pre" ? result.job.prePhotoCount : result.job.postPhotoCount;
          try {
            const response = await loadInspection(result.job.reviewId, type);
            const raw = Array.isArray(response.photos) ? response.photos : [];
            const photos = raw.map(normalizePhoto).filter((photo): photo is Photo => photo !== null);
            return { photos, savedCount: raw.length, loading: false, error: null };
          } catch {
            return {
              photos: [],
              savedCount: fallback,
              loading: false,
              error: "You can still view the saved count and remarks.",
            };
          }
        }

        const [preResult, postResult] = await Promise.all([
          read("pre"),
          read("post"),
        ]);
        if (active) {
          setPre(preResult);
          setPost(postResult);
        }
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error ? caught.message : "Unable to load this completed job.");
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [
    missingReviewId,
    reviewId,
  ]);

  const timeline = useMemo(
    () => (detail ? timelineFor(detail.job.signInTime, detail.job.signOutTime, detail.breaks) : []),
    [detail],
  );
  const completedCount = detail?.tasks.filter((task) => task.status === "completed").length ?? 0;

  return (
    <ZevversScreen
      onBack={() => router.push("/history")}
      showBack
      subtitle={detail ? detail.job.projectType : "READ-ONLY JOB RECORD"}
      title={detail?.job.projectCode ?? "Job Details"}
    >
      {missingReviewId ? <ErrorState message="Missing completed job ID." /> : null}
      {loading ? <LoadingState label="Loading completed job..." /> : null}
      {error ? <ErrorState message={error} /> : null}

      {detail ? (
        <>
          <Card style={styles.quickGrid}>
            <View style={styles.quickCard}>
              <Ionicons color={colors.navy} name="calendar-outline" size={20} />
              <View style={styles.quickCopy}>
                <Text style={styles.quickLabel}>Job Date</Text>
                <Text style={styles.quickValue}>{dateLabel(detail.job.scheduledDate)}</Text>
              </View>
            </View>
            <View style={styles.quickCard}>
              <Ionicons color={colors.navy} name="location-outline" size={20} />
              <View style={styles.quickCopy}>
                <Text style={styles.quickLabel}>Location</Text>
                <Text style={styles.quickValue}>{detail.job.address || "Unavailable"}</Text>
              </View>
            </View>
            <StatusPill
              label={detail.job.status === "Complete" ? "Completed" : "Incomplete"}
              tone={detail.job.status === "Complete" ? "teal" : "warning"}
            />
          </Card>

          <Card>
            <View style={styles.cardHead}>
              <Ionicons color={colors.navy} name="time-outline" size={20} />
              <Text style={styles.cardTitle}>Timesheet</Text>
            </View>
            {timeline.length ? (
              timeline.map((item) => (
                <View key={item.id} style={styles.timeRow}>
                  <View style={[
                    styles.timeSymbol,
                    item.kind === "break" && styles.timeSymbolBreak,
                    item.kind === "out" && styles.timeSymbolOut,
                  ]}>
                    <Ionicons color={colors.surface} name={item.kind === "break" ? "cafe-outline" : "checkmark"} size={13} />
                  </View>
                  <Text style={styles.timeLabel}>{item.label}</Text>
                  <Text style={styles.timeValue}>{timeLabel(item.time)}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.muted}>No sign-in or break times recorded.</Text>
            )}
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Recorded hours</Text>
              <Text style={styles.totalValue}>{hoursLabel(detail.job.workingHours)}</Text>
            </View>
          </Card>

          <InspectionCard
            count={detail.job.prePhotoCount}
            onOpen={(photos, index) => setLightbox({ photos, index })}
            remarks={detail.job.preRemarks}
            state={pre}
            title="Pre Inspection"
            type="pre"
          />
          <InspectionCard
            count={detail.job.postPhotoCount}
            onOpen={(photos, index) => setLightbox({ photos, index })}
            remarks={detail.job.postRemarks}
            state={post}
            title="Post Inspection"
            type="post"
          />

          <Card>
            <View style={styles.cardHead}>
              <Ionicons color={colors.tealDark} name="checkmark-circle-outline" size={20} />
              <Text style={styles.cardTitle}>Tasks</Text>
              <Text style={styles.taskCount}>{completedCount}/{detail.tasks.length} completed</Text>
            </View>
            {detail.tasks.length ? (
              detail.tasks.map((task) => (
                <View key={task.id} style={styles.taskRow}>
                  <Ionicons
                    color={task.status === "completed" ? colors.tealDark : colors.warning}
                    name={task.status === "completed" ? "checkmark-circle" : "alert-circle-outline"}
                    size={19}
                  />
                  <View style={styles.taskCopy}>
                    <Text style={styles.taskName}>{task.name}</Text>
                    <Text style={styles.taskMeta}>
                      {task.status === "completed"
                        ? `Completed by ${task.completedByUsername || "staff member unavailable"}`
                        : "Not completed"}
                    </Text>
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.muted}>No tasks assigned to this project.</Text>
            )}
          </Card>

          <Text style={styles.readonlyNote}>
            <Ionicons color={colors.muted} name="information-circle-outline" size={14} /> This is your saved, read-only job record.
          </Text>
        </>
      ) : null}

      <Modal
        animationType="fade"
        onRequestClose={() => setLightbox(null)}
        transparent
        visible={Boolean(lightbox)}
      >
        {lightbox ? (
          <View style={styles.lightbox}>
            <View style={styles.lightboxTop}>
              <Text style={styles.lightboxCount}>{lightbox.index + 1} / {lightbox.photos.length}</Text>
              <Pressable onPress={() => setLightbox(null)} style={styles.lightboxClose}>
                <Ionicons color={colors.surface} name="close" size={22} />
              </Pressable>
            </View>
            <Image
              source={{ uri: lightbox.photos[lightbox.index]?.url }}
              style={styles.lightboxImage}
            />
            <View style={styles.lightboxActions}>
              <Pressable
                disabled={lightbox.index === 0}
                onPress={() => setLightbox((current) => current && { ...current, index: current.index - 1 })}
                style={styles.lightboxNav}
              >
                <Ionicons color={colors.surface} name="chevron-back" size={26} />
              </Pressable>
              <Pressable
                disabled={lightbox.index >= lightbox.photos.length - 1}
                onPress={() => setLightbox((current) => current && { ...current, index: current.index + 1 })}
                style={styles.lightboxNav}
              >
                <Ionicons color={colors.surface} name="chevron-forward" size={26} />
              </Pressable>
            </View>
          </View>
        ) : null}
      </Modal>
    </ZevversScreen>
  );
}
