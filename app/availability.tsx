import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Alert, Pressable, Text, TextInput, View } from "react-native";

import {
  Card,
  ErrorState,
  LoadingState,
  ZevversScreen,
} from "../src/components/ZevversChrome";
import {
  loadAvailability,
  saveAvailability,
  syncAvailabilityCalendar,
} from "../src/services/availabilityService";
import { styles } from "../src/styles/AvailabilityScreen.styles";
import { colors } from "../src/styles/zavverTheme";
import type {
  AvailabilityDay,
  SaveAvailabilityDay,
} from "../src/types/availability";

const dayFormatter = new Intl.DateTimeFormat("en-AU", {
  weekday: "long",
});

const dateFormatter = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
});

function toIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseIsoDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function addDays(value: string, days: number) {
  const date = parseIsoDate(value);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

function getNextMondayIso() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = today.getDay();
  const daysUntilMonday = day === 1 ? 7 : (8 - day) % 7;
  today.setDate(today.getDate() + daysUntilMonday);
  return toIsoDate(today);
}

function makeBlankFortnight(periodStart: string) {
  return Array.from({ length: 14 }, (_, index) => {
    const iso = addDays(periodStart, index);
    const date = parseIsoDate(iso);
    return {
      date: iso,
      dayName: dayFormatter.format(date),
      isAvailable: false,
      note: "",
    };
  }) satisfies AvailabilityDay[];
}

function formatWeekRange(startDate: string) {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(addDays(startDate, 6));
  const sameYear = start.getFullYear() === end.getFullYear();
  return sameYear
    ? `Mon ${dateFormatter.format(start)} to Sun ${dateFormatter.format(end)} ${end.getFullYear()}`
    : `Mon ${dateFormatter.format(start)} ${start.getFullYear()} to Sun ${dateFormatter.format(end)} ${end.getFullYear()}`;
}

function formatDayDate(value: string) {
  const date = parseIsoDate(value);
  return `${dateFormatter.format(date)} ${date.getFullYear()}`;
}

function isEditablePeriod(periodStart: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today.getTime() < parseIsoDate(periodStart).getTime();
}

function applyWeekOneToWeekTwo(days: AvailabilityDay[]) {
  return days.map((day, index) => {
    if (index < 7) {
      return day;
    }

    const source = days[index - 7];
    return {
      ...day,
      isAvailable: source?.isAvailable ?? false,
      note: source?.isAvailable ? source.note ?? "" : "",
    };
  });
}

function weeksMatch(days: AvailabilityDay[]) {
  if (days.length !== 14) {
    return true;
  }

  return days.slice(0, 7).every((day, index) => {
    const nextWeek = days[index + 7];
    return Boolean(nextWeek) &&
      day.isAvailable === nextWeek.isAvailable &&
      (day.note ?? "") === (nextWeek.note ?? "");
  });
}

function AvailabilityRows({
  days,
  disabled,
  mirrored = false,
  onToggle,
  onNoteChange,
}: {
  days: AvailabilityDay[];
  disabled: boolean;
  mirrored?: boolean;
  onToggle: (date: string) => void;
  onNoteChange: (date: string, note: string) => void;
}) {
  return (
    <View style={styles.rowList}>
      {days.map((day) => {
        const rowDisabled = disabled || mirrored;
        return (
          <View
            key={day.date}
            style={[
              styles.dayRow,
              day.isAvailable && styles.dayRowActive,
            ]}
          >
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{
                checked: day.isAvailable,
                disabled: rowDisabled,
              }}
              disabled={rowDisabled}
              onPress={() => onToggle(day.date)}
              style={[
                styles.checkbox,
                day.isAvailable && styles.checkboxActive,
              ]}
            >
              {day.isAvailable ? <Ionicons color={colors.surface} name="checkmark" size={16} /> : null}
            </Pressable>
            <View style={styles.dayTitle}>
              <Text style={styles.dayName}>{day.dayName}</Text>
              <Text style={styles.dayDate}>{formatDayDate(day.date)}</Text>
            </View>
            <View style={[
              styles.noteField,
              !day.isAvailable && styles.noteFieldDisabled,
            ]}>
              <Ionicons color={colors.muted} name="document-text-outline" size={14} />
              <TextInput
                editable={!rowDisabled && day.isAvailable}
                maxLength={500}
                onChangeText={(note) => onNoteChange(day.date, note)}
                placeholder={day.isAvailable ? "Availability note" : "Unavailable"}
                placeholderTextColor="#97a4b8"
                style={styles.noteInput}
                value={day.note ?? ""}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

export default function AvailabilityScreen() {
  const [periodStart] = useState(getNextMondayIso);
  const [days, setDays] = useState<AvailabilityDay[]>(() => makeBlankFortnight(getNextMondayIso()));
  const [repeatNextWeek, setRepeatNextWeek] = useState(true);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [editable, setEditable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      setSuccess("");
      const result = await loadAvailability(periodStart);
      const loadedDays = result.days.length === 14 ? result.days : makeBlankFortnight(periodStart);
      setDays(loadedDays);
      setRepeatNextWeek(weeksMatch(loadedDays));
      setSubmittedAt(result.submittedAt);
      setEditable(result.editable);
    } catch (caught) {
      const blankDays = makeBlankFortnight(periodStart);
      setDays(blankDays);
      setRepeatNextWeek(true);
      setSubmittedAt(null);
      setEditable(isEditablePeriod(periodStart));
      setError(caught instanceof Error ? caught.message : "Unable to load availability.");
    } finally {
      setLoading(false);
    }
  }, [periodStart]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const weekOne = useMemo(() => days.slice(0, 7), [days]);
  const weekTwo = useMemo(() => days.slice(7, 14), [days]);
  const selectedCount = days.filter((day) => day.isAvailable).length;
  const locked = !editable;

  function updateDay(date: string, updater: (day: AvailabilityDay) => AvailabilityDay) {
    if (locked) {
      return;
    }

    setError("");
    setSuccess("");
    setDays((previous) => {
      const index = previous.findIndex((day) => day.date === date);

      if (index < 0) {
        return previous;
      }

      const next = previous.map((day, itemIndex) => (itemIndex === index ? updater(day) : day));

      if (repeatNextWeek && index < 7) {
        return applyWeekOneToWeekTwo(next);
      }

      return next;
    });
  }

  function toggleDay(date: string) {
    updateDay(date, (day) => {
      const isAvailable = !day.isAvailable;
      return {
        ...day,
        isAvailable,
        note: isAvailable ? day.note ?? "" : "",
      };
    });
  }

  function updateNote(date: string, note: string) {
    updateDay(date, (day) => ({
      ...day,
      note: note.slice(0, 500),
    }));
  }

  function toggleRepeat() {
    if (locked) {
      return;
    }

    setError("");
    setSuccess("");
    setRepeatNextWeek((current) => {
      const nextRepeat = !current;
      if (nextRepeat) {
        setDays((previous) => applyWeekOneToWeekTwo(previous));
      }
      return nextRepeat;
    });
  }

  async function handleSubmit() {
    if (locked) {
      setError("This fortnight has already started, so availability can no longer be edited.");
      return;
    }

    const payload: SaveAvailabilityDay[] = days.map((day) => ({
      date: day.date,
      isAvailable: day.isAvailable,
      note: day.isAvailable ? day.note?.trim() || null : null,
    }));

    try {
      setSaving(true);
      setError("");
      setSuccess("");
      const result = await saveAvailability(periodStart, payload);
      const savedDays = result.days.length === 14
        ? result.days
        : payload.map((item, index) => ({
            date: item.date,
            dayName: days[index]?.dayName ?? dayFormatter.format(parseIsoDate(item.date)),
            isAvailable: item.isAvailable,
            note: item.note,
          }));
      setDays(savedDays);
      setRepeatNextWeek(weeksMatch(savedDays));
      setSubmittedAt(result.submittedAt);
      setEditable(result.editable);

      try {
        const syncResult =
          await syncAvailabilityCalendar(
            periodStart,
          );

        setSuccess(
          syncResult.success && !syncResult.failed
            ? "Availability saved and Google Calendar sync is complete."
            : "Availability saved successfully. Google Calendar sync is pending.",
        );
      } catch (syncError) {
        console.error(
          "Calendar sync error:",
          syncError,
        );

        setSuccess(
          "Availability saved successfully. Google Calendar sync is pending.",
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save availability.");
    } finally {
      setSaving(false);
    }
  }

  const headerRight = (
    <Pressable
      accessibilityRole="button"
      onPress={() => Alert.alert("PDF report", "Native PDF export is not wired yet. The availability data is saved through Supabase.")}
      style={styles.headerButton}
    >
      <Ionicons color={colors.navy} name="document-text-outline" size={20} />
    </Pressable>
  );

  return (
    <ZevversScreen
      bottomNav
      right={headerRight}
      subtitle="SET YOUR TWO-WEEK WORK AVAILABILITY"
      title="Availability"
    >
      <Card style={styles.periodCard}>
        <View style={styles.weekOverviewRow}>
          <Text style={styles.weekBadge}>W1</Text>
          <View>
            <Text style={styles.weekTitle}>Week 1</Text>
            <Text style={styles.weekRange}>{formatWeekRange(periodStart)}</Text>
          </View>
        </View>
        <View style={styles.weekOverviewRow}>
          <Text style={[styles.weekBadge, styles.weekBadgeTwo]}>W2</Text>
          <View>
            <Text style={styles.weekTitle}>Week 2</Text>
            <Text style={styles.weekRange}>{formatWeekRange(addDays(periodStart, 7))}</Text>
          </View>
        </View>
      </Card>

      <Card style={styles.statusCard}>
        <Ionicons color={colors.navy} name="information-circle-outline" size={18} />
        <View style={styles.statusCopy}>
          <Text style={styles.statusTitle}>
            {locked ? "Editing closed" : submittedAt ? "Submitted" : "Open for edits"}
          </Text>
          <Text style={styles.statusText}>
            {locked
              ? "This fortnight has started, so saved availability is read-only."
              : `${selectedCount} day${selectedCount === 1 ? "" : "s"} selected. You can resubmit until the fortnight begins.`}
          </Text>
        </View>
      </Card>

      {loading ? <LoadingState label="Loading availability..." /> : null}
      {error ? (
        <ErrorState
          message={error}
          onRetry={() => void load()}
        />
      ) : null}
      {success ? (
        <Card style={styles.successCard}>
          <Ionicons color={colors.tealDark} name="checkmark-circle-outline" size={18} />
          <Text style={styles.successText}>{success}</Text>
        </Card>
      ) : null}

      <Card>
        <View style={styles.weekHead}>
          <Text style={styles.weekHeadTitle}>Week 1 - Monday to Sunday</Text>
          <Text style={styles.weekRange}>{formatWeekRange(periodStart)}</Text>
        </View>
        <AvailabilityRows
          days={weekOne}
          disabled={loading || saving || locked}
          onNoteChange={updateNote}
          onToggle={toggleDay}
        />
      </Card>

      <Card style={styles.repeatCard}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{
            checked: repeatNextWeek,
            disabled: loading || saving || locked,
          }}
          disabled={loading || saving || locked}
          onPress={toggleRepeat}
          style={[
            styles.checkbox,
            repeatNextWeek && styles.checkboxActive,
          ]}
        >
          {repeatNextWeek ? <Ionicons color={colors.surface} name="checkmark" size={16} /> : null}
        </Pressable>
        <Ionicons color={colors.navy} name="repeat-outline" size={19} />
        <View style={styles.repeatCopy}>
          <Text style={styles.repeatTitle}>Repeat availability next week</Text>
          <Text style={styles.repeatText}>
            {repeatNextWeek
              ? "Week 2 mirrors Week 1 and will be saved with matching notes."
              : "Week 2 can be edited independently."}
          </Text>
        </View>
      </Card>

      <Card style={repeatNextWeek && styles.mirroredCard}>
        <View style={styles.weekHead}>
          <View>
            <Text style={styles.weekHeadTitle}>Week 2 - Monday to Sunday</Text>
            <Text style={styles.weekRange}>{formatWeekRange(addDays(periodStart, 7))}</Text>
          </View>
          {repeatNextWeek ? <Text style={styles.mirroredText}>Mirrors Week 1</Text> : null}
        </View>
        <AvailabilityRows
          days={weekTwo}
          disabled={loading || saving || locked}
          mirrored={repeatNextWeek}
          onNoteChange={updateNote}
          onToggle={toggleDay}
        />
      </Card>

      <Pressable
        accessibilityRole="button"
        disabled={loading || saving || locked}
        onPress={() => void handleSubmit()}
        style={[
          styles.submitButton,
          (loading || saving || locked) && styles.submitButtonDisabled,
        ]}
      >
        <Ionicons color={colors.surface} name={saving ? "sync-outline" : "send-outline"} size={19} />
        <Text style={styles.submitText}>
          {saving ? "SAVING..." : submittedAt ? "RESUBMIT AVAILABILITY" : "SUBMIT AVAILABILITY"}
        </Text>
      </Pressable>

      {submittedAt ? (
        <Text style={styles.submittedNote}>
          Last submitted {new Date(submittedAt).toLocaleString("en-AU", {
            day: "numeric",
            month: "short",
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
          })}
        </Text>
      ) : null}
    </ZevversScreen>
  );
}
