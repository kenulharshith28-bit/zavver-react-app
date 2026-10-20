import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";

import {
  EmptyState,
  ErrorState,
  LoadingState,
  StatusPill,
  ZevversScreen,
} from "../src/components/ZevversChrome";
import { mobileLogout } from "../src/services/authService";
import { getHomeData } from "../src/services/homeService";
import { styles } from "../src/styles/HomeScreen.styles";
import { colors } from "../src/styles/zavverTheme";
import type { HomeData, HomeJob } from "../src/types/home";
import { getCurrentUsername } from "../src/utils/currentUser";

function formatHomeDate() {
  return new Date().toLocaleDateString("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function formatJobDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
  });
}

function jobTime(job: HomeJob) {
  return `${job.startTime} - ${job.endTime}`;
}

function statusLabel(status: HomeJob["status"]) {
  if (status === "active") {
    return "In Progress";
  }

  return status.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusTone(status: HomeJob["status"]) {
  if (status === "active") {
    return "teal";
  }

  if (status === "completed") {
    return "navy";
  }

  return "warning";
}

function CurrentJobCard({
  job,
  onOpen,
}: {
  job: HomeJob;
  onOpen: () => void;
}) {
  const isInProgress =
    job.status === "active";
  const isCompleted =
    job.status === "completed";
  const actionLabel =
    isInProgress
      ? "Resume Job"
      : isCompleted
        ? "View History"
        : "View Job";
  const actionIcon =
    isInProgress
      ? "play"
      : isCompleted
        ? "time-outline"
        : "eye-outline";
  const actionColor =
    isInProgress
      ? "#FFFFFF"
      : "#263875";

  return (
    <LinearGradient
      colors={[
        "#314886",
        "#253468",
        "#0b133a",
      ]}
      style={styles.currentCard}
    >
      <View style={styles.currentHead}>
        <Text style={styles.currentTitle}>Current Job</Text>
        <StatusPill
          label={statusLabel(job.status)}
          tone={statusTone(job.status)}
        />
      </View>
      <View style={styles.currentMain}>
        <View style={styles.currentIcon}>
          <Ionicons
            color="#ffffff"
            name="business-outline"
            size={29}
          />
        </View>
        <View style={styles.currentCopy}>
          <Text style={styles.projectCode}>{job.code}</Text>
          <Text style={styles.projectName}>{job.projectName}</Text>
          <Text style={styles.currentTag}>{job.projectType}</Text>
          <Text style={styles.currentMeta}>
            <Ionicons
              color="#edf1ff"
              name="time-outline"
              size={13}
            />{" "}
            {jobTime(job)}
          </Text>
          <Text
            numberOfLines={2}
            style={styles.currentMeta}
          >
            <Ionicons
              color="#edf1ff"
              name="location-outline"
              size={13}
            />{" "}
            {job.address}
          </Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={onOpen}
        style={[
          styles.jobActionButton,
          isInProgress && styles.resumeJobButton,
        ]}
      >
        <View style={styles.jobActionContent}>
          <Ionicons
            color={actionColor}
            name={actionIcon}
            size={18}
          />
          <Text
            style={[
              styles.jobActionText,
              isInProgress && styles.resumeJobText,
            ]}
          >
            {actionLabel}
          </Text>
        </View>
        <Ionicons
          color={actionColor}
          name="chevron-forward"
          size={20}
        />
      </Pressable>
    </LinearGradient>
  );
}

function UpcomingJobCard({
  job,
  index,
  onOpen,
}: {
  job: HomeJob;
  index: number;
  onOpen: () => void;
}) {
  const purple = index % 2 === 1;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      style={[
        styles.compactCard,
        purple && styles.compactCardPurple,
      ]}
    >
      <View
        style={[
          styles.compactAccent,
          purple && styles.compactAccentPurple,
        ]}
      />
      <View
        style={[
          styles.compactIcon,
          purple && styles.compactIconPurple,
        ]}
      >
        <Ionicons
          color={purple ? colors.purple : colors.navy}
          name={purple ? "business-outline" : "calendar-outline"}
          size={20}
        />
      </View>
      <View style={styles.compactInfo}>
        <View style={styles.compactTop}>
          <View style={styles.compactHeading}>
            <Text style={styles.compactCode}>{job.code}</Text>
            <Text
              numberOfLines={2}
              style={styles.compactName}
            >
              {job.projectName}
            </Text>
          </View>
          <Text
            style={[
              styles.compactTag,
              purple && styles.compactTagTeal,
            ]}
          >
            {job.projectType}
          </Text>
        </View>
        <View style={styles.compactMeta}>
          <Text style={styles.compactMetaText}>
            <Ionicons
              color="#52658a"
              name="time-outline"
              size={11}
            />{" "}
            {formatJobDate(job.date)}
          </Text>
          <Text style={styles.compactMetaText}>
            <Ionicons
              color="#52658a"
              name="hourglass-outline"
              size={11}
            />{" "}
            {jobTime(job)}
          </Text>
          <Text
            numberOfLines={1}
            style={styles.compactMetaText}
          >
            <Ionicons
              color="#52658a"
              name="location-outline"
              size={11}
            />{" "}
            {job.address}
          </Text>
        </View>
      </View>
      <View style={styles.compactArrow}>
        <Ionicons
          color={colors.navy}
          name="chevron-forward"
          size={14}
        />
      </View>
    </Pressable>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const [data, setData] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const username = await getCurrentUsername();

      if (!username) {
        router.replace("/login");
        return;
      }

      setData(await getHomeData(username));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load Home.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const currentJob = useMemo(
    () =>
      data?.todayJobs.find((job) => job.status === "active") ??
      data?.todayJobs.find((job) => job.status === "pending") ??
      null,
    [data],
  );

  const nextJobs = useMemo(
    () => {
      if (!data) {
        return [];
      }

      const remainingTodayJobs =
        currentJob
          ? data.todayJobs.filter(
              (job) =>
                job.occurrenceId !==
                currentJob.occurrenceId,
            )
          : data.todayJobs;

      return [
        ...remainingTodayJobs,
        ...data.upcomingJobs,
      ];
    },
    [
      currentJob,
      data,
    ],
  );

  async function signOut() {
    await mobileLogout();
    router.replace("/login");
  }

  function openJob(job: HomeJob) {
    if (job.status === "active") {
      router.push({
        pathname: "/jobs/[jobId]/timesheet",
        params: {
          jobId: job.projectId,
          occurrenceId: job.occurrenceId,
          reviewId:
            job.reviewId ?? "",
        },
      });
      return;
    }

    if (
      job.status === "completed" &&
      job.reviewId
    ) {
      router.push({
        pathname: "/history/[reviewId]",
        params: {
          reviewId: job.reviewId,
        },
      });
      return;
    }

    router.push({
      pathname: "/jobs/[jobId]",
      params: {
        jobId: job.projectId,
        occurrenceId: job.occurrenceId,
        reviewId:
          job.reviewId ?? "",
      },
    });
  }

  const headerRight = (
    <View style={styles.headerActions}>
      <Pressable
        accessibilityRole="button"
        style={styles.roundButton}
      >
        <Ionicons
          color={colors.navy}
          name="notifications-outline"
          size={18}
        />
        <View style={styles.notificationDot} />
      </Pressable>
      <View style={styles.headerMenuAnchor}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setMenuOpen((current) => !current)}
          style={styles.roundButton}
        >
          <Ionicons
            color={colors.navy}
            name="ellipsis-vertical"
            size={21}
          />
        </Pressable>
        {menuOpen ? (
          <View style={styles.moreMenu}>
            <Pressable
              accessibilityRole="button"
              onPress={() => void signOut()}
              style={styles.moreMenuButton}
            >
              <Ionicons
                color="#d34747"
                name="log-out-outline"
                size={16}
              />
              <Text style={styles.moreMenuText}>Sign Out</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );

  return (
    <ZevversScreen
      bottomNav
      right={headerRight}
      subtitle={data ? `${data.staff.role} | ${formatHomeDate()}` : formatHomeDate()}
      titleInsetRight={menuOpen ? 154 : undefined}
      title={data ? `Good Morning, ${data.staff.name ?? "Staff"}` : "Home"}
    >
      {loading ? <LoadingState label="Loading Home..." /> : null}
      {error ? (
        <ErrorState
          message={error}
          onRetry={() => void load()}
        />
      ) : null}

      {!loading && data ? (
        <>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{"Today's Jobs"}</Text>
            <Text style={styles.sectionCount}>
              {data.todayJobs.length} {data.todayJobs.length === 1 ? "Job" : "Jobs"}
            </Text>
          </View>

          {currentJob ? (
            <CurrentJobCard
              job={currentJob}
              onOpen={() => openJob(currentJob)}
            />
          ) : (
            <EmptyState title="No active jobs left for today." />
          )}

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Next Jobs</Text>
            <Text style={styles.sectionCount}>
              {nextJobs.length} {nextJobs.length === 1 ? "Job" : "Jobs"}
            </Text>
          </View>
          {nextJobs.length ? (
            nextJobs.map((job, index) => (
              <UpcomingJobCard
                index={index}
                job={job}
                key={`${job.projectId}-${job.occurrenceId}`}
                onOpen={() => openJob(job)}
              />
            ))
          ) : (
            <EmptyState title="No upcoming jobs." />
          )}
        </>
      ) : null}
    </ZevversScreen>
  );
}
