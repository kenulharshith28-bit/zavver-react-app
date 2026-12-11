import { supabase } from "../lib/supabase";
import { stopActiveTracking } from "./backgroundLocationService";
import {
  clearCurrentSession,
  getCurrentStaff,
  getMobileSessionToken,
  saveMobileSession,
} from "../utils/currentUser";
import type { CurrentMobileStaff } from "../utils/currentUser";
import { normalizeMobileRole } from "../utils/mobileRole";

type ServerStaff = Omit<CurrentMobileStaff, "role"> & { role: unknown };
type LoginResponse = {
  success: boolean;
  message?: string;
  token?: string;
  expiresAt?: string;
  staff?: ServerStaff;
};
type SessionResponse = Omit<LoginResponse, "token">;

function normalizeStaff(staff: ServerStaff): CurrentMobileStaff {
  return { ...staff, role: normalizeMobileRole(staff.role) };
}

export async function mobileLogin(
  username: string,
  password: string,
): Promise<CurrentMobileStaff> {
  const { data, error } = await supabase.rpc("mobile_login", {
    p_username: username.trim(),
    p_password: password,
  });

  if (error) {
    // Do not log credentials, tokens or the complete RPC response.
    console.error("Mobile login RPC failed:", error.code ?? "unknown");
    throw new Error("Unable to connect to the login service.");
  }

  const response = data as LoginResponse | null;
  if (response?.success !== true || !response.token || !response.staff) {
    throw new Error(response?.message ?? "Invalid username or password.");
  }

  // Only normalize a profile after the backend has authenticated it.
  const staff = normalizeStaff(response.staff);
  await saveMobileSession(response.token, staff, response.expiresAt);
  return staff;
}

export async function restoreMobileSession(): Promise<CurrentMobileStaff | null> {
  const token = await getMobileSessionToken();
  if (!token) return null;

  const { data, error } = await supabase.rpc("mobile_get_session", {
    p_token: token,
  });

  if (error) {
    console.error("Session restore RPC failed:", error.code ?? "unknown");
    if (/invalid|expired|unauthori[sz]ed/i.test(error.message)) {
      await clearCurrentSession();
      return null;
    }
    // Preserve the existing offline/session fallback behavior.
    return getCurrentStaff();
  }

  const response = data as SessionResponse | null;
  if (response?.success !== true || !response.staff) {
    await clearCurrentSession();
    return null;
  }

  let staff: CurrentMobileStaff;
  try {
    staff = normalizeStaff(response.staff);
  } catch {
    await clearCurrentSession();
    return null;
  }
  await saveMobileSession(token, staff, response.expiresAt);
  return staff;
}

export async function mobileLogout() {
  const token = await getMobileSessionToken();
  try {
    await stopActiveTracking().catch(() => undefined);
    if (token) {
      await supabase.rpc("mobile_logout", { p_token: token });
    }
  } catch {
    console.error("Mobile logout RPC failed.");
  } finally {
    await clearCurrentSession();
  }
}
