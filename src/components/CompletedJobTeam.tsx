import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { loadHistoryTeam } from "../services/historyService";
import { historyTeamLabel, type HistoryTeam } from "../utils/historyTeam";
import { styles } from "../styles/HistoryJobDetailsScreen.styles";
import { Card } from "./ZevversChrome";

export function CompletedJobTeam({ reviewId }: { reviewId: string }) {
  return <CompletedJobTeamContent key={reviewId} reviewId={reviewId} />;
}

function CompletedJobTeamContent({ reviewId }: { reviewId: string }) {
  const [team, setTeam] = useState<HistoryTeam | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => { setLoading(true); setError(""); setAttempt(value => value+1); }, []);
  useEffect(() => {
    let active = true;
    void loadHistoryTeam(reviewId).then(value => { if (active) setTeam(value); })
      .catch(caught => { if (active) setError(caught instanceof Error ? caught.message : "Assigned team unavailable."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reviewId, attempt]);
  return <Card style={styles.sectionCard}>
    <Text style={styles.cardTitle}>Assigned Team</Text>
    {loading ? <Text style={styles.muted}>Loading assigned team...</Text> : error ?
      <View><Text style={styles.muted}>{error}</Text><Pressable accessibilityRole="button" onPress={retry} style={styles.timeRow}>
        <Text style={styles.timeLabel}>Retry assigned team</Text>
      </Pressable></View> : team ? <>
        <Text style={styles.muted}>{historyTeamLabel(team)}</Text>
        {!team.members.some(member => member.role === "Supervisor") ? <Text style={styles.muted}>No supervisor assigned.</Text> : null}
        {!team.members.some(member => member.role === "Cleaner") ? <Text style={styles.muted}>No cleaning staff assigned.</Text> : null}
        {team.members.map(member => <View key={member.id} style={styles.timeRow}>
          <Text style={styles.timeLabel}>{member.name}</Text><Text style={styles.timeValue}>{member.role}</Text>
        </View>)}
      </> : null}
  </Card>;
}
