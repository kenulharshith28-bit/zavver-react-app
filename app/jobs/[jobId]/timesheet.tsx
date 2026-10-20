import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import {
  Card,
  EmptyState,
  ErrorState,
  GradientButton,
  LoadingState,
  StatusPill,
  ZevversScreen,
} from "../../../src/components/ZevversChrome";
import ProjectTaskChecklist from "../../../src/components/ProjectTaskChecklist";
import { useZoneActivityLogger } from "../../../src/hooks/useZoneActivityLogger";
import {
  startBackgroundGPS,
  stopBackgroundGPS,
} from "../../../src/services/backgroundLocationService";
import {
  assessWorkZone,
  watchGPSFixes,
  type GPSFix,
  type LiveGPSDetails,
  type ZoneAssessment,
  type WorkZone,
} from "../../../src/services/gpsService";
import {
  completeProjectTask,
  loadProjectTasks,
} from "../../../src/services/projectTasksService";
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
import type { ProjectTask } from "../../../src/types/projectTasks";
import { getMobileSessionToken } from "../../../src/utils/currentUser";
import { activityEventLabel, initialConfirmedZoneState, savedZoneEventKeys } from "../../../src/utils/zoneActivity";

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

function formatCoordinate(value: number | null) {
  return value == null || !Number.isFinite(value)
    ? "-"
    : value.toFixed(6);
}

function formatMetres(value: number | null) {
  return value == null || !Number.isFinite(value)
    ? "-"
    : `${Math.round(value)} m`;
}

function formatGPSDate(value: number | null) {
  if (!value) {
    return "-";
  }

  return new Date(value).toLocaleTimeString("en-AU", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

function zoneAssessmentLabel(value: ZoneAssessment["state"] | null) {
  if (value === "inside") {
    return "Inside Zone";
  }

  if (value === "outside") {
    return "Outside Zone";
  }

  if (value === "uncertain") {
    return "GPS Uncertain";
  }

  if (value === "unavailable") {
    return "Zone Unavailable";
  }

  return "Checking GPS";
}

function trackingLabel(value: LiveGPSDetails["tracking"]) {
  if (value === "requesting") {
    return "Requesting";
  }

  if (value === "live") {
    return "Live";
  }

  if (value === "error") {
    return "Error";
  }

  return "Idle";
}

function timestampFromTime(value: string | null, fallbackDate: string | null) {
  if (!value) {
    return null;
  }

  const date =
    value.includes("T") || !fallbackDate
      ? new Date(value)
      : new Date(`${fallbackDate}T${value}`);

  return Number.isNaN(date.getTime())
    ? null
    : date.getTime();
}

function runtimeIntoData(previous: TimesheetData, runtime: TimesheetRuntime): TimesheetData {
  return {
    ...previous,
    review: runtime.review,
    breaks: runtime.breaks,
    // Activity rows are append-only; concurrent refreshes must not hide newer logs.
    activityLogs: Array.from(new Map(
      [...previous.activityLogs, ...runtime.activityLogs].map((log) => [log.id, log]),
    ).values()),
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

export default function TimesheetScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const jobId = firstParam(params.jobId);
  const occurrenceId = firstParam(params.occurrenceId);
  const [data, setData] = useState<TimesheetData | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState("");
  const [zoneLogError, setZoneLogError] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [projectTasks, setProjectTasks] = useState<ProjectTask[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksError, setTasksError] = useState("");
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [workZone, setWorkZone] = useState<WorkZone | null>(null);
  const [liveLocation, setLiveLocation] = useState(initialLiveLocation);
  const [liveZoneAssessment, setLiveZoneAssessment] = useState<ZoneAssessment | null>(null);
  const [gpsStartupBlocked, setGpsStartupBlocked] = useState(false);
  const gpsWatcher = useRef<{ remove: () => void } | null>(null);

  const loadTasks = useCallback(
    async (
      projectId: string,
      reviewId: string,
    ) => {
      try {
        setTasksLoading(true);
        setTasksError("");

        setProjectTasks(
          await loadProjectTasks(
            projectId,
            reviewId,
          ),
        );
      } catch (caught) {
        console.error(
          "Timesheet task loading failed:",
          caught,
        );
        setProjectTasks([]);
        setTasksError(caught instanceof Error ? caught.message : "Unable to load project tasks.");
      } finally {
        setTasksLoading(false);
      }
    },
    [],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setGpsStartupBlocked(false);
    setLiveLocation(initialLiveLocation());
    setLiveZoneAssessment(null);
    setZoneLogError(null);

    try {
      if (!jobId || !occurrenceId) {
        throw new Error("Timesheet details are missing.");
      }

      const result = await startOrLoadTimesheet(jobId, occurrenceId);
      setData(result);
      void loadTasks(
        result.project.id,
        result.review.id,
      );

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
    loadTasks,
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

    console.log("[ZONE ASSESSED]", {
      state: assessment.state,
      distance: assessment.distanceMetres,
      accuracy: assessment.accuracyMetres,
      timestamp: fix.timestamp,
    });

    setLiveZoneAssessment(
      assessment,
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
        data.review.signInTime &&
        !loading &&
        !data.review.signOutTime,
    );

  useEffect(() => {
    if (!data?.review.id) {
      return;
    }

    if (timesheetActive) {
      void startBackgroundGPS().catch((caught) => {
        console.error(
          "Background GPS start failed:",
          caught,
        );
      });
      return;
    }

    void stopBackgroundGPS().catch((caught) => {
      console.error(
        "Background GPS stop failed:",
        caught,
      );
    });
  }, [
    data?.review.id,
    timesheetActive,
  ]);

  useEffect(() => {
    let active =
      true;

    if (
      !timesheetActive ||
      !workZone ||
      gpsStartupBlocked
    ) {
      stopGPSWatcher();
      return;
    }

    async function startTracking() {
      try {
        stopGPSWatcher();

        // Start continuous tracking independently of a one-time GPS request.
        const subscription =
          await watchGPSFixes(
            (nextFix) => {
              if (!active) {
                return;
              }

              applyGPSFix(
                nextFix,
              );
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
              setLiveZoneAssessment(
                null,
              );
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

        const message =
          caught instanceof Error
            ? caught.message
            : "Unable to start GPS tracking.";
        const permissionDenied =
          /permission denied/i.test(
            message,
          );

        setLiveLocation((current) => ({
          ...current,
          insideZone:
            null,
          tracking:
            "error",
        }));

        setLiveZoneAssessment({
          state:
            "unavailable",
          distanceMetres:
            null,
          accuracyMetres:
            null,
          message:
            permissionDenied
              ? "Location access is blocked. Enable it in your browser or phone settings."
              : message,
        });

        if (permissionDenied) {
          setGpsStartupBlocked(
            true,
          );
          return;
        }

        console.error(
          "Timesheet GPS tracking failed:",
          caught,
        );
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
    gpsStartupBlocked,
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
      data?.activityLogs ?? [],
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
    latitude:
      liveLocation.latitude,
    longitude:
      liveLocation.longitude,
    accuracy:
      liveLocation.accuracyMetres,
    timestamp:
      liveLocation.updatedAt,
    assessmentState:
      liveZoneAssessment?.state ?? null,
    initialConfirmedState:
      loggerInitialState,
    savedEventKeys: savedZoneEventKeys(data?.activityLogs ?? []),
    onError: setZoneLogError,
    onLogged:
      () => {
        if (data?.review.id) {
          void refreshFromRuntime(
            data.review.id,
          ).catch((caught) => {
            console.error("Timesheet activity refresh failed after a confirmed zone save.");
            setError(caught instanceof Error ? caught.message : "Zone event saved; unable to refresh activity logs.");
          });
        }
      },
  });

  const sortedLogs = useMemo(
    () =>
      data?.activityLogs
        .slice()
        .sort((a, b) => new Date(a.eventTime).getTime() - new Date(b.eventTime).getTime()) ?? [],
    [data],
  );

  const signInTime =
    data?.review.signInTime ??
    null;
  const signOutTime =
    data?.review.signOutTime ??
    null;
  const statusText =
    signOutTime
      ? "Completed"
      : "Active";
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!signInTime || signOutTime) {
      return;
    }

    const interval = setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => clearInterval(interval);
  }, [
    signInTime,
    signOutTime,
  ]);

  const timerDate =
    data?.review.scheduledDate ?? data?.occurrence.date ?? null;
  const timerStart =
    timestampFromTime(
      signInTime,
      timerDate,
    );
  let timerEnd =
    signOutTime
      ? timestampFromTime(
          signOutTime,
          timerDate,
        )
      : now;

  if (timerEnd != null && timerStart != null && timerEnd < timerStart && signOutTime && !signOutTime.includes("T")) {
    timerEnd += 24 * 60 * 60 * 1000;
  }

  const elapsedSeconds =
    timerStart == null
      ? 0
      : Math.max(0, Math.floor(((timerEnd ?? now) - timerStart) / 1000));

  const hours =
    String(Math.floor(elapsedSeconds / 3600)).padStart(2, "0");
  const minutes =
    String(Math.floor((elapsedSeconds % 3600) / 60)).padStart(2, "0");
  const seconds =
    String(elapsedSeconds % 60).padStart(2, "0");
  const breakCount =
    data?.breaks.length ??
    0;
  const gpsStatus =
    liveZoneAssessment?.state ??
    null;
  const gpsTestRows = [
    {
      label:
        "Your Latitude",
      value:
        formatCoordinate(
          liveLocation.latitude,
        ),
    },
    {
      label:
        "Your Longitude",
      value:
        formatCoordinate(
          liveLocation.longitude,
        ),
    },
    {
      label:
        "Site Latitude",
      value:
        formatCoordinate(
          workZone?.latitude ?? null,
        ),
    },
    {
      label:
        "Site Longitude",
      value:
        formatCoordinate(
          workZone?.longitude ?? null,
        ),
    },
    {
      label:
        "Distance",
      value:
        formatMetres(
          liveZoneAssessment?.distanceMetres ?? null,
        ),
    },
    {
      label:
        "Accuracy",
      value:
        formatMetres(
          liveLocation.accuracyMetres,
        ),
    },
    {
      label:
        "Allowed Radius",
      value:
        formatMetres(
          workZone?.radiusMetres ?? null,
        ),
    },
    {
      label:
        "Last Updated",
      value:
        formatGPSDate(
          liveLocation.updatedAt,
        ),
    },
    {
      label:
        "Tracking",
      value:
        trackingLabel(
          liveLocation.tracking,
        ),
    },
  ];

  async function refreshFromRuntime(reviewId: string) {
    if (!data) {
      return;
    }

    const runtime = await refreshTimesheetRuntime(reviewId);
    setData((current) => current?.review.id === reviewId ? runtimeIntoData(current, runtime) : current);
    setError("");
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
      setData((current) => current?.review.id === runtime.review.id ? runtimeIntoData(current, runtime) : current);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to update break.");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleCompleteTask(task: ProjectTask) {
    if (
      !data ||
      task.status === "completed" ||
      updatingTaskId
    ) {
      return;
    }

    try {
      setUpdatingTaskId(task.id);

      await completeProjectTask(
        task.id,
        data.review.id,
      );

      await loadTasks(
        data.project.id,
        data.review.id,
      );
    } catch (caught) {
      Alert.alert(
        "Unable to complete task",
        caught instanceof Error
          ? caught.message
          : "Please try again.",
      );
    } finally {
      setUpdatingTaskId(null);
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

          <View style={styles.timeStartedCard}>
            <View style={styles.timeStartedHeader}>
              <Ionicons color="#1E2A5A" name="time-outline" size={14} />
              <Text style={styles.timeStartedTitle}>Time Started</Text>
            </View>

            <Text style={styles.digitalTimer}>
              {hours} : {minutes} : {seconds}
            </Text>

            <View style={styles.timerLabelsRow}>
              <Text style={styles.timerLabelSmall}>Hours</Text>
              <Text style={styles.timerLabelSmall}>Minutes</Text>
              <Text style={styles.timerLabelSmall}>Seconds</Text>
            </View>

            <View style={styles.timerDivider} />

            <View style={styles.timerInfoRow}>
              <View style={styles.timerInfoItem}>
                <Ionicons color="#6C7A9C" name="calendar-outline" size={16} />
                <Text style={styles.timerInfoLabel}>Sign In</Text>
                <Text style={styles.timerInfoValue}>{formatTime(signInTime)}</Text>
              </View>

              <View style={styles.timerInfoSeparator} />

              <View style={styles.timerInfoItem}>
                <MaterialCommunityIcons
                  color="#6C7A9C"
                  name="chart-timeline-variant"
                  size={16}
                />
                <Text style={styles.timerInfoLabel}>Status</Text>
                <Text
                  style={[
                    styles.timerInfoValue,
                    {
                      color: signOutTime ? "#00A884" : "#2C5CC5",
                    },
                  ]}
                >
                  {statusText}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.breakCard}>
            <View style={styles.breakLeft}>
              <View style={styles.breakIconWrap}>
                <MaterialCommunityIcons color="#6A5AE0" name="coffee-outline" size={18} />
              </View>

              <View style={styles.breakCopy}>
                <Text style={styles.breakTitle}>Break</Text>
                <Text style={styles.breakSubtitle}>
                  {breakCount > 0
                    ? `${breakCount} break${breakCount > 1 ? "s" : ""} recorded`
                    : "No break started yet"}
                </Text>
              </View>
            </View>

            {!signOutTime ? (
              <Pressable
                accessibilityRole="button"
                disabled={actionLoading}
                onPress={() => void toggleBreak()}
                style={[
                  styles.breakButtonSmall,
                  actionLoading && styles.breakButtonSmallDisabled,
                ]}
              >
                <Text style={styles.breakButtonSmallText}>
                  {actionLoading
                    ? "UPDATING..."
                    : activeBreak
                      ? "END BREAK"
                      : "+ START BREAK"}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <Card style={styles.gpsTestCard}>
            <View style={styles.gpsTestHeader}>
              <View>
                <Text style={styles.sectionTitle}>GPS Test</Text>
                <Text style={styles.sectionHint}>Latitude and longitude</Text>
              </View>
              <View
                style={[
                  styles.gpsStatusBadge,
                  gpsStatus === "inside" && styles.gpsStatusInside,
                  gpsStatus === "outside" && styles.gpsStatusOutside,
                ]}
              >
                <Text
                  style={[
                    styles.gpsStatusText,
                    gpsStatus === "inside" && styles.gpsStatusTextInside,
                    gpsStatus === "outside" && styles.gpsStatusTextOutside,
                  ]}
                >
                  {zoneAssessmentLabel(gpsStatus)}
                </Text>
              </View>
            </View>

            <View style={styles.gpsTestGrid}>
              {gpsTestRows.map((item) => (
                <View
                  key={item.label}
                  style={styles.gpsTestRow}
                >
                  <Text style={styles.gpsTestLabel}>{item.label}</Text>
                  <Text style={styles.gpsTestValue}>{item.value}</Text>
                </View>
              ))}
            </View>
          </Card>

          <Card>
            <ProjectTaskChecklist
              error={tasksError}
              loading={tasksLoading}
              onComplete={(task) => void handleCompleteTask(task)}
              tasks={projectTasks}
              updatingTaskId={updatingTaskId}
            />
          </Card>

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
            {zoneLogError ? <Text style={styles.logNote}>{zoneLogError}</Text> : null}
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
