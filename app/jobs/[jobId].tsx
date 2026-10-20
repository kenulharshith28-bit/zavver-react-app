import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Modal, Pressable, Text, View } from "react-native";

import {
  Card,
  EmptyState,
  ErrorState,
  GradientButton,
  LoadingState,
  StatusPill,
  ZevversScreen,
} from "../../src/components/ZevversChrome";
import ProjectTaskChecklist from "../../src/components/ProjectTaskChecklist";
import {
  assessWorkZone,
  distanceMetres as calculateDistanceMetres,
  getFreshGPSFix,
  validWorkZone,
  watchGPSFixes,
  type GPSFix,
  type LiveGPSDetails,
  type WorkZone,
  type ZoneAssessment,
} from "../../src/services/gpsService";
import { getJobDetails } from "../../src/services/jobDetailsService";
import {
  completeProjectTask,
  getProjectTasks,
  previewProjectTasks,
} from "../../src/services/projectTasksService";
import { styles } from "../../src/styles/JobDetailsScreen.styles";
import { colors } from "../../src/styles/zavverTheme";
import type { JobDetailsData } from "../../src/types/jobDetails";
import type { ProjectTask } from "../../src/types/projectTasks";

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function timeToMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return Number(hours || 0) * 60 + Number(minutes || 0);
}

function formatDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatTime(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toLocaleTimeString("en-AU", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatDuration(startTime: string, endTime: string) {
  const start = timeToMinutes(startTime);
  let end = timeToMinutes(endTime);

  if (end < start) {
    end += 24 * 60;
  }

  const diff = Math.max(0, end - start);
  const hours = Math.floor(diff / 60);
  const minutes = diff % 60;

  if (hours > 0 && minutes > 0) {
    return `${hours}h ${minutes}m`;
  }

  if (hours > 0) {
    return `${hours} Hours`;
  }

  return `${minutes} mins`;
}

function numberOrNull(value: number | null | undefined) {
  const numberValue = value == null ? null : Number(value);
  return numberValue != null && Number.isFinite(numberValue) ? numberValue : null;
}

function formatCoordinate(value: number | null) {
  return value == null ? "-" : value.toFixed(6);
}

function formatMetres(value: number | null) {
  return value == null ? "-" : `${Math.round(value)} m`;
}

function formatAccuracy(value: number | null) {
  return value == null || !Number.isFinite(value) ? "-" : `+/-${Math.round(value)} m`;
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

function zoneStatusLabel(value: LiveGPSDetails["insideZone"]) {
  if (value === true) {
    return "Inside";
  }

  if (value === false) {
    return "Outside";
  }

  return "Uncertain";
}

function initialGPSDetails(): LiveGPSDetails {
  return {
    latitude: null,
    longitude: null,
    siteLatitude: null,
    siteLongitude: null,
    distanceMetres: null,
    accuracyMetres: null,
    allowedRadiusMetres: null,
    updatedAt: null,
    tracking: "idle",
    insideZone: null,
  };
}

function getDistanceFromSite(
  fix: GPSFix,
  siteLatitude: number | null,
  siteLongitude: number | null,
  assessment: ZoneAssessment,
) {
  if (assessment.distanceMetres != null) {
    return assessment.distanceMetres;
  }

  if (siteLatitude == null || siteLongitude == null) {
    return null;
  }

  return calculateDistanceMetres(
    siteLatitude,
    siteLongitude,
    fix.latitude,
    fix.longitude,
  );
}

export default function JobDetailsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const jobId = firstParam(params.jobId);
  const occurrenceId = firstParam(params.occurrenceId);
  const reviewId = firstParam(params.reviewId) ?? firstParam(params.review);
  const [details, setDetails] = useState<JobDetailsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [projectTasks, setProjectTasks] = useState<ProjectTask[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksError, setTasksError] = useState("");
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [gpsMessage, setGpsMessage] = useState("");
  const [isInsideRange, setIsInsideRange] = useState(false);
  const [gpsDetails, setGpsDetails] = useState<LiveGPSDetails>(initialGPSDetails);
  const [teamOpen, setTeamOpen] = useState(false);
  const gpsWatcher = useRef<{ remove: () => void } | null>(null);

  const siteLatitude = numberOrNull(details?.project.latitude);
  const siteLongitude = numberOrNull(details?.project.longitude);
  const allowedRadiusMetres = numberOrNull(details?.project.zoneRadius);

  const zone = useMemo<WorkZone | null>(() => {
    const project = details?.project;

    if (!project) {
      return null;
    }

    const candidate: WorkZone = {
      latitude: numberOrNull(project.latitude),
      longitude: numberOrNull(project.longitude),
      radiusMetres: numberOrNull(project.zoneRadius),
      zonePolygon: project.zonePolygon,
    };

    return validWorkZone(candidate) ? candidate : null;
  }, [details]);

  const displayedGPSDetails: LiveGPSDetails = {
    ...gpsDetails,
    siteLatitude,
    siteLongitude,
    allowedRadiusMetres,
  };

  const stopGPSWatcher = useCallback(() => {
    gpsWatcher.current?.remove();
    gpsWatcher.current = null;
  }, []);

  const loadTasks = useCallback(
    async (
      projectId: string,
      jobReviewId: string | undefined,
    ) => {
      try {
        setTasksLoading(true);
        setTasksError("");

        setProjectTasks(
          jobReviewId
            ? await getProjectTasks(
                projectId,
                jobReviewId,
              )
            : await previewProjectTasks(
                projectId,
              ),
        );
      } catch (caught) {
        console.error(
          "Task loading failed:",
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

  function applyGPSFix(fix: GPSFix) {
    if (!zone) {
      return false;
    }

    const assessment = assessWorkZone(zone, fix);
    const insideZone =
      assessment.state === "inside";
    const zoneState =
      assessment.state === "inside"
        ? true
        : assessment.state === "outside"
          ? false
          : null;

    setIsInsideRange(insideZone);
    setGpsDetails({
      latitude: fix.latitude,
      longitude: fix.longitude,
      siteLatitude,
      siteLongitude,
      distanceMetres: getDistanceFromSite(
        fix,
        siteLatitude,
        siteLongitude,
        assessment,
      ),
      accuracyMetres: assessment.accuracyMetres,
      allowedRadiusMetres,
      updatedAt: fix.timestamp,
      tracking: "live",
      insideZone:
        zoneState,
    });
    setGpsMessage(
      insideZone
        ? `Distance verified. GPS accuracy: ${formatAccuracy(fix.accuracyMetres)}.`
        : assessment.message,
    );

    return insideZone;
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      if (!jobId || !occurrenceId) {
        throw new Error("Scheduled job information is missing.");
      }

      const nextDetails = await getJobDetails(jobId, occurrenceId);
      setDetails(nextDetails);
      void loadTasks(
        nextDetails.project.id,
        reviewId,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load job.");
    } finally {
      setLoading(false);
    }
  }, [
    jobId,
    loadTasks,
    occurrenceId,
    reviewId,
  ]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return stopGPSWatcher;
    }, [
      load,
      stopGPSWatcher,
    ]),
  );

  useEffect(() => {
    if (!zone) {
      stopGPSWatcher();
    }
  }, [
    stopGPSWatcher,
    zone,
  ]);

  async function startLiveGPSDetails() {
    setGpsMessage("");
    setGpsDetails((current) => ({
      ...current,
      siteLatitude,
      siteLongitude,
      allowedRadiusMetres,
      tracking: "requesting",
    }));

    try {
      if (!zone) {
        setGpsMessage("Site coordinates or radius missing - contact the administrator.");
        setIsInsideRange(false);
        setGpsDetails((current) => ({
          ...current,
          siteLatitude,
          siteLongitude,
          allowedRadiusMetres,
          tracking: "error",
          insideZone: null,
        }));
        return;
      }

      const fix = await getFreshGPSFix();
      applyGPSFix(fix);

      stopGPSWatcher();
      gpsWatcher.current = await watchGPSFixes(
        applyGPSFix,
        (message) => {
          setIsInsideRange(false);
          setGpsDetails((current) => ({
            ...current,
            tracking: "error",
            insideZone: false,
          }));
          setGpsMessage(message);
        },
      );
    } catch (caught) {
      setIsInsideRange(false);
      setGpsDetails((current) => ({
        ...current,
        tracking: "error",
        insideZone: false,
      }));
      setGpsMessage(caught instanceof Error ? caught.message : "Unable to verify GPS.");
    }
  }

  async function enableLocation() {
    await startLiveGPSDetails();
  }

  async function startJob() {
    if (!details || !jobId || !occurrenceId) {
      return;
    }

    setStarting(true);

    try {
      if (zone) {
        const fix = await getFreshGPSFix();
        const assessment = assessWorkZone(zone, fix);
        const insideZone = applyGPSFix(fix);

        if (!insideZone) {
          throw new Error(assessment.message);
        }
      }

      router.push({
        pathname: "/jobs/[jobId]/timesheet",
        params: {
          jobId,
          occurrenceId,
        },
      });
    } catch (caught) {
      setGpsDetails((current) => ({
        ...current,
        tracking: "error",
        insideZone: false,
      }));
      setGpsMessage(caught instanceof Error ? caught.message : "Unable to verify GPS.");
    } finally {
      setStarting(false);
    }
  }

  async function handleCompleteTask(task: ProjectTask) {
    if (
      !details ||
      !reviewId ||
      task.status === "completed" ||
      updatingTaskId
    ) {
      return;
    }

    try {
      setUpdatingTaskId(task.id);

      await completeProjectTask(
        task.id,
        reviewId,
      );

      await loadTasks(
        details.project.id,
        reviewId,
      );
    } catch (caught) {
      Alert.alert(
        "Task Update Failed",
        caught instanceof Error
          ? caught.message
          : "Unable to update task.",
      );
    } finally {
      setUpdatingTaskId(null);
    }
  }

  const duration = details
    ? formatDuration(details.occurrence.startTime, details.occurrence.endTime)
    : "-";

  return (
    <ZevversScreen
      onBack={() => router.push("/jobs")}
      showBack
      subtitle="CLEANER SPACES BRIGHTER TOMORROW"
      title={details?.project.code ?? "Job"}
    >
      {loading ? <LoadingState label="Loading Job..." /> : null}
      {error ? (
        <ErrorState
          message={error}
          onRetry={() => void load()}
        />
      ) : null}
      {!loading && details ? (
        <>
          <Card style={styles.headingCard}>
            <Text style={styles.projectName}>{details.project.title}</Text>
            <View style={styles.badges}>
              <Text style={styles.typeBadge}>{details.project.type}</Text>
              <StatusPill
                label="Scheduled"
                tone="teal"
              />
            </View>
          </Card>

          <Card style={styles.infoGrid}>
            {[
              ["Date", formatDate(details.occurrence.date), "calendar-outline"],
              ["Start Time", formatTime(details.occurrence.startTime), "time-outline"],
              ["Location", details.project.address, "location-outline"],
              ["Hours Assigned", duration, "hourglass-outline"],
            ].map(([label, value, icon]) => (
              <View
                key={label}
                style={styles.infoItem}
              >
                <View style={styles.infoIcon}>
                  <Ionicons
                    color={colors.navy}
                    name={icon as never}
                    size={19}
                  />
                </View>
                <View style={styles.infoCopy}>
                  <Text style={styles.infoLabel}>{label}</Text>
                  <Text style={styles.infoValue}>{value}</Text>
                </View>
              </View>
            ))}
          </Card>

          <LinearGradient
            colors={
              isInsideRange
                ? [
                    "#f1fffc",
                    "#f2fbff",
                  ]
                : [
                    "#fff4f4",
                    "#fff9f9",
                  ]
            }
            style={[
              styles.locationCard,
              isInsideRange ? styles.locationInside : styles.locationOutside,
            ]}
          >
            <View style={styles.locationContent}>
              <View style={styles.locationStatusIcon}>
                <Ionicons
                  color={colors.surface}
                  name="navigate-outline"
                  size={21}
                />
              </View>
              <View style={styles.locationText}>
                <Text style={styles.locationTitle}>
                  {isInsideRange ? "Inside Work Zone" : "Location Not Verified"}
                </Text>
                <Text style={styles.locationDistance}>
                  {!zone
                    ? "Site coordinates or radius missing - contact the administrator."
                    : zone.zonePolygon
                      ? "Polygon work zone active."
                      : `Allowed work zone radius: ${formatMetres(allowedRadiusMetres).replace(" m", " metres")}.`}
                </Text>
                {gpsMessage ? <Text style={styles.gpsMessage}>{gpsMessage}</Text> : null}
              </View>
              <View style={styles.rangeMap}>
                <View style={styles.mapLineOne} />
                <View style={styles.mapLineTwo} />
                <View style={styles.sitePin} />
                <View
                  style={[
                    styles.userDot,
                    isInsideRange ? styles.userInside : styles.userOutside,
                  ]}
                />
              </View>
            </View>
            <View style={styles.gpsDetailsGrid}>
              {[
                {
                  label: "Your Latitude",
                  value: formatCoordinate(displayedGPSDetails.latitude),
                },
                {
                  label: "Your Longitude",
                  value: formatCoordinate(displayedGPSDetails.longitude),
                },
                {
                  label: "Site Latitude",
                  value: formatCoordinate(displayedGPSDetails.siteLatitude),
                },
                {
                  label: "Site Longitude",
                  value: formatCoordinate(displayedGPSDetails.siteLongitude),
                },
                {
                  label: "Distance",
                  value: formatMetres(displayedGPSDetails.distanceMetres),
                },
                {
                  label: "Accuracy",
                  value: formatAccuracy(displayedGPSDetails.accuracyMetres),
                },
                {
                  label: "Allowed Radius",
                  value: formatMetres(displayedGPSDetails.allowedRadiusMetres),
                },
                {
                  label: "Last Updated",
                  value: formatGPSDate(displayedGPSDetails.updatedAt),
                },
                {
                  label: "Tracking",
                  value: trackingLabel(displayedGPSDetails.tracking),
                },
                {
                  label: "Zone Status",
                  value: zoneStatusLabel(displayedGPSDetails.insideZone),
                },
              ].map((item) => (
                <View
                  key={item.label}
                  style={styles.gpsRow}
                >
                  <Text style={styles.gpsLabel}>{item.label}</Text>
                  <Text style={styles.gpsValue}>{item.value}</Text>
                </View>
              ))}
              <View style={styles.trackingRow}>
                <View
                  style={[
                    styles.liveDot,
                    displayedGPSDetails.tracking !== "live" && styles.liveDotIdle,
                  ]}
                />
                <Text style={styles.trackingText}>
                  {displayedGPSDetails.tracking === "live" ? "Live GPS tracking" : "GPS tracking idle"}
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => void enableLocation()}
              style={styles.enableLocation}
            >
              <Text style={styles.enableLocationText}>Enable Location</Text>
            </Pressable>
            <GradientButton
              disabled={starting || Boolean(zone && !isInsideRange)}
              icon="play"
              label={starting ? "VERIFYING GPS..." : "START JOB"}
              onPress={() => void startJob()}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/jobs/[jobId]/timesheet",
                  params: {
                    jobId: jobId ?? "",
                    occurrenceId: occurrenceId ?? "",
                  },
                })
              }
              style={styles.openTimesheet}
            >
              <Text style={styles.openTimesheetText}>View Existing Timesheet</Text>
            </Pressable>
          </LinearGradient>

          <Card>
            <View style={styles.cardHeading}>
              <View style={styles.sectionIcon}>
                <Ionicons
                  color={colors.navy}
                  name="people-outline"
                  size={18}
                />
              </View>
              <View>
                <Text style={styles.cardTitle}>Staff Allocation</Text>
                <Text style={styles.cardSubtitle}>Supervisor and cleaning team</Text>
              </View>
            </View>
            <View style={styles.peopleRow}>
              {details.supervisor ? (
                <View style={styles.person}>
                  <Text style={styles.avatar}>{details.supervisor.name.slice(0, 1)}</Text>
                  <View>
                    <Text style={styles.personName}>{details.supervisor.name}</Text>
                    <Text style={styles.personRole}>Supervisor</Text>
                  </View>
                </View>
              ) : (
                <Text style={styles.muted}>No supervisor assigned.</Text>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={() => setTeamOpen(true)}
                style={styles.moreTeam}
              >
                <Text style={styles.moreTeamText}>+{details.cleaners.length}</Text>
              </Pressable>
            </View>
          </Card>

          <Card>
            <ProjectTaskChecklist
              error={tasksError}
              loading={tasksLoading}
              onComplete={(task) => void handleCompleteTask(task)}
              readOnly={!reviewId}
              tasks={projectTasks}
              updatingTaskId={updatingTaskId}
            />
          </Card>

          <Card>
            <View style={styles.cardHeading}>
              <View style={styles.sectionIcon}>
                <Ionicons
                  color={colors.purple}
                  name="information-circle-outline"
                  size={18}
                />
              </View>
              <Text style={styles.cardTitle}>Reference / Remarks</Text>
            </View>
            <View style={styles.referenceBox}>
              <Text style={styles.referenceText}>
                {details.project.remarks || "No project reference has been added."}
              </Text>
            </View>
          </Card>

          <Modal
            animationType="slide"
            onRequestClose={() => setTeamOpen(false)}
            transparent
            visible={teamOpen}
          >
            <Pressable
              onPress={() => setTeamOpen(false)}
              style={styles.teamOverlay}
            >
              <Pressable style={styles.teamSheet}>
                <View style={styles.teamHandle} />
                <View style={styles.teamSheetHeader}>
                  <View>
                    <Text style={styles.teamSmallTitle}>PROJECT TEAM</Text>
                    <Text style={styles.teamTitle}>Staff Allocation</Text>
                    <Text style={styles.teamSubtitle}>Assigned people for this project</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setTeamOpen(false)}
                    style={styles.teamClose}
                  >
                    <Ionicons
                      color={colors.navy}
                      name="close"
                      size={20}
                    />
                  </Pressable>
                </View>
                {details.cleaners.length ? (
                  details.cleaners.map((cleaner) => (
                    <View
                      key={cleaner.id}
                      style={styles.teamMember}
                    >
                      <Text style={styles.teamAvatar}>{cleaner.name.slice(0, 1)}</Text>
                      <View style={styles.teamMemberInfo}>
                        <Text style={styles.teamMemberName}>{cleaner.name}</Text>
                        <Text style={styles.teamMemberRole}>Cleaner</Text>
                      </View>
                    </View>
                  ))
                ) : (
                  <EmptyState title="No cleaners assigned." />
                )}
              </Pressable>
            </Pressable>
          </Modal>
        </>
      ) : null}
      {!loading && !error && !details ? <EmptyState title="Job information is unavailable." /> : null}
    </ZevversScreen>
  );
}
