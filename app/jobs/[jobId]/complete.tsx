import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";

import {
  Card,
  ErrorState,
  GradientButton,
  LoadingState,
  StatusPill,
  ZevversScreen,
} from "../../../src/components/ZevversChrome";
import {
  stopBackgroundGPS,
} from "../../../src/services/backgroundLocationService";
import {
  finishTimesheet,
  loadTimesheetByReview,
} from "../../../src/services/timesheetService";
import { styles } from "../../../src/styles/CompleteJobScreen.styles";
import { colors } from "../../../src/styles/zavverTheme";
import type {
  TimesheetActivityLog,
  TimesheetData,
  TimesheetStatus,
} from "../../../src/types/timesheet";

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatTime(value: string | null) {
  if (!value) {
    return "-";
  }

  const date = value.includes("T") ? new Date(value) : new Date(`2000-01-01T${value}`);

  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return date.toLocaleTimeString("en-AU", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatHours(value: number) {
  return `${Number(value || 0).toLocaleString("en-AU", {
    maximumFractionDigits: 2,
  })}h`;
}

function normaliseEventType(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function logTone(log: TimesheetActivityLog) {
  if (log.eventType.toLowerCase().includes("break")) {
    return "break";
  }

  if (log.insideZone === false) {
    return "outside";
  }

  return "work";
}

export default function CompleteJobScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const jobId = firstParam(params.jobId);
  const occurrenceId = firstParam(params.occurrenceId);
  const reviewId = firstParam(params.reviewId) ?? firstParam(params.review);
  const [data, setData] = useState<TimesheetData | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<TimesheetStatus>("Complete");
  const [securityOpen, setSecurityOpen] = useState(false);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!jobId || !occurrenceId || !reviewId) {
        setError("Completion details are missing. Please reopen this page from the active Timesheet.");
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError("");
        const result = await loadTimesheetByReview(jobId, occurrenceId, reviewId);
        if (active) {
          setData(result);
          setStatus(result.review.status ?? "Complete");
        }
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error ? caught.message : "Unable to load completion details.");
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
    jobId,
    occurrenceId,
    reviewId,
  ]);

  const visibleLogs = useMemo(
    () =>
      data?.activityLogs
        .slice()
        .sort((a, b) => new Date(a.eventTime).getTime() - new Date(b.eventTime).getTime()) ?? [],
    [data],
  );

  async function handleFinalComplete() {
    if (!reviewId) {
      return;
    }

    try {
      setActionLoading(true);
      setError("");
      await finishTimesheet(reviewId, status);
      await stopBackgroundGPS().catch((caught) => {
        console.error(
          "Background GPS stop failed:",
          caught,
        );
      });
      router.replace("/history");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to complete job.");
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <ZevversScreen
      onBack={() => router.back()}
      showBack
      subtitle="REVIEW AND CONFIRM TIMESHEET"
      title="Complete Job"
    >
      {loading ? <LoadingState label="Loading completion details..." /> : null}
      {error ? <ErrorState message={error} /> : null}

      {!loading && data ? (
        <>
          <Card style={styles.summaryCard}>
            <View style={styles.jobHead}>
              <View style={styles.jobIcon}>
                <Ionicons color={colors.navy} name="business-outline" size={22} />
              </View>
              <View style={styles.jobCopy}>
                <Text style={styles.jobCode}>{data.project.code}</Text>
                <Text style={styles.jobTitle}>{data.project.title}</Text>
              </View>
              <StatusPill label={data.project.type} tone="purple" />
            </View>
            <View style={styles.timeGrid}>
              {[
                ["Sign In", formatTime(data.review.signInTime), "time-outline"],
                ["Sign Out", formatTime(data.review.signOutTime), "timer-outline"],
                ["Breaks", `${data.breaks.length}`, "cafe-outline"],
                ["Total", formatHours(data.review.workingHours), "checkmark-outline"],
              ].map(([label, value, icon]) => (
                <View key={label} style={styles.timeItem}>
                  <Ionicons color={colors.navy} name={icon as never} size={17} />
                  <Text style={styles.timeLabel}>{label}</Text>
                  <Text style={styles.timeValue}>{value}</Text>
                </View>
              ))}
            </View>
          </Card>

          <Card style={styles.locationCard}>
            <Text style={styles.detailLine}>
              <Ionicons color={colors.muted} name="calendar-outline" size={15} />{" "}
              {formatDate(data.occurrence.date)}
            </Text>
            <Text style={styles.detailLine}>
              <Ionicons color={colors.muted} name="location-outline" size={15} />{" "}
              {data.project.address}
            </Text>
          </Card>

          <Card>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Work & Location Logs</Text>
              <Text style={styles.sectionHint}>{visibleLogs.length} logs</Text>
            </View>
            {visibleLogs.map((log) => (
              <View key={log.id} style={styles.logRow}>
                <Text style={styles.logTime}>{formatTime(log.eventTime)}</Text>
                <View
                  style={[
                    styles.logDot,
                    logTone(log) === "break" && styles.logDotBreak,
                    logTone(log) === "outside" && styles.logDotOutside,
                  ]}
                />
                <View style={styles.logCopy}>
                  <Text style={styles.logName}>{normaliseEventType(log.eventType)}</Text>
                  <Text style={styles.logNote}>{log.note || "Timesheet activity recorded."}</Text>
                </View>
                <Text style={styles.logZone}>
                  {log.insideZone === true
                    ? "Inside"
                    : log.insideZone === false
                      ? "Outside"
                      : "Unknown"}
                </Text>
              </View>
            ))}
            {visibleLogs.length === 0 ? <Text style={styles.emptyText}>No location logs were recorded.</Text> : null}
          </Card>

          <View style={styles.inspectionGrid}>
            {(["pre", "post"] as const).map((type) => {
              const count =
                type === "pre"
                  ? data.review.preInspectionPhotos.length
                  : data.review.postInspectionPhotos.length;
              const remarks =
                type === "pre"
                  ? data.review.preInspectionRemarks
                  : data.review.postInspectionRemarks;

              return (
                <Card key={type} style={styles.inspectionCard}>
                  <View style={styles.inspectionTitle}>
                    <Ionicons color={colors.tealDark} name="camera-outline" size={18} />
                    <Text style={styles.inspectionHeading}>{type === "pre" ? "Pre Inspection" : "Post Inspection"}</Text>
                  </View>
                  <Text style={styles.inspectionMeta}>{count} photos</Text>
                  <Text style={styles.inspectionRemarks}>{remarks || "No remarks recorded."}</Text>
                </Card>
              );
            })}
          </View>

          <Card>
            <Text style={styles.sectionTitle}>Completion Status</Text>
            <View style={styles.statusOptions}>
              {(["Complete", "Incomplete"] as TimesheetStatus[]).map((option) => (
                <Pressable
                  accessibilityRole="button"
                  key={option}
                  onPress={() => setStatus(option)}
                  style={[
                    styles.statusOption,
                    status === option && styles.statusOptionSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusOptionText,
                      status === option && styles.statusOptionTextSelected,
                    ]}
                  >
                    {option}
                  </Text>
                </Pressable>
              ))}
            </View>
          </Card>

          <Card style={styles.notice}>
            <Ionicons color={colors.warning} name="information-circle-outline" size={19} />
            <View style={styles.noticeCopy}>
              <Text style={styles.noticeTitle}>Final confirmation required</Text>
              <Text style={styles.noticeText}>Review the timesheet details before completing this job.</Text>
            </View>
          </Card>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              disabled={actionLoading}
              onPress={() => router.back()}
              style={styles.cancelButton}
            >
              <Text style={styles.cancelText}>CANCEL</Text>
            </Pressable>
            <View style={styles.confirmWrap}>
              <GradientButton
                disabled={actionLoading}
                icon="checkmark"
                label="CONFIRM"
                onPress={() => setSecurityOpen(true)}
              />
            </View>
          </View>
        </>
      ) : null}

      <Modal
        animationType="fade"
        onRequestClose={() => setSecurityOpen(false)}
        transparent
        visible={securityOpen}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.securityModal}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setSecurityOpen(false)}
              style={styles.modalClose}
            >
              <Ionicons color={colors.navy} name="close" size={20} />
            </Pressable>
            <View style={styles.securityIcon}>
              <Ionicons color={colors.surface} name="lock-closed-outline" size={27} />
            </View>
            <Text style={styles.securityTitle}>Final Security Check</Text>
            <Text style={styles.securityQuestion}>
              Did you make sure all windows and doors are locked before leaving the property?
            </Text>
            <View style={styles.securityNote}>
              <Ionicons color={colors.tealDark} name="shield-checkmark-outline" size={17} />
              <Text style={styles.securityNoteText}>Confirm this before completing the job.</Text>
            </View>
            <View style={styles.securityActions}>
              <Pressable
                accessibilityRole="button"
                disabled={actionLoading}
                onPress={() => setSecurityOpen(false)}
                style={styles.securityNo}
              >
                <Text style={styles.securityNoText}>NO, GO BACK</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={actionLoading}
                onPress={() => void handleFinalComplete()}
                style={styles.securityYes}
              >
                <Text style={styles.securityYesText}>
                  {actionLoading ? "COMPLETING..." : "YES, ALL SECURED"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ZevversScreen>
  );
}
