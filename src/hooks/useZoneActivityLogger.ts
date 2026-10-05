import {
  useEffect,
  useRef,
} from "react";

import {
  logZoneEvent,
} from "../services/gpsAuditService";

const EXIT_CONFIRMATION_MS =
  5 * 60 * 1000;

type UseZoneActivityLoggerInput = {
  enabled: boolean;
  token: string | null;
  reviewId: string | null;
  insideZone: boolean | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  initialConfirmedState?: boolean | null;
};

export function useZoneActivityLogger({
  enabled,
  token,
  reviewId,
  insideZone,
  latitude,
  longitude,
  accuracy,
  initialConfirmedState = null,
}: UseZoneActivityLoggerInput) {
  const confirmedStateRef =
    useRef<boolean | null>(
      null,
    );

  const exitTimerRef =
    useRef<
      ReturnType<
        typeof setTimeout
      > | null
    >(null);

  const latestInsideZoneRef =
    useRef<boolean | null>(
      insideZone,
    );

  const latestLocationRef =
    useRef({
      latitude:
        null as number | null,

      longitude:
        null as number | null,

      accuracy:
        null as number | null,
    });

  const activeReviewIdRef =
    useRef<string | null>(
      null,
    );

  useEffect(() => {
    latestInsideZoneRef.current =
      insideZone;
  }, [
    insideZone,
  ]);

  useEffect(() => {
    latestLocationRef.current = {
      latitude,
      longitude,
      accuracy,
    };
  }, [
    latitude,
    longitude,
    accuracy,
  ]);

  useEffect(() => {
    if (
      !enabled ||
      !reviewId
    ) {
      confirmedStateRef.current =
        null;
      activeReviewIdRef.current =
        null;

      if (
        exitTimerRef.current
      ) {
        clearTimeout(
          exitTimerRef.current,
        );

        exitTimerRef.current =
          null;
      }

      return;
    }

    if (
      activeReviewIdRef.current !==
      reviewId
    ) {
      activeReviewIdRef.current =
        reviewId;
      confirmedStateRef.current =
        initialConfirmedState;

      if (
        exitTimerRef.current
      ) {
        clearTimeout(
          exitTimerRef.current,
        );

        exitTimerRef.current =
          null;
      }
    }
  }, [
    enabled,
    reviewId,
    initialConfirmedState,
  ]);

  useEffect(() => {
    if (
      !enabled ||
      !token ||
      !reviewId ||
      insideZone == null
    ) {
      return;
    }

    if (insideZone) {
      if (
        exitTimerRef.current
      ) {
        clearTimeout(
          exitTimerRef.current,
        );

        exitTimerRef.current =
          null;
      }

      if (
        confirmedStateRef.current ===
        true
      ) {
        return;
      }

      const current =
        latestLocationRef.current;

      if (
        current.latitude == null ||
        current.longitude == null
      ) {
        return;
      }

      confirmedStateRef.current =
        true;

      void logZoneEvent({
        token,
        reviewId,
        eventType:
          "zone_enter",
        latitude:
          current.latitude,
        longitude:
          current.longitude,
        insideZone:
          true,
        note:
          current.accuracy != null
            ? `Entered work zone. GPS accuracy +/-${Math.round(
                current.accuracy,
              )}m`
            : "Entered work zone.",
      }).catch(
        (error) => {
          console.error(
            "zone_enter logging failed:",
            error,
          );

          confirmedStateRef.current =
            null;
        },
      );

      return;
    }

    if (
      confirmedStateRef.current ===
      false
    ) {
      return;
    }

    if (
      exitTimerRef.current
    ) {
      return;
    }

    console.log(
      "Outside zone detected. Starting 5-minute confirmation timer.",
    );

    exitTimerRef.current =
      setTimeout(
        async () => {
          exitTimerRef.current =
            null;

          if (
            latestInsideZoneRef.current !==
            false
          ) {
            return;
          }

          const current =
            latestLocationRef.current;

          if (
            current.latitude == null ||
            current.longitude == null
          ) {
            return;
          }

          try {
            await logZoneEvent({
              token,
              reviewId,
              eventType:
                "zone_exit",
              latitude:
                current.latitude,
              longitude:
                current.longitude,
              insideZone:
                false,
              note:
                current.accuracy != null
                  ? `Outside work zone for at least 5 minutes. GPS accuracy +/-${Math.round(
                      current.accuracy,
                    )}m`
                  : "Outside work zone for at least 5 minutes.",
            });

            confirmedStateRef.current =
              false;

            console.log(
              "Confirmed zone_exit saved.",
            );
          } catch (error) {
            console.error(
              "zone_exit logging failed:",
              error,
            );
          }
        },

        EXIT_CONFIRMATION_MS,
      );
  }, [
    enabled,
    token,
    reviewId,
    insideZone,
  ]);

  useEffect(() => {
    return () => {
      if (
        exitTimerRef.current
      ) {
        clearTimeout(
          exitTimerRef.current,
        );
      }
    };
  }, []);
}
