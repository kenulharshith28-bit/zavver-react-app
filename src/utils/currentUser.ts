import AsyncStorage from "@react-native-async-storage/async-storage";

export type CurrentMobileStaff = {
  id: string;
  code: string | null;
  name: string;
  username: string;
  role: "Cleaner" | "Supervisor";
  hourlyRate: number;
};

const TOKEN_KEY = "zavver_staff_session";
const STAFF_KEY = "zavver_staff_profile";
const USERNAME_KEY = "zavver_current_username";
const EXPIRY_KEY = "zavver_staff_session_expiry";
const sessionListeners = new Set<() => void>();

export function subscribeMobileSession(listener: () => void) {
  sessionListeners.add(listener);
  return () => { sessionListeners.delete(listener); };
}

function sessionChanged() { for (const listener of sessionListeners) listener(); }

export async function saveMobileSession(
  token: string,
  staff: CurrentMobileStaff,
  expiresAt?: string,
) {
  await Promise.all([
    AsyncStorage.setItem(TOKEN_KEY, token),
    AsyncStorage.setItem(STAFF_KEY, JSON.stringify(staff)),
    AsyncStorage.setItem(USERNAME_KEY, staff.username),
    expiresAt ? AsyncStorage.setItem(EXPIRY_KEY, expiresAt) : AsyncStorage.removeItem(EXPIRY_KEY),
  ]);
  sessionChanged();
}

export async function getMobileSessionToken() {
  const expiresAt = await AsyncStorage.getItem(EXPIRY_KEY);
  if (expiresAt && Number.isFinite(Date.parse(expiresAt)) && Date.parse(expiresAt) <= Date.now()) {
    await clearCurrentSession();
    return null;
  }
  return AsyncStorage.getItem(TOKEN_KEY);
}

export async function getCurrentStaff(): Promise<CurrentMobileStaff | null> {
  const value = await AsyncStorage.getItem(STAFF_KEY);

  if (!value) {
    return null;
  }

  try {
    return JSON.parse(value) as CurrentMobileStaff;
  } catch {
    return null;
  }
}

export async function getCurrentUsername() {
  return AsyncStorage.getItem(USERNAME_KEY);
}

export async function clearCurrentSession() {
  await Promise.all([
    AsyncStorage.removeItem(TOKEN_KEY),
    AsyncStorage.removeItem(STAFF_KEY),
    AsyncStorage.removeItem(USERNAME_KEY),
    AsyncStorage.removeItem(EXPIRY_KEY),
    AsyncStorage.removeItem("zavver_invoice_records"),
  ]);
  sessionChanged();
}
