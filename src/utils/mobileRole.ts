/**
 * Normalize the HRM role for the mobile application.
 * Project-specific permissions remain controlled
 * by the backend and project assignment.
 */

export function normalizeMobileRole(
  role: unknown
): "Cleaner" | "Supervisor" {

  if (typeof role !== "string" || !role.trim()) {
    throw new Error(
      "Your staff account has no valid role. Contact your manager."
    );
  }

  return role.trim().toLowerCase() === "cleaner"
    ? "Cleaner"
    : "Supervisor";
}