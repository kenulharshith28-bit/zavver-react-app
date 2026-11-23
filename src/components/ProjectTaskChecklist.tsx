import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "../styles/zavverTheme";
import type { ProjectTask } from "../types/projectTasks";

type Props = {
  tasks: ProjectTask[];
  loading?: boolean;
  error?: string;
  readOnly?: boolean;
  updatingTaskId?: string | null;
  onToggle: (task: ProjectTask) => void;
};

export default function ProjectTaskChecklist({
  tasks,
  loading = false,
  error = "",
  readOnly = false,
  updatingTaskId = null,
  onToggle,
}: Props) {
  const completedCount =
    tasks.filter(
      (task) =>
        task.status === "completed",
    ).length;

  return (
    <View style={styles.container}>
      <View style={styles.headingRow}>
        <View>
          <Text style={styles.heading}>Tasks</Text>
          <Text style={styles.subheading}>Assigned cleaning checklist</Text>
        </View>
        <Text style={styles.count}>
          {completedCount} of {tasks.length} completed
        </Text>
      </View>

      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.navy} />
          <Text style={styles.loadingText}>Loading tasks...</Text>
        </View>
      ) : null}

      {!loading && error ? (
        <Text style={styles.error}>{error}</Text>
      ) : null}

      {!loading && !error && tasks.length === 0 ? (
        <Text style={styles.empty}>No tasks assigned to this job.</Text>
      ) : null}

      {!loading && !error
        ? tasks.map((task) => {
            const completed =
              task.status === "completed";
            const completedByMe =
              task.completedByCurrentUser === true;
            const completionNames = (task.completions ?? [])
              .map((completion) => completion.name || completion.username || "Staff member")
              .filter(Boolean);
            const updating =
              updatingTaskId === task.id;
            const disabled =
              readOnly ||
              updatingTaskId !== null;

            return (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{
                  checked: completedByMe,
                  disabled,
                }}
                disabled={disabled}
                key={task.id}
                onPress={() => onToggle(task)}
                style={[
                  styles.taskCard,
                  completed && styles.completedCard,
                ]}
              >
                <View style={styles.checkbox}>
                  <Ionicons
                    color={completedByMe ? colors.tealDark : colors.navy}
                    name={completedByMe ? "checkbox-outline" : "square-outline"}
                    size={20}
                  />
                </View>

                <View style={styles.taskContent}>
                  <Text style={styles.taskName}>{task.name}</Text>
                  {task.description ? (
                    <Text style={styles.description}>{task.description}</Text>
                  ) : null}
                  {updating ? (
                    <Text style={styles.pendingText}>Updating...</Text>
                  ) : completionNames.length > 0 ? (
                    <Text style={styles.completedBy}>
                      Completed by {completionNames.join(", ")}
                    </Text>
                  ) : (
                    <Text style={styles.pendingText}>
                      Pending
                    </Text>
                  )}
                </View>

                {updating ? (
                  <ActivityIndicator
                    color={colors.tealDark}
                    size="small"
                  />
                ) : null}
              </Pressable>
            );
          })
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 9,
  },
  headingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  heading: {
    color: colors.dark,
    fontSize: 15,
    fontWeight: "900",
  },
  subheading: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 9,
    fontWeight: "700",
  },
  count: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: colors.purpleSoft,
    color: "#553bd7",
    fontSize: 8,
    fontWeight: "900",
  },
  loadingRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  loadingText: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "800",
  },
  empty: {
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
  },
  error: {
    color: colors.danger,
    fontSize: 9,
    fontWeight: "800",
    lineHeight: 14,
  },
  taskCard: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderRadius: 12,
    backgroundColor: "#eef3f8",
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  completedCard: {
    backgroundColor: "#eefbf8",
  },
  checkbox: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: "#e7edff",
  },
  taskContent: {
    flex: 1,
    minWidth: 0,
  },
  taskName: {
    color: colors.dark,
    fontSize: 10,
    fontWeight: "900",
  },
  description: {
    marginTop: 3,
    color: "#65748f",
    fontSize: 8,
    lineHeight: 12,
  },
  pendingText: {
    marginTop: 5,
    color: "#8a96aa",
    fontSize: 8,
    fontWeight: "900",
  },
  completedBy: {
    marginTop: 5,
    color: colors.tealDark,
    fontSize: 8,
    fontWeight: "900",
  },
});
