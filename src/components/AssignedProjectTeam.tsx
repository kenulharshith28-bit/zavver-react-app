import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { getProjectTeam, type ProjectTeamMember } from "../services/projectTeamService";
import { colors } from "../styles/zavverTheme";
import { Card } from "./ZevversChrome";

type Props = { projectId: string; currentStaffId: string };

export function AssignedProjectTeam(props: Props) {
  return <AssignedProjectTeamContent key={`${props.projectId}:${props.currentStaffId}`} {...props} />;
}

function AssignedProjectTeamContent({ projectId, currentStaffId }: Props) {
  const [members, setMembers] = useState<ProjectTeamMember[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestGeneration = useRef(0);

  const load = useCallback(() => {
    const generation = ++requestGeneration.current;
    setLoading(true);
    setError("");
    void getProjectTeam(projectId)
      .then(team => { if (requestGeneration.current === generation) setMembers(team); })
      .catch(caught => {
        if (requestGeneration.current === generation) {
          setError(caught instanceof Error ? caught.message : "Unable to load assigned team.");
        }
      })
      .finally(() => { if (requestGeneration.current === generation) setLoading(false); });
  }, [projectId]);

  useFocusEffect(useCallback(() => {
    load();
    return () => { requestGeneration.current += 1; };
  }, [load]));

  const groups = [
    { title: "Supervisor", members: members?.filter(member => member.isActualSupervisor), empty: "No supervisor assigned" },
    { title: "Cleaning Staff", members: members?.filter(member => !member.isActualSupervisor), empty: "No cleaning staff assigned" },
  ];

  return (
    <Card style={styles.card}>
      <Text style={styles.title}>Assigned Team</Text>
      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.navy} />
          <Text style={styles.muted}>Loading assigned team...</Text>
        </View>
      ) : null}
      {error ? (
        <View style={styles.errorContainer}>
          <Text style={styles.error}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={load} style={styles.retry}>
            <Text style={styles.retryText}>Retry assigned team</Text>
          </Pressable>
        </View>
      ) : null}
      {members !== null ? groups.map((group, index) => (
        <View key={group.title} style={[styles.group, index > 0 && styles.divider]}>
          <Text style={styles.role}>{group.title}</Text>
          {group.members?.length ? group.members.map(member => (
            <View key={member.id} style={styles.memberRow}>
              <View style={styles.avatar} accessible={false}>
                <Text style={styles.avatarText}>{member.name.charAt(0).toUpperCase()}</Text>
              </View>
              <Text style={styles.memberName}>
                {member.name}{member.id === currentStaffId ? " (You)" : ""}
              </Text>
            </View>
          )) : <Text style={styles.muted}>{group.empty}</Text>}
        </View>
      )) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  title: { color: colors.dark, fontSize: 15, fontWeight: "900" },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  errorContainer: { gap: 6 },
  error: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  retry: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  retryText: { color: colors.navy, fontSize: 12, fontWeight: "800" },
  group: { gap: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 14 },
  role: { color: colors.muted, fontSize: 11, fontWeight: "800", letterSpacing: 0.8, textTransform: "uppercase" },
  memberRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#eef2ff", alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.navy, fontSize: 15, fontWeight: "800" },
  memberName: { flex: 1, color: colors.dark, fontSize: 14, fontWeight: "700" },
});
