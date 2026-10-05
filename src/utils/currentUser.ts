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

export async function saveMobileSession(
  token: string,
  staff: CurrentMobileStaff,
) {
  await Promise.all([
    AsyncStorage.setItem(TOKEN_KEY, token),
    AsyncStorage.setItem(STAFF_KEY, JSON.stringify(staff)),
    AsyncStorage.setItem(USERNAME_KEY, staff.username),
  ]);
}

export async function getMobileSessionToken() {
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
  ]);
}
