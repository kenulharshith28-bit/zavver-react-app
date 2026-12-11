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
import { PropertyConditionCard } from "../../src/components/PropertyConditionCard";
import {
  assessWorkZone,
  distanceMetres as calculateDistanceMetres,
  getFreshGPSFix,
  getVerifiedInsideGPSFix,
  validWorkZone,
  watchGPSFixes,
  type GPSFix,
  type LiveGPSDetails,
  type WorkZone,
  type ZoneAssessment,
} from "../../src/services/gpsService";
import { getJobDetails } from "../../src/services/jobDetailsService";
import {
  setProjectTaskStatus,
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

function formatMetres(value: number | null) {
  return value == null ? "-" : `${Math.round(value)} m`;
}

function formatAccuracy(value: number | null) {
  return value == null || !Number.isFinite(value) ? "-" : `+/-${Math.round(value)} m`;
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

  const isGpsOff = details?.occurrence.isGpsOff === true;
  const siteLatitude = numberOrNull(details?.project.latitude);
  const siteLongitude = numberOrNull(details?.project.longitude);
  const allowedRadiusMetres = numberOrNull(details?.project.zoneRadius);

  const zone = useMemo<WorkZone | null>(() => {
    const project = details?.project;

    if (!project || isGpsOff) {
      return null;
    }

    const candidate: WorkZone = {
      latitude: numberOrNull(project.latitude),
      longitude: numberOrNull(project.longitude),
      radiusMetres: numberOrNull(project.zoneRadius),
      zonePolygon: project.zonePolygon,
    };

    return validWorkZone(candidate) ? candidate : null;
  }, [details, isGpsOff]);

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
      setDetails(null);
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
      if (!isGpsOff) {
        const fix = await getVerifiedInsideGPSFix(zone);
        applyGPSFix(fix);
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

  async function handleToggleTask(task: ProjectTask) {
    if (
      !details ||
      !reviewId ||
      updatingTaskId
    ) {
      return;
    }

    try {
      setUpdatingTaskId(task.id);

      await setProjectTaskStatus(
        task.id,
        reviewId,
        task.completedByCurrentUser ? "pending" : "completed",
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
              ["Start Time", details.occurrence.isAnyTime ? "Any Time" : formatTime(details.occurrence.startTime), "time-outline"],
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
              isGpsOff
                ? [colors.background, colors.surface]
                : isInsideRange
                  ? ["#f1fffc", "#f2fbff"]
                  : ["#fff4f4", "#fff9f9"]
            }
            style={[
              styles.locationCard,
              isGpsOff
                ? { borderColor: colors.border }
                : isInsideRange ? styles.locationInside : styles.locationOutside,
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
                  {isGpsOff
                    ? "Location Tracking Disabled"
                    : isInsideRange ? "Inside Work Zone" : "Location Not Verified"}
                </Text>
                <Text style={styles.locationDistance}>
                  {isGpsOff
                    ? "GPS tracking has been disabled by the administrator for this job."
                    : !zone
                      ? "Site coordinates or radius missing - contact the administrator."
                      : zone.zonePolygon
                        ? "Polygon work zone active."
                        : `Allowed work zone radius: ${formatMetres(allowedRadiusMetres).replace(" m", " metres")}.`}
                </Text>
                {!isGpsOff && gpsMessage ? <Text style={styles.gpsMessage}>{gpsMessage}</Text> : null}
              </View>
              {!isGpsOff && (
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
              )}
            </View>
            {!isGpsOff && (
              <>
                <View style={styles.gpsDetailsGrid}>
                  <View style={styles.gpsRow}>
                    <Text style={styles.gpsLabel}>Distance</Text>
                    <Text style={styles.gpsValue}>
                      {formatMetres(displayedGPSDetails.distanceMetres)}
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
              </>
            )}
            <GradientButton
              disabled={starting || (!isGpsOff && (!zone || !isInsideRange))}
              icon="play"
              label={starting && !isGpsOff ? "VERIFYING GPS..." : "START JOB"}
              onPress={() => void startJob()}
            />
            <Pressable
              accessibilityRole="button"
              disabled={!reviewId}
              onPress={() =>
                router.push({
                  pathname: "/jobs/[jobId]/timesheet",
                  params: {
                    jobId: jobId ?? "",
                    occurrenceId: occurrenceId ?? "",
                    reviewId: reviewId ?? "",
                  },
                })
              }
              style={styles.openTimesheet}
            >
              <Text style={styles.openTimesheetText}>View Existing Timesheet</Text>
            </Pressable>
          </LinearGradient>

          <PropertyConditionCard
            key={details.project.id}
            projectId={details.project.id}
            remarks={details.project.remarks}
          />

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
              onToggle={(task) => void handleToggleTask(task)}
              readOnly={!reviewId}
              tasks={projectTasks}
              updatingTaskId={updatingTaskId}
            />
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
