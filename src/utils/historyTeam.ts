export type HistoryTeamMember = { id: string; name: string; role: "Supervisor" | "Cleaner"; baseRole: string | null };
export type HistoryTeam = {
  basis: "shift_start_snapshot" | "completion_snapshot" | "current_assignments";
  capturedAt: string | null;
  members: HistoryTeamMember[];
};

export function normalizeHistoryTeam(value: unknown): HistoryTeam {
  if (!value || typeof value !== "object") throw new Error("Assigned team data is unavailable.");
  const record = value as Record<string, unknown>;
  if (!["shift_start_snapshot", "completion_snapshot", "current_assignments"].includes(String(record.basis)) || !Array.isArray(record.members)) {
    throw new Error("Assigned team data has an unsupported format.");
  }
  const members = new Map<string, HistoryTeamMember>();
  for (const item of record.members) {
    if (!item || typeof item.id !== "string" || !item.id || typeof item.name !== "string" || !item.name.trim() ||
        (item.role !== "Supervisor" && item.role !== "Cleaner")) throw new Error("An assigned staff member is invalid.");
    const existing = members.get(item.id);
    if (existing?.role === "Supervisor") continue;
    members.set(item.id, { id: item.id, name: item.name, role: item.role, baseRole: typeof item.baseRole === "string" ? item.baseRole : null });
  }
  const basis = record.basis as HistoryTeam["basis"];
  if (basis !== "current_assignments" && (typeof record.capturedAt !== "string" || !Number.isFinite(Date.parse(record.capturedAt)))) {
    throw new Error("The team snapshot has no valid capture time.");
  }
  return { basis, capturedAt: typeof record.capturedAt === "string" ? record.capturedAt : null,
    members: [...members.values()].sort((a,b) => Number(b.role === "Supervisor") - Number(a.role === "Supervisor") || a.name.localeCompare(b.name)) };
}

export function historyTeamLabel(team: HistoryTeam) {
  return team.basis === "current_assignments" ? "Current assignments — historical team was not recorded."
    : team.basis === "completion_snapshot" ? "Team recorded at job completion." : "Team recorded when this shift started.";
}
