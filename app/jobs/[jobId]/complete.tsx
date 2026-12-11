import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Modal, Pressable, Text, View } from "react-native";

import {
  Card,
  ErrorState,
  GradientButton,
  LoadingState,
  StatusPill,
  ZevversScreen,
} from "../../../src/components/ZevversChrome";
import {
  endTimesheet,
  finishTimesheet,
  loadTimesheetByReview,
} from "../../../src/services/timesheetService";
import { loadInspectionSummaries, type InspectionSummaries } from "../../../src/services/inspectionService";
import { styles } from "../../../src/styles/CompleteJobScreen.styles";
import { colors } from "../../../src/styles/zavverTheme";
import { activityEventLabel } from "../../../src/utils/zoneActivity";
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
  const [inspectionSnapshot, setInspectionSnapshot] = useState<InspectionSummaries | null>(null);
  const isProjectSupervisor = data?.isProjectSupervisor === true;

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
        setInspectionSnapshot(null);
        const result = await loadTimesheetByReview(jobId, occurrenceId, reviewId);
        if (active) {
          setData(result);
          setStatus(result.isProjectSupervisor ? result.review.status ?? "Complete" : "Complete");
          void loadInspectionSummaries(result.review.id).then((summary) => {
            if (active) setInspectionSnapshot((current) => current ?? summary);
          });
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
    if (!reviewId || !data || data.review.signOutTime || actionLoading) {
      return;
    }

    try {
      setActionLoading(true);
      setError("");
      const isSupervisorReview =
        isProjectSupervisor ||
        (data.review.cleanerId === null && data.review.supervisorId === data.staff.id);

      if (isSupervisorReview) {
        const summary = await loadInspectionSummaries(reviewId);
        setInspectionSnapshot(summary);

        if (!summary.pre || !summary.post) {
          throw new Error("Unable to verify the inspection photos. Please try again.");
        }

        const missingPre = summary.pre.photoCount < 1;
        const missingPost = summary.post.photoCount < 1;

        if (missingPre || missingPost) {
          const message =
            missingPre && missingPost
              ? "Please upload pre-inspection images and post-inspection images before ending this job."
              : missingPre
                ? "Please upload pre-inspection images before ending this job."
                : "Please upload post-inspection images before ending this job.";

          setSecurityOpen(false);
          setError(message);
          Alert.alert("Inspection photos required", message);
          return;
        }
      }

      if (isSupervisorReview) {
        await finishTimesheet(reviewId, status);
      } else {
        await endTimesheet(reviewId);
      }
      router.replace("/history");
    } catch (caught) {
      setSecurityOpen(false);
      setError(caught instanceof Error ? caught.message : "Unable to end your shift.");
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <ZevversScreen
      onBack={() => router.back()}
      showBack
      subtitle={isProjectSupervisor ? "REVIEW AND CONFIRM TIMESHEET" : "REVIEW AND END YOUR SHIFT"}
      title={isProjectSupervisor ? "Complete Job" : "End Shift"}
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
                  <Text style={styles.logName}>{activityEventLabel(log)}</Text>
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
              const currentInspection = inspectionSnapshot?.[type];
              const remarks = currentInspection?.remarks ?? (
                type === "pre"
                  ? data.review.preInspectionRemarks
                  : data.review.postInspectionRemarks
              );

              return (
                <Card key={type} style={styles.inspectionCard}>
                  <View style={styles.inspectionTitle}>
                    <Ionicons color={colors.tealDark} name="camera-outline" size={18} />
                    <Text style={styles.inspectionHeading}>{type === "pre" ? "Pre Inspection" : "Post Inspection"}</Text>
                  </View>
                  <Text style={styles.inspectionMeta}>
                    {currentInspection ? `${currentInspection.photoCount} photos` :
                      inspectionSnapshot ? "Photo count unavailable" : "Checking photos…"}
                  </Text>
                  <Text style={styles.inspectionRemarks}>{remarks || "No remarks recorded."}</Text>
                </Card>
              );
            })}
          </View>

          {isProjectSupervisor ? <Card>
            <Text style={styles.sectionTitle}>Completion Status</Text>
            <View style={styles.statusOptions}>
              {(["Complete", "Incomplete"] as TimesheetStatus[]).map((option) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: status === option, disabled: actionLoading }}
                  disabled={actionLoading}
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
          </Card> : null}

          <Card style={styles.notice}>
            <Ionicons color={colors.warning} name="information-circle-outline" size={19} />
            <View style={styles.noticeCopy}>
              <Text style={styles.noticeTitle}>Final confirmation required</Text>
              <Text style={styles.noticeText}>
                {isProjectSupervisor
                  ? "Review the timesheet and select whether the job is complete or incomplete."
                  : "Review your timesheet before ending your shift. The assigned project supervisor records the job completion status."}
              </Text>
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
                disabled={actionLoading || Boolean(data.review.signOutTime)}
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
              <Text style={styles.securityNoteText}>
                {isProjectSupervisor ? "Confirm this before completing the job." : "Confirm this before ending your shift."}
              </Text>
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
                  {actionLoading ? (isProjectSupervisor ? "COMPLETING..." : "ENDING SHIFT...") : "YES, ALL SECURED"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ZevversScreen>
  );
}
