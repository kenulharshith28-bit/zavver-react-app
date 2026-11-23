import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { loadHistoryActivity } from "../services/historyService";
import { styles } from "../styles/HistoryJobDetailsScreen.styles";
import { colors } from "../styles/zavverTheme";
import type { HistoryActivity } from "../types/history";
import { historyActivityRows } from "../utils/historyActivity";
import { Card } from "./ZevversChrome";

function activityTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  return date.toLocaleString("en-AU", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true,
  });
}

export function CompletedJobActivity({ reviewId, initialLogs }: {
  reviewId: string;
  initialLogs: HistoryActivity[];
}) {
  return <CompletedJobActivityContent key={reviewId} reviewId={reviewId} initialLogs={initialLogs} />;
}

function CompletedJobActivityContent({ reviewId, initialLogs }: {
  reviewId: string;
  initialLogs: HistoryActivity[];
}) {
  const [logs, setLogs] = useState(initialLogs);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const activity = useMemo(() => historyActivityRows(logs), [logs]);
  const zoneIns = activity.filter(item => item.kind === "in").length;
  const zoneOuts = activity.filter(item => item.kind === "out").length;

  useEffect(() => {
    let active = true;
    void loadHistoryActivity(reviewId)
      .then(result => { if (active) setLogs(result); })
      .catch(caught => {
        if (active) setError(caught instanceof Error ? caught.message : "Could not load saved activity logs.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reviewId, attempt]);

  return (
    <Card style={styles.sectionCard}>
      <View style={styles.cardHead}>
        <View style={styles.sectionIcon}>
          <Ionicons color={colors.navy} name="location-outline" size={19} />
        </View>
        <Text style={[styles.cardTitle, styles.activityHeading]}>Work &amp; Location Logs</Text>
      </View>
      <Text style={styles.muted}>Saved activity for this completed job</Text>
      {activity.length || (!loading && !error) ? (
        <View style={styles.activitySummary}>
          <Text style={styles.activityInCount}>Zone In: {zoneIns}</Text>
          <Text style={styles.activityOutCount}>Zone Out: {zoneOuts}</Text>
        </View>
      ) : null}
      {loading ? <Text style={styles.muted}>Loading saved activity...</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.muted}>{error}</Text> : null}
      {activity.map(item => (
        <View key={item.id} style={styles.activityRow}>
          <View style={styles.timeSymbol}>
            <Ionicons
              color={item.kind === "out" ? colors.warning : item.kind === "in" ? colors.tealDark : colors.navy}
              name={item.kind === "out" ? "log-out-outline" : item.kind === "in" ? "log-in-outline" : "time-outline"}
              size={18}
            />
          </View>
          <View style={styles.activityCopy}>
            <Text style={styles.activityLabel}>
              {item.kind === "in" ? "Zone In" : item.kind === "out" ? "Zone Out" : item.label}
            </Text>
            <Text style={styles.muted}>{activityTime(item.time)}</Text>
            {item.note ? <Text style={styles.muted}>{item.note}</Text> : null}
            {item.kind !== "activity" ? <Text style={styles.muted}>{item.label}</Text> : null}
            {item.locationLines.map(line => <Text key={line} style={styles.muted}>{line}</Text>)}
          </View>
        </View>
      ))}
      {!loading && !error && !activity.length ? (
        <Text style={styles.muted}>No activity was recorded for this job. Zone-in and zone-out events appear here when recorded.</Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={error ? "Retry activity logs" : "Refresh activity logs"}
        disabled={loading}
        onPress={() => { setLoading(true); setError(""); setAttempt(value => value + 1); }}
        style={styles.activityRefresh}
      >
        <Ionicons color={colors.blue} name="refresh-outline" size={16} />
        <Text style={styles.retryGalleryText}>{error ? "Retry activity logs" : "Refresh activity logs"}</Text>
      </Pressable>
    </Card>
  );
}
