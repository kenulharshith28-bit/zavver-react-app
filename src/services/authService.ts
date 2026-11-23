import {
  supabase,
} from "../lib/supabase";
import { stopActiveTracking } from "./backgroundLocationService";

import {
  clearCurrentSession,
  getCurrentStaff,
  getMobileSessionToken,
  saveMobileSession,
} from "../utils/currentUser";

import type {
  CurrentMobileStaff,
} from "../utils/currentUser";


type LoginResponse = {
  success: boolean;

  message?: string;

  token?: string;

  expiresAt?: string;

  staff?:
    CurrentMobileStaff;
};


type SessionResponse = {
  success: boolean;

  message?: string;

  expiresAt?: string;

  staff?:
    CurrentMobileStaff;
};


/* =========================================================
   LOGIN
========================================================= */

export async function mobileLogin(
  username: string,
  password: string,
): Promise<CurrentMobileStaff> {
  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_login",
    {
      p_username:
        username.trim(),

      p_password:
        password,
    },
  );


  if (error) {
    console.error(
      "Mobile login error:",
      error,
    );

    throw new Error(
      "Unable to connect to the login service.",
    );
  }


  const response =
    data as LoginResponse;


  if (
    !response.success ||
    !response.token ||
    !response.staff
  ) {
    throw new Error(
      response.message ??
      "Invalid username or password.",
    );
  }


  await saveMobileSession(
    response.token,
    response.staff,
    response.expiresAt,
  );


  return response.staff;
}


/* =========================================================
   RESTORE SESSION
========================================================= */

export async function restoreMobileSession():
  Promise<CurrentMobileStaff | null> {
  const token =
    await getMobileSessionToken();


  if (!token) {
    return null;
  }


  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_get_session",
    {
      p_token:
        token,
    },
  );


  if (error) {
    console.error(
      "Session restore error:",
      error,
    );

    if (/invalid|expired|unauthori[sz]ed/i.test(error.message)) {
      await clearCurrentSession();
      return null;
    }
    return getCurrentStaff();
  }


  const response =
    data as SessionResponse;


  if (
    !response.success ||
    !response.staff
  ) {
    await clearCurrentSession();

    return null;
  }


  await saveMobileSession(
    token,
    response.staff,
    response.expiresAt,
  );


  return response.staff;
}


/* =========================================================
   LOGOUT
========================================================= */

export async function mobileLogout() {
  const token =
    await getMobileSessionToken();


  try {
    await stopActiveTracking().catch(() => undefined);
    if (token) {
      await supabase.rpc(
        "mobile_logout",
        {
          p_token:
            token,
        },
      );
    }
  } catch (error) {
    console.error(
      "Logout error:",
      error,
    );
  } finally {
    await clearCurrentSession();
  }
}
