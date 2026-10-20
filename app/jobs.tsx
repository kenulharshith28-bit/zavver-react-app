import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Calendar, type DateData } from "react-native-calendars";

import {
  ErrorState,
  LoadingState,
  StatusPill,
  ZevversScreen,
} from "../src/components/ZevversChrome";
import { getJobsForDate } from "../src/services/jobsService";
import { styles } from "../src/styles/JobsScreen.styles";
import { colors } from "../src/styles/zavverTheme";
import type { DatabaseJob, JobsPageData } from "../src/types/jobs";
import { getCurrentUsername } from "../src/utils/currentUser";

function getTodayString() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatDatabaseDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatSelectedDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function statusTone(status: DatabaseJob["status"]) {
  if (status === "Incomplete") {
    return "warning" as const;
  }

  if (status === "Completed" || status === "In Progress") {
    return "teal" as const;
  }

  return "purple" as const;
}

function JobCard({
  job,
  onOpen,
}: {
  job: DatabaseJob;
  onOpen: () => void;
}) {
  const purple = job.type === "Re-Clean";
  const readOnly = job.status === "Completed";

  return (
    <View
      style={[
        styles.jobCard,
        purple && styles.jobCardPurple,
      ]}
    >
      <View
        style={[
          styles.jobAccent,
          purple && styles.jobAccentPurple,
        ]}
      />
      <View style={styles.jobTop}>
        <View style={styles.jobTitleGroup}>
          <Text style={styles.jobCode}>{job.code}</Text>
          <Text style={styles.jobName}>{job.title || "Cleaning Project"}</Text>
          <Text
            style={[
              styles.typeBadge,
              purple && styles.typeBadgeBlue,
            ]}
          >
            {job.type}
          </Text>
        </View>
        <StatusPill
          label={job.status}
          tone={statusTone(job.status)}
        />
      </View>
      <View style={styles.jobInfoGrid}>
        <Text style={styles.detailRow}>
          <Ionicons
            color="#4b5b80"
            name="calendar-outline"
            size={15}
          />{" "}
          {formatDatabaseDate(job.date)}
        </Text>
        <Text style={styles.detailRow}>
          <Ionicons
            color="#4b5b80"
            name="time-outline"
            size={15}
          />{" "}
          {job.startTime} - {job.endTime}
        </Text>
        <Text
          numberOfLines={2}
          style={[
            styles.detailRow,
            styles.locationRow,
          ]}
        >
          <Ionicons
            color="#4b5b80"
            name="location-outline"
            size={15}
          />{" "}
          {job.address}
        </Text>
      </View>
      <View style={styles.viewArea}>
        <Pressable
          accessibilityRole="button"
          onPress={onOpen}
          style={styles.viewButton}
        >
          <Text style={styles.viewText}>{readOnly ? "View History" : "View Job"}</Text>
          <Ionicons
            color={colors.surface}
            name="chevron-forward"
            size={16}
          />
        </Pressable>
      </View>
    </View>
  );
}

export default function JobsScreen() {
  const router = useRouter();
  const [selectedDate, setSelectedDate] = useState(getTodayString);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [data, setData] = useState<JobsPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const jobs = data?.jobs ?? [];

  const visibleJobs = useMemo(
    () =>
      jobs
        .filter(
          (job) =>
            job.status !==
            "Completed",
        )
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            a.startTime.localeCompare(b.startTime),
        ),
    [jobs],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const username = await getCurrentUsername();

      if (!username) {
        router.replace("/login");
        return;
      }

      setData(await getJobsForDate(username, selectedDate));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load jobs.");
    } finally {
      setLoading(false);
    }
  }, [
    router,
    selectedDate,
  ]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  function openJob(job: DatabaseJob) {
    if (
      job.status === "Completed" &&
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

  const selectedFullDate = useMemo(
    () =>
      new Date(`${selectedDate}T00:00:00`).toLocaleDateString("en-AU", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
    [selectedDate],
  );

  return (
    <ZevversScreen
      bottomNav
      right={
        <Pressable
          accessibilityRole="button"
          style={styles.notification}
        >
          <Ionicons
            color={colors.navy}
            name="notifications-outline"
            size={19}
          />
          <View style={styles.notificationDot} />
        </Pressable>
      }
      subtitle="Previous, current, and future assigned work"
      title="Assigned Jobs"
    >
      <Pressable
        accessibilityRole="button"
        onPress={() => setCalendarOpen((current) => !current)}
        style={styles.calendarButton}
      >
        <Ionicons
          color={colors.navy}
          name="calendar-outline"
          size={18}
        />
        <Text style={styles.calendarButtonText}>{formatSelectedDate(selectedDate)}</Text>
        <Ionicons
          color="#74809a"
          name={calendarOpen ? "chevron-up" : "chevron-down"}
          size={17}
        />
      </Pressable>

      {calendarOpen ? (
        <View style={styles.calendarCard}>
          <Calendar
            current={selectedDate}
            markedDates={{
              [selectedDate]: {
                selected: true,
                selectedColor: colors.navy,
              },
            }}
            onDayPress={(day: DateData) => {
              setSelectedDate(day.dateString);
              setCalendarOpen(false);
            }}
            theme={{
              arrowColor: colors.navy,
              monthTextColor: colors.navy,
              selectedDayBackgroundColor: colors.navy,
              selectedDayTextColor: colors.surface,
              textDayFontWeight: "700",
              textMonthFontWeight: "900",
              textSectionTitleColor: colors.muted,
              todayTextColor: colors.tealDark,
            }}
          />
        </View>
      ) : null}

      <Text style={styles.selectedDate}>
        <Ionicons
          color={colors.muted}
          name="calendar-outline"
          size={14}
        />{" "}
        Selected: {selectedFullDate}
      </Text>

      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Assigned Jobs</Text>
        <Text style={styles.sectionCount}>{visibleJobs.length} {visibleJobs.length === 1 ? "Job" : "Jobs"}</Text>
      </View>

      {loading ? <LoadingState label="Loading jobs..." /> : null}
      {error ? (
        <ErrorState
          message={error}
          onRetry={() => void load()}
        />
      ) : null}
      {!loading && !error && visibleJobs.length === 0 ? (
        <View style={styles.noJobsCard}>
          <Ionicons
            color="#9aa6b8"
            name="calendar-outline"
            size={30}
          />
          <Text style={styles.noJobsTitle}>No assigned jobs</Text>
          <Text style={styles.noJobsText}>Completed jobs appear in History.</Text>
        </View>
      ) : null}
      {!loading && !error
        ? visibleJobs.map((job) => (
            <JobCard
              job={job}
              key={`${job.projectId}-${job.occurrenceId}`}
              onOpen={() => openJob(job)}
            />
          ))
        : null}
    </ZevversScreen>
  );
}
