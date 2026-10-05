import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import {
  Card,
  EmptyState,
  ErrorState,
  GradientButton,
  LoadingState,
  StatusPill,
  ZevversScreen,
} from "../../../src/components/ZevversChrome";
import { useZoneActivityLogger } from "../../../src/hooks/useZoneActivityLogger";
import {
  assessWorkZone,
  getFreshGPSFix,
  watchGPSFixes,
  type GPSFix,
  type LiveGPSDetails,
  type WorkZone,
} from "../../../src/services/gpsService";
import {
  endTimesheetBreak,
  loadTimesheetWorkZone,
  refreshTimesheetRuntime,
  startOrLoadTimesheet,
  startTimesheetBreak,
} from "../../../src/services/timesheetService";
import { styles } from "../../../src/styles/TimesheetScreen.styles";
import { colors } from "../../../src/styles/zavverTheme";
import type {
  TimesheetActivityLog,
  TimesheetData,
  TimesheetRuntime,
} from "../../../src/types/timesheet";
import { getMobileSessionToken } from "../../../src/utils/currentUser";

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
  const minutes = Math.max(0, Math.round(Number(value || 0) * 60));
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

function normaliseEventType(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function runtimeIntoData(previous: TimesheetData, runtime: TimesheetRuntime): TimesheetData {
  return {
    ...previous,
    review: runtime.review,
    breaks: runtime.breaks,
    activityLogs: runtime.activityLogs,
  };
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

function initialLiveLocation(): Pick<
  LiveGPSDetails,
  "latitude" | "longitude" | "accuracyMetres" | "insideZone" | "tracking" | "updatedAt"
> {
  return {
    latitude: null,
    longitude: null,
    accuracyMetres: null,
    insideZone: null,
    tracking: "idle",
    updatedAt: null,
  };
}

function initialConfirmedZoneState(data: TimesheetData | null) {
  if (!data) {
    return null;
  }

  const logs =
    data.activityLogs
      .slice()
      .sort((a, b) => new Date(a.eventTime).getTime() - new Date(b.eventTime).getTime());

  for (let index = logs.length - 1; index >= 0; index -= 1) {
    const eventType =
      logs[index].eventType.toLowerCase();

    if (eventType === "zone_exit") {
      return false;
    }

    if (
      eventType === "zone_enter" ||
      eventType === "sign_in"
    ) {
      return true;
    }
  }

  return data.review.signInTime &&
    !data.review.signOutTime
    ? true
    : null;
}

export default function TimesheetScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const jobId = firstParam(params.jobId);
  const occurrenceId = firstParam(params.occurrenceId);
  const [data, setData] = useState<TimesheetData | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState("");
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [workZone, setWorkZone] = useState<WorkZone | null>(null);
  const [liveLocation, setLiveLocation] = useState(initialLiveLocation);
  const gpsWatcher = useRef<{ remove: () => void } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      if (!jobId || !occurrenceId) {
        throw new Error("Timesheet details are missing.");
      }

      const result = await startOrLoadTimesheet(jobId, occurrenceId);
      setData(result);

      const [
        zoneResult,
        tokenResult,
      ] = await Promise.allSettled([
        loadTimesheetWorkZone(jobId),
        getMobileSessionToken(),
      ]);

      if (
        zoneResult.status === "fulfilled"
      ) {
        setWorkZone(
          zoneResult.value,
        );
      } else {
        setWorkZone(
          null,
        );
        console.error(
          "Unable to load Timesheet work zone:",
          zoneResult.reason,
        );
      }

      if (
        tokenResult.status === "fulfilled"
      ) {
        setSessionToken(
          tokenResult.value,
        );
      } else {
        setSessionToken(
          null,
        );
        console.error(
          "Unable to load mobile session token:",
          tokenResult.reason,
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load Timesheet.");
    } finally {
      setLoading(false);
    }
  }, [
    jobId,
    occurrenceId,
  ]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const stopGPSWatcher = useCallback(() => {
    gpsWatcher.current?.remove();
    gpsWatcher.current =
      null;
  }, []);

  const applyGPSFix = useCallback((
    fix: GPSFix,
  ) => {
    if (!workZone) {
      return;
    }

    const assessment =
      assessWorkZone(
        workZone,
        fix,
      );

    setLiveLocation({
      latitude:
        fix.latitude,
      longitude:
        fix.longitude,
      accuracyMetres:
        assessment.accuracyMetres,
      insideZone:
        assessment.state === "inside"
          ? true
          : assessment.state === "outside"
            ? false
            : null,
      tracking:
        "live",
      updatedAt:
        fix.timestamp,
    });
  }, [
    workZone,
  ]);

  const timesheetActive =
    Boolean(
      data?.review.id &&
        !data.review.signOutTime,
    );

  useEffect(() => {
    let active =
      true;

    if (
      !timesheetActive ||
      !workZone
    ) {
      stopGPSWatcher();
      return;
    }

    async function startTracking() {
      try {
        const fix =
          await getFreshGPSFix();

        if (!active) {
          return;
        }

        applyGPSFix(
          fix,
        );

        stopGPSWatcher();

        const subscription =
          await watchGPSFixes(
            (nextFix) => {
              if (active) {
                applyGPSFix(
                  nextFix,
                );
              }
            },
            (message) => {
              if (!active) {
                return;
              }

              console.error(
                "Timesheet GPS tracking error:",
                message,
              );

              setLiveLocation((current) => ({
                ...current,
                insideZone:
                  null,
                tracking:
                  "error",
              }));
            },
          );

        if (active) {
          gpsWatcher.current =
            subscription;
        } else {
          subscription.remove();
        }
      } catch (caught) {
        if (!active) {
          return;
        }

        console.error(
          "Timesheet GPS tracking failed:",
          caught,
        );

        setLiveLocation((current) => ({
          ...current,
          insideZone:
            null,
          tracking:
            "error",
        }));
      }
    }

    void startTracking();

    return () => {
      active =
        false;
      stopGPSWatcher();
    };
  }, [
    applyGPSFix,
    stopGPSWatcher,
    timesheetActive,
    workZone,
  ]);

  const activeBreak = useMemo(
    () => data?.breaks.find((item) => !item.breakEndTime) ?? null,
    [data],
  );

  const loggerInitialState = useMemo(
    () => initialConfirmedZoneState(
      data,
    ),
    [data],
  );

  useZoneActivityLogger({
    enabled:
      timesheetActive,
    token:
      sessionToken,
    reviewId:
      data?.review.id ??
      null,
    insideZone:
      liveLocation.insideZone,
    latitude:
      liveLocation.latitude,
    longitude:
      liveLocation.longitude,
    accuracy:
      liveLocation.accuracyMetres,
    initialConfirmedState:
      loggerInitialState,
  });

  const sortedLogs = useMemo(
    () =>
      data?.activityLogs
        .slice()
        .sort((a, b) => new Date(a.eventTime).getTime() - new Date(b.eventTime).getTime()) ?? [],
    [data],
  );

  async function refreshFromRuntime(reviewId: string) {
    if (!data) {
      return;
    }

    const runtime = await refreshTimesheetRuntime(reviewId);
    setData(runtimeIntoData(data, runtime));
  }

  async function toggleBreak() {
    if (!data) {
      return;
    }

    setActionLoading(true);
    setError("");

    try {
      const runtime = activeBreak
        ? await endTimesheetBreak(data.review.id)
        : await startTimesheetBreak(data.review.id);
      setData(runtimeIntoData(data, runtime));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to update break.");
    } finally {
      setActionLoading(false);
    }
  }

  function openInspection(type: "pre" | "post") {
    if (!jobId || !occurrenceId || !data) {
      return;
    }

    router.push({
      pathname: "/jobs/[jobId]/inspection/[type]",
      params: {
        jobId,
        occurrenceId,
        reviewId: data.review.id,
        type,
      },
    });
  }

  function openComplete() {
    if (!jobId || !occurrenceId || !data) {
      return;
    }

    router.push({
      pathname: "/jobs/[jobId]/complete",
      params: {
        jobId,
        occurrenceId,
        reviewId: data.review.id,
      },
    });
  }

  return (
    <ZevversScreen
      onBack={() => router.back()}
      showBack
      subtitle="TRACK WORK TIME AND INSPECTIONS"
      title="Timesheet"
    >
      {loading ? <LoadingState label="Loading Timesheet..." /> : null}
      {error ? (
        <ErrorState
          message={error}
          onRetry={() => (data ? void refreshFromRuntime(data.review.id) : void load())}
        />
      ) : null}

      {!loading && data ? (
        <>
          <Card style={styles.projectCard}>
            <View style={styles.projectTop}>
              <View>
                <Text style={styles.projectCode}>{data.project.code}</Text>
                <Text style={styles.projectTitle}>{data.project.title}</Text>
              </View>
              <StatusPill
                label={data.review.status}
                tone={data.review.status === "Complete" ? "teal" : "warning"}
              />
            </View>
            <Text style={styles.projectMeta}>
              <Ionicons color={colors.muted} name="calendar-outline" size={13} />{" "}
              {formatDate(data.occurrence.date)}
            </Text>
            <Text style={styles.projectMeta}>
              <Ionicons color={colors.muted} name="location-outline" size={13} />{" "}
              {data.project.address}
            </Text>
          </Card>

          <Card style={styles.timerCard}>
            <View style={styles.timerIcon}>
              <Ionicons color={colors.surface} name="timer-outline" size={27} />
            </View>
            <Text style={styles.timerLabel}>Working Time</Text>
            <Text style={styles.timerValue}>{formatHours(data.review.workingHours)}</Text>
            <View style={styles.timeGrid}>
              <View style={styles.timeCell}>
                <Text style={styles.timeLabel}>Sign In</Text>
                <Text style={styles.timeValue}>{formatTime(data.review.signInTime)}</Text>
              </View>
              <View style={styles.timeCell}>
                <Text style={styles.timeLabel}>Sign Out</Text>
                <Text style={styles.timeValue}>{formatTime(data.review.signOutTime)}</Text>
              </View>
              <View style={styles.timeCell}>
                <Text style={styles.timeLabel}>Breaks</Text>
                <Text style={styles.timeValue}>{data.breaks.length}</Text>
              </View>
            </View>
          </Card>

          <View style={styles.actionRow}>
            <GradientButton
              disabled={actionLoading || data.review.signOutTime != null}
              icon={activeBreak ? "play" : "pause"}
              label={
                actionLoading
                  ? "UPDATING..."
                  : activeBreak
                    ? "END BREAK"
                    : "START BREAK"
              }
              onPress={() => void toggleBreak()}
            />
          </View>

          <Card>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Inspections</Text>
              <Text style={styles.sectionHint}>Photos and remarks</Text>
            </View>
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
                  <Pressable
                    accessibilityRole="button"
                    key={type}
                    onPress={() => openInspection(type)}
                    style={styles.inspectionCard}
                  >
                    <View style={styles.inspectionIcon}>
                      <Ionicons color={colors.navy} name="camera-outline" size={18} />
                    </View>
                    <Text style={styles.inspectionTitle}>
                      {type === "pre" ? "Pre Inspection" : "Post Inspection"}
                    </Text>
                    <Text style={styles.inspectionMeta}>{count} photos</Text>
                    <Text numberOfLines={2} style={styles.inspectionRemarks}>
                      {remarks || "No remarks recorded."}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>

          <Card>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Work & Location Logs</Text>
              <Text style={styles.sectionHint}>{sortedLogs.length} logs</Text>
            </View>
            {sortedLogs.length ? (
              sortedLogs.map((log) => (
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
                    {log.insideZone === false ? "Outside" : "Inside"}
                  </Text>
                </View>
              ))
            ) : (
              <EmptyState
                icon="time-outline"
                title="No logs recorded yet."
              />
            )}
          </Card>

          <Card>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Reference</Text>
            </View>
            <Text style={styles.reference}>
              {data.project.remarks || "No project reference or remarks have been provided."}
            </Text>
          </Card>

          <GradientButton
            danger
            disabled={actionLoading}
            icon="checkmark-circle"
            label="END / COMPLETE JOB"
            onPress={openComplete}
          />
        </>
      ) : null}

      {!loading && !error && !data ? <EmptyState title="Timesheet unavailable." /> : null}
    </ZevversScreen>
  );
}
