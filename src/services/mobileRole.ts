/** Normalize the base HR role returned by a successful server RPC.
 * Never use this value to authorize a project action. Project permissions
 * continue to come from project_team.is_actual_supervisor and server RPCs.
 */
export function normalizeMobileRole(role: unknown): "Cleaner" | "Supervisor" {
  if (typeof role !== "string" || !role.trim()) {
    throw new Error("Your staff account has no valid role. Contact your manager.");
  }
  return role.trim().toLowerCase() === "cleaner" ? "Cleaner" : "Supervisor";
}
