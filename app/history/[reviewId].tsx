import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Modal, Pressable, Text, View } from "react-native";

import {
  Card,
  ErrorState,
  LoadingState,
  ZevversScreen,
} from "../../src/components/ZevversChrome";
import { loadJobHistoryDetail } from "../../src/services/historyService";
import { CompletedJobTeam } from "../../src/components/CompletedJobTeam";
import { CompletedJobActivity } from "../../src/components/CompletedJobActivity";
import { PropertyConditionCard } from "../../src/components/PropertyConditionCard";
import { loadHistoryInspection } from "../../src/services/inspectionService";
import { styles } from "../../src/styles/HistoryJobDetailsScreen.styles";
import { colors } from "../../src/styles/zavverTheme";
import type { HistoryBreak, HistoryDetail } from "../../src/types/history";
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

const EMPTY_INSPECTION: InspectionView = {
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
  if (!year || !month || !day) return "Date unavailable";
  return new Date(year, month - 1, day).toLocaleDateString("en-AU", {
    day: "numeric", month: "short", year: "numeric",
  });
}

function timeLabel(value: string | null, showSeconds = false) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  // Display saved timestamps in the device's local timezone.
  return date.toLocaleTimeString("en-AU", {
    hour: "2-digit", minute: "2-digit", hour12: true,
    ...(showSeconds ? { second: "2-digit" as const } : {}),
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
  if (signIn) events.push({ id: "sign-in", time: signIn, label: "Sign In", kind: "in" });
  breaks.forEach((item) => {
    if (item.startTime) {
      events.push({ id: `${item.id}-start`, time: item.startTime, label: "Break Start", kind: "break" });
    }
    if (item.endTime) {
      events.push({ id: `${item.id}-end`, time: item.endTime, label: "Break End", kind: "break" });
    }
  });
  if (signOut) events.push({ id: "sign-out", time: signOut, label: "Sign Out", kind: "out" });
  return events.sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
}

function normalizePhoto(value: unknown, index: number): Photo | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const url = [record.url, record.signedUrl, record.previewUrl]
    .find((candidate) => typeof candidate === "string" && candidate.startsWith("https://"));
  if (typeof url !== "string") return null;
  return {
    id: typeof record.id === "string" ? record.id : `photo-${index}`,
    url,
    name: typeof record.name === "string"
      ? record.name
      : `Inspection photo ${index + 1}`,
  };
}

async function fetchInspectionView(
  reviewId: string,
  type: InspectionType,
  fallbackCount: number,
): Promise<InspectionView> {
  try {
    const response = await loadHistoryInspection(reviewId, type);
    const raw = Array.isArray(response.photos) ? response.photos : [];
    const photos = raw.map(normalizePhoto).filter((photo): photo is Photo => photo !== null);
    return {
      photos,
      savedCount: raw.length || fallbackCount,
      loading: false,
      error: photos.length < raw.length || (fallbackCount > 0 && photos.length === 0)
        ? "Some secure photo previews are unavailable."
        : null,
    };
  } catch (err) {
    console.warn("[History inspection] Secure photo listing failed", {
      type,
      message: err instanceof Error ? err.message : String(err),
    });
    return {
      photos: [],
      savedCount: fallbackCount,
      loading: false,
      error: "Couldn't load secure photo previews.",
    };
  }
}

function InspectionCard({
  type,
  title,
  count,
  remarks,
  state,
  onOpen,
  onRetry,
}: {
  type: InspectionType;
  title: string;
  count: number;
  remarks: string | null;
  state: InspectionView;
  onOpen: (photos: Photo[], position: number) => void;
  onRetry: () => void;
}) {
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const hasFailedPreview = state.photos.some((photo) => failedUrls.includes(photo.url));
  const visibleCount = Math.max(count, state.savedCount);
  const preview = state.photos.slice(0, 3);
  const remaining = Math.max(0, visibleCount - preview.length);
  const canOpenMore = state.photos.length > preview.length;

  return (
    <Card style={styles.sectionCard}>
      <View style={styles.inspectionTitle}>
        <View style={[styles.inspectionIcon, type === "post" && styles.inspectionIconPost]}>
          <Ionicons color={colors.navy} name="camera" size={18} />
        </View>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardCount}>
          {visibleCount} {visibleCount === 1 ? "Photo" : "Photos"}
        </Text>
      </View>

      {state.loading ? (
        <Text style={styles.galleryNotice}>Loading inspection photos...</Text>
      ) : preview.length > 0 ? (
        <View style={styles.photoStrip}>
          {preview.map((photo, index) => (
            <Pressable
              key={photo.id}
              accessibilityLabel={`Open ${title} photo ${index + 1}`}
              accessibilityRole="button"
              onPress={() => onOpen(state.photos, index)}
              style={styles.photoThumb}
            >
              <Image
                onError={() => setFailedUrls((previous) => previous.includes(photo.url) ? previous : [...previous, photo.url])}
                source={{ uri: photo.url }}
                resizeMode="cover"
                style={styles.photo}
              />
            </Pressable>
          ))}
          {remaining > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View ${remaining} more photos`}
              disabled={!canOpenMore}
              onPress={() => onOpen(state.photos, preview.length)}
              style={[styles.photoExtra, !canOpenMore && styles.photoExtraDisabled]}
            >
              <Text style={styles.photoExtraText}>+{remaining}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={styles.emptyGallery}>
          <Ionicons color={colors.muted} name="images-outline" size={20} />
          <Text style={styles.galleryNotice}>
            {state.error ? state.error : visibleCount === 0
              ? "No inspection photos saved"
              : "Photos saved, but previews aren't available yet."}
          </Text>
        </View>
      )}

      {!state.loading && (state.error || hasFailedPreview) ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setFailedUrls([]);
            onRetry();
          }}
          style={styles.retryGallery}
        >
          <Ionicons color={colors.blue} name="refresh-outline" size={15} />
          <Text style={styles.retryGalleryText}>Retry photo previews</Text>
        </Pressable>
      ) : null}

      <View style={styles.remarksTitle}>
        <Ionicons color={colors.navy} name="document-text-outline" size={16} />
        <Text style={styles.remarksHeading}>Remarks</Text>
      </View>
      <View style={styles.remarksBox}>
        <Text style={styles.remarksText}>{remarks?.trim() || "No remarks recorded."}</Text>
      </View>
    </Card>
  );
}

export default function HistoryJobDetailsScreen() {
  const params = useLocalSearchParams();
  const reviewId = firstParam(params.reviewId);

  return <HistoryJobDetails key={reviewId ?? "missing"} reviewId={reviewId} />;
}

function HistoryJobDetails({ reviewId }: { reviewId: string | undefined }) {
  const router = useRouter();
  const mounted = useRef(false);
  const missingReviewId = !reviewId;
  const [detail, setDetail] = useState<HistoryDetail | null>(null);
  const [loading, setLoading] = useState(Boolean(reviewId));
  const [error, setError] = useState("");
  const [pre, setPre] = useState<InspectionView>(EMPTY_INSPECTION);
  const [post, setPost] = useState<InspectionView>(EMPTY_INSPECTION);
  const [lightbox, setLightbox] = useState<{ photos: Photo[]; index: number } | null>(null);

  useEffect(() => {
    if (missingReviewId || !reviewId) return;
    let active = true;
    mounted.current = true;
    const selectedReviewId = reviewId;
    async function load() {
      await Promise.resolve();
      if (!active) return;
      setLoading(true);
      setError("");
      setDetail(null);
      setPre(EMPTY_INSPECTION);
      setPost(EMPTY_INSPECTION);
      try {
        const result = await loadJobHistoryDetail(selectedReviewId);
        if (!active) return;
        setDetail(result);
        setLoading(false);
        setPre({ ...EMPTY_INSPECTION, savedCount: result.job.prePhotoCount, loading: true });
        setPost({ ...EMPTY_INSPECTION, savedCount: result.job.postPhotoCount, loading: true });
        const [preResult, postResult] = await Promise.all([
          fetchInspectionView(result.job.reviewId, "pre", result.job.prePhotoCount),
          fetchInspectionView(result.job.reviewId, "post", result.job.postPhotoCount),
        ]);
        if (!active) return;
        setPre(preResult);
        setPost(postResult);
      } catch (caught) {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : "Unable to load this completed job.");
        setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [missingReviewId, reviewId]);

  async function retryInspection(type: InspectionType) {
    if (!detail) return;
    const fallback = type === "pre" ? detail.job.prePhotoCount : detail.job.postPhotoCount;
    const update = type === "pre" ? setPre : setPost;
    update((previous) => ({ ...previous, loading: true, error: null }));
    const result = await fetchInspectionView(detail.job.reviewId, type, fallback);
    if (mounted.current) update(result);
  }

  const timeline = useMemo(
    () => detail ? timelineFor(detail.job.signInTime, detail.job.signOutTime, detail.breaks) : [],
    [detail],
  );
  const completedCount = detail?.tasks.filter((task) => task.status === "completed").length ?? 0;
  const isComplete = detail?.job.status === "Complete";

  return (
    <ZevversScreen
      onBack={() => router.push("/history")}
      showBack
      title={detail?.job.projectCode ?? "Job Details"}
      subtitle={detail?.job.projectType ?? "Read-only job record"}
      subtitlePill={Boolean(detail)}
      headingRight={detail ? (
        <View style={[styles.headerBadge, !isComplete && styles.headerBadgePending]}>
          <Ionicons
            color={isComplete ? colors.tealDark : colors.warning}
            name={isComplete ? "checkmark-circle" : "time-outline"}
            size={16}
          />
          <Text style={[styles.headerBadgeText, !isComplete && styles.headerBadgePendingText]}>
            {isComplete ? "Completed" : "Incomplete"}
          </Text>
        </View>
      ) : undefined}
    >
      {missingReviewId ? <ErrorState message="Missing completed job ID." /> : null}
      {loading ? <LoadingState label="Loading completed job..." /> : null}
      {error ? <ErrorState message={error} /> : null}
      {detail ? (
        <>
          <View style={styles.quickGrid}>
            <View style={styles.quickCard}>
              <View style={styles.quickIconBox}>
                <Ionicons color={colors.navy} name="calendar-outline" size={20} />
              </View>
              <View style={styles.quickCopy}>
                <Text style={styles.quickLabel}>Date</Text>
                <Text style={styles.quickValue} numberOfLines={2}>
                  {dateLabel(detail.job.scheduledDate)}
                </Text>
              </View>
            </View>
            <View style={styles.quickCard}>
              <View style={styles.quickIconBox}>
                <Ionicons color={colors.navy} name="location" size={20} />
              </View>
              <View style={styles.quickCopy}>
                <Text style={styles.quickLabel}>Location</Text>
                <Text style={styles.quickValue} numberOfLines={2}>
                  {detail.job.address || "Unavailable"}
                </Text>
              </View>
            </View>
          </View>

          <Card style={styles.sectionCard}>
            <View style={styles.cardHead}>
              <View style={styles.sectionIcon}>
                <Ionicons color={colors.navy} name="time-outline" size={19} />
              </View>
              <Text style={styles.cardTitle}>Timesheet</Text>
            </View>
            {timeline.length ? timeline.map((item) => (
              <View key={item.id} style={styles.timeRow}>
                <View style={styles.timeSymbol}>
                  <Ionicons
                    color={colors.navy}
                    name={item.kind === "break" ? "cafe-outline" : item.kind === "out" ? "log-out-outline" : "log-in-outline"}
                    size={15}
                  />
                </View>
                <Text style={styles.timeLabel}>{item.label}</Text>
                <Text style={styles.timeValue}>{timeLabel(item.time)}</Text>
              </View>
            )) : <Text style={styles.muted}>No recorded times.</Text>}
            <View style={styles.totalRow}>
              <Ionicons color={colors.navy} name="hourglass-outline" size={18} />
              <Text style={styles.totalLabel}>Total</Text>
              <Text style={styles.totalValue}>{hoursLabel(detail.job.workingHours)}</Text>
            </View>
          </Card>

          <PropertyConditionCard reviewId={detail.job.reviewId} />

          <CompletedJobTeam key={detail.job.reviewId} reviewId={detail.job.reviewId} />

          <CompletedJobActivity reviewId={detail.job.reviewId} initialLogs={detail.activityLogs ?? []} />

          <InspectionCard
            type="pre"
            title="Pre Inspection"
            count={detail.job.prePhotoCount}
            remarks={detail.job.preRemarks}
            state={pre}
            onOpen={(photos, index) => setLightbox({ photos, index })}
            onRetry={() => { void retryInspection("pre"); }}
          />
          <InspectionCard
            type="post"
            title="Post Inspection"
            count={detail.job.postPhotoCount}
            remarks={detail.job.postRemarks}
            state={post}
            onOpen={(photos, index) => setLightbox({ photos, index })}
            onRetry={() => { void retryInspection("post"); }}
          />

          <Card style={styles.sectionCard}>
            <View style={styles.cardHead}>
              <View style={styles.sectionIcon}>
                <Ionicons color={colors.tealDark} name="checkmark-circle-outline" size={19} />
              </View>
              <Text style={styles.cardTitle}>Tasks</Text>
              <Text style={styles.taskCount}>{completedCount}/{detail.tasks.length} completed</Text>
            </View>
            {detail.tasks.length ? detail.tasks.map((task) => (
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
            )) : <Text style={styles.muted}>No tasks assigned to this project.</Text>}
          </Card>

          <Text style={styles.readonlyNote}>
            Saved read-only job record
          </Text>
        </>
      ) : null}

      <Modal
        animationType="fade"
        transparent
        visible={Boolean(lightbox)}
        onRequestClose={() => setLightbox(null)}
      >
        {lightbox ? (
          <View style={styles.lightbox}>
            <View style={styles.lightboxTop}>
              <Text style={styles.lightboxCount}>
                {lightbox.index + 1} / {lightbox.photos.length}
              </Text>
              <Pressable
                accessibilityLabel="Close photo viewer"
                accessibilityRole="button"
                onPress={() => setLightbox(null)}
                style={styles.lightboxClose}
              >
                <Ionicons color={colors.surface} name="close" size={22} />
              </Pressable>
            </View>
            <Image
              source={{ uri: lightbox.photos[lightbox.index]?.url }}
              style={styles.lightboxImage}
            />
            <View style={styles.lightboxActions}>
              <Pressable
                accessibilityLabel="Previous photo"
                accessibilityRole="button"
                disabled={lightbox.index === 0}
                onPress={() => setLightbox((current) => current && { ...current, index: current.index - 1 })}
                style={styles.lightboxNav}
              >
                <Ionicons color={colors.surface} name="chevron-back" size={26} />
              </Pressable>
              <Pressable
                accessibilityLabel="Next photo"
                accessibilityRole="button"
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
