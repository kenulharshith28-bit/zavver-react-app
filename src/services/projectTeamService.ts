import { supabase } from "../lib/supabase";
import { getMobileSessionToken } from "../utils/currentUser";

export type ProjectTeamMember = {
  id: string;
  name: string;
  role: "Supervisor" | "Cleaner";
  isActualSupervisor: boolean;
};

export async function getProjectTeam(projectId: string): Promise<ProjectTeamMember[]> {
  const token = await getMobileSessionToken();
  if (!token) throw new Error("Your session has expired. Please log in again.");

  const { data, error } = await supabase.rpc("mobile_get_project_team", {
    p_project_id: projectId,
    p_token: token,
  });

  if (error) {
    if (/invalid or expired mobile session/i.test(error.message ?? "")) {
      throw new Error("Your session has expired. Please log in again.");
    }
    throw new Error("Unable to load assigned team. Please try again.");
  }

  if (data?.success !== true || !Array.isArray(data.data?.members)) {
    throw new Error("Unable to load assigned team. Please try again.");
  }

  const members = new Map<string, ProjectTeamMember>();
  for (const value of data.data.members as unknown[]) {
    if (!value || typeof value !== "object") throw new Error("Assigned team data is unavailable.");
    const member = value as Record<string, unknown>;
    if (typeof member.id !== "string" || !member.id.trim() ||
        (typeof member.isActualSupervisor !== "boolean" && member.role !== "Supervisor" && member.role !== "Cleaner")) {
      throw new Error("Assigned team data is unavailable.");
    }
    // The deployed RPC derives role from project_team.is_actual_supervisor.
    // Prefer an explicit assignment flag when provided; never use the HR role.
    const isActualSupervisor = typeof member.isActualSupervisor === "boolean"
      ? member.isActualSupervisor : member.role === "Supervisor";
    if (members.get(member.id)?.isActualSupervisor) continue;
    members.set(member.id, {
      id: member.id,
      name: typeof member.name === "string" && member.name.trim() ? member.name.trim() : "Unknown staff",
      role: isActualSupervisor ? "Supervisor" : "Cleaner",
      isActualSupervisor,
    });
  }

  return [...members.values()].sort((a, b) =>
    Number(b.isActualSupervisor) - Number(a.isActualSupervisor) || a.name.localeCompare(b.name));
}
