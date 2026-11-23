import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";

import {
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusPill,
  ZevversScreen,
} from "../src/components/ZevversChrome";
import { loadJobHistory } from "../src/services/historyService";
import { styles } from "../src/styles/CompletedJobsScreen.styles";
import { colors } from "../src/styles/zavverTheme";
import type { HistoryJob } from "../src/types/history";
import type { InvoiceJobRecord } from "../src/types/invoice";
import { saveInvoiceRecords } from "../src/utils/invoiceStorage";

type StatusFilter = "all" | "completed" | "incomplete";
type DateFilter = "all" | "week" | "month" | "range";

function parseDate(date: string) {
  const [year, month, day] = date.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function dateLabel(date: string) {
  return parseDate(date).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function money(value: number) {
  return new Intl.NumberFormat("en-AU", {
    currency: "AUD",
    style: "currency",
  }).format(value);
}

function formatHours(value: number) {
  return value.toLocaleString("en-AU", {
    maximumFractionDigits: 2,
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
  });
}

function monthValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function previousMonth() {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - 1);
  return monthValue(date);
}

function thisWeekBounds(today: Date): [Date, Date] {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return [start, end];
}

function formatMonth(value: string) {
  if (!/^\d{4}-\d{2}$/.test(value)) {
    return "Select month";
  }

  return new Date(`${value}-01T12:00:00`).toLocaleDateString("en-AU", {
    month: "short",
    year: "numeric",
  });
}

function jobIcon(projectType: string): "house" | "building" {
  return /apartment|home|house|residen|villa/i.test(projectType) ? "house" : "building";
}

function toInvoiceRecord(job: HistoryJob): InvoiceJobRecord {
  const icon = jobIcon(job.projectType);

  return {
    reviewId: job.reviewId,
    id: job.projectCode || job.reviewId,
    type: job.projectType,
    status: "completed",
    date: job.scheduledDate,
    displayDate: dateLabel(job.scheduledDate),
    projectAddress: job.address,
    scheduledHours: job.workingHours,
    workedHours: job.workingHours,
    approvedHours: null,
    hourlyRate: job.hourlyRate,
    workerId: job.staffId,
    workerName: job.staffName,
    clientId: "",
    clientName: "",
    clientAddress: "",
    icon,
  };
}

export default function CompletedJobsScreen() {
  const router = useRouter();
  const [jobs, setJobs] = useState<HistoryJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [activeFilter, setActiveFilter] = useState<StatusFilter>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [activeDateFilter, setActiveDateFilter] = useState<DateFilter>("all");
  const [rangeStart, setRangeStart] = useState(previousMonth);
  const [rangeEnd, setRangeEnd] = useState(() => monthValue(new Date()));
  const [draftStart, setDraftStart] = useState(previousMonth);
  const [draftEnd, setDraftEnd] = useState(() => monthValue(new Date()));

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const result = await loadJobHistory();
      setJobs(result);
      setSelectedIds((previous) => new Set(
        result
          .filter((job) => job.status === "Complete" && previous.has(job.reviewId))
          .map((job) => job.reviewId),
      ));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load job history.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const filteredJobs = useMemo(() => {
    const search = searchTerm.trim().toLowerCase();
    const today = new Date();
    const [weekStart, weekEnd] = thisWeekBounds(today);

    return jobs.filter((job) => {
      const matchesSearch =
        search === "" ||
        [
          job.projectCode,
          job.projectTitle,
          job.projectType,
          job.address,
          job.staffName,
        ].some((value) => value.toLowerCase().includes(search));
      const status = job.status === "Complete" ? "completed" : "incomplete";
      const matchesStatus = activeFilter === "all" || status === activeFilter;
      const jobDate = parseDate(job.scheduledDate);
      let matchesDate = true;

      if (activeDateFilter === "week") {
        matchesDate = jobDate >= weekStart && jobDate <= weekEnd;
      }

      if (activeDateFilter === "month") {
        matchesDate = jobDate.getFullYear() === today.getFullYear() && jobDate.getMonth() === today.getMonth();
      }

      if (activeDateFilter === "range") {
        const month = job.scheduledDate.slice(0, 7);
        matchesDate = month >= rangeStart && month <= rangeEnd;
      }

      return matchesSearch && matchesStatus && matchesDate;
    });
  }, [
    jobs,
    searchTerm,
    activeFilter,
    activeDateFilter,
    rangeStart,
    rangeEnd,
  ]);

  const selectedJobs = useMemo(
    () => jobs.filter((job) => job.status === "Complete" && selectedIds.has(job.reviewId)),
    [jobs, selectedIds],
  );

  const selectedInvoiceRecords = useMemo(
    () => selectedJobs.map(toInvoiceRecord),
    [selectedJobs],
  );

  function toggleSelected(job: HistoryJob) {
    if (job.status !== "Complete") {
      return;
    }

    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(job.reviewId)) {
        next.delete(job.reviewId);
      } else {
        next.add(job.reviewId);
      }
      return next;
    });
  }

  async function openInvoice() {
    if (selectedInvoiceRecords.length === 0) {
      return;
    }

    await saveInvoiceRecords(selectedInvoiceRecords);
    setMenuOpen(false);
    router.push("/invoice");
  }

  function openRangePicker() {
    setDraftStart(rangeStart);
    setDraftEnd(rangeEnd);
    setRangeOpen(true);
  }

  function applyRange() {
    if (draftStart > draftEnd) {
      setRangeStart(draftEnd);
      setRangeEnd(draftStart);
    } else {
      setRangeStart(draftStart);
      setRangeEnd(draftEnd);
    }
    setActiveDateFilter("range");
    setRangeOpen(false);
  }

  const headerRight = (
    <View>
      <Pressable
        accessibilityRole="button"
        onPress={() => setMenuOpen((current) => !current)}
        style={[
          styles.headerButton,
          menuOpen && styles.headerButtonActive,
        ]}
      >
        <Ionicons color={colors.navy} name="ellipsis-horizontal" size={22} />
      </Pressable>
      {menuOpen ? (
        <View style={styles.moreMenu}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSelectedIds(new Set(
                filteredJobs
                  .filter((job) => job.status === "Complete")
                  .map((job) => job.reviewId),
              ));
              setMenuOpen(false);
            }}
            style={styles.moreMenuItem}
          >
            <Ionicons color={colors.navy} name="checkbox-outline" size={16} />
            <Text style={styles.moreMenuText}>Select Visible Jobs</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSelectedIds(new Set());
              setMenuOpen(false);
            }}
            style={styles.moreMenuItem}
          >
            <Ionicons color={colors.danger} name="trash-outline" size={16} />
            <Text style={styles.moreMenuText}>Clear Selection</Text>
          </Pressable>
          {selectedInvoiceRecords.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void openInvoice()}
              style={styles.moreMenuItem}
            >
              <Ionicons color={colors.tealDark} name="receipt-outline" size={16} />
              <Text style={styles.moreMenuText}>Generate Invoice</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <ZevversScreen
      bottomNav
      right={headerRight}
      subtitle="COMPLETED AND INCOMPLETE JOBS"
      title="Job History"
    >
      <Card style={styles.searchCard}>
        <Ionicons color={colors.muted} name="search-outline" size={17} />
        <TextInput
          onChangeText={setSearchTerm}
          placeholder="Search job, type or address..."
          placeholderTextColor="#99a5b8"
          style={styles.searchInput}
          value={searchTerm}
        />
      </Card>

      <View style={styles.filters}>
        {(["all", "completed", "incomplete"] as const).map((filter) => (
          <Pressable
            accessibilityRole="button"
            key={filter}
            onPress={() => setActiveFilter(filter)}
            style={[
              styles.filterButton,
              activeFilter === filter && styles.filterButtonActive,
            ]}
          >
            <Text
              style={[
                styles.filterText,
                activeFilter === filter && styles.filterTextActive,
              ]}
            >
              {filter === "all" ? "All" : filter === "completed" ? "Completed" : "Incomplete"}
            </Text>
          </Pressable>
        ))}
      </View>

      <Card style={styles.dateCard}>
        <View style={styles.dateHead}>
          <Text style={styles.dateTitle}>Date</Text>
          {activeDateFilter !== "all" ? (
            <Pressable onPress={() => setActiveDateFilter("all")}>
              <Text style={styles.clearDate}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.dateQuick}>
          {([
            ["all", "All Dates"],
            ["week", "This Week"],
            ["month", "This Month"],
          ] as const).map(([filter, label]) => (
            <Pressable
              accessibilityRole="button"
              key={filter}
              onPress={() => setActiveDateFilter(filter)}
              style={[
                styles.dateButton,
                activeDateFilter === filter && styles.dateButtonActive,
              ]}
            >
              <Text
                style={[
                  styles.dateButtonText,
                  activeDateFilter === filter && styles.dateButtonTextActive,
                ]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={openRangePicker}
          style={[
            styles.rangeButton,
            activeDateFilter === "range" && styles.rangeButtonActive,
          ]}
        >
          <Ionicons color={colors.navy} name="calendar-outline" size={18} />
          <View style={styles.rangeCopy}>
            <Text style={styles.rangeLabel}>Month Range</Text>
            <Text style={styles.rangeText}>{formatMonth(rangeStart)} to {formatMonth(rangeEnd)}</Text>
          </View>
          <Ionicons color={colors.navy} name="chevron-forward" size={17} />
        </Pressable>
      </Card>

      {error ? (
        <ErrorState
          message={error}
          onRetry={() => void refresh()}
        />
      ) : null}
      {loading ? <LoadingState label="Loading history..." /> : null}

      {selectedInvoiceRecords.length > 0 ? (
        <Card style={styles.selectedBar}>
          <View>
            <Text style={styles.selectedTitle}>
              {selectedInvoiceRecords.length} {selectedInvoiceRecords.length === 1 ? "job" : "jobs"} selected
            </Text>
            <Text style={styles.selectedSubtitle}>Ready for invoice</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => void openInvoice()}
            style={styles.invoiceButton}
          >
            <Ionicons color={colors.surface} name="document-text-outline" size={15} />
            <Text style={styles.invoiceText}>Invoice</Text>
          </Pressable>
        </Card>
      ) : null}

      {!loading && !error && filteredJobs.map((job) => {
        const selected = selectedIds.has(job.reviewId);
        const status = job.status === "Complete" ? "completed" : "incomplete";
        const amount = job.amount || job.workingHours * job.hourlyRate;

        return (
          <Card
            key={job.reviewId}
            style={[
              styles.jobCard,
              selected && styles.jobCardSelected,
              status === "incomplete" && styles.jobCardIncomplete,
            ]}
          >
            {status === "completed" ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => toggleSelected(job)}
                style={[
                  styles.selectBox,
                  selected && styles.selectBoxSelected,
                ]}
              >
                <Ionicons
                  color={selected ? colors.surface : colors.navy}
                  name={selected ? "checkmark" : "square-outline"}
                  size={16}
                />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({
                pathname: "/history/[reviewId]",
                params: {
                  reviewId: job.reviewId,
                },
              })}
              style={styles.jobContent}
            >
              <View style={styles.jobTop}>
                <View style={styles.jobIcon}>
                  <Ionicons color={colors.navy} name={jobIcon(job.projectType) === "house" ? "home-outline" : "business-outline"} size={18} />
                </View>
                <View style={styles.jobCopy}>
                  <Text style={styles.jobCode}>{job.projectCode}</Text>
                  <Text style={styles.jobType}>{job.projectType}</Text>
                </View>
                <StatusPill
                  label={status === "completed" ? "Completed" : "Incomplete"}
                  tone={status === "completed" ? "teal" : "warning"}
                />
              </View>
              <View style={styles.jobMeta}>
                <Text style={styles.jobMetaText}>
                  <Ionicons color={colors.muted} name="calendar-outline" size={12} /> {dateLabel(job.scheduledDate)}
                </Text>
                <Text style={styles.jobMetaText}>
                  <Ionicons color={colors.muted} name="time-outline" size={12} /> {formatHours(job.workingHours)}h worked
                </Text>
              </View>
              <View style={styles.invoicePreview}>
                <Text style={styles.rateText}>{money(job.hourlyRate)}/hr</Text>
                <Text style={styles.amountText}>{money(amount)}</Text>
              </View>
            </Pressable>
            <Ionicons color={colors.navy} name="chevron-forward" size={17} />
          </Card>
        );
      })}

      {!loading && !error && filteredJobs.length === 0 ? (
        <EmptyState
          icon="search-outline"
          subtitle="Try another search or filter."
          title="No jobs found"
        />
      ) : null}

      <Modal
        animationType="slide"
        onRequestClose={() => setRangeOpen(false)}
        transparent
        visible={rangeOpen}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.rangeSheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHead}>
              <View>
                <Text style={styles.sheetLabel}>FILTER HISTORY</Text>
                <Text style={styles.sheetTitle}>Select Month Range</Text>
              </View>
              <Pressable onPress={() => setRangeOpen(false)} style={styles.sheetClose}>
                <Ionicons color={colors.navy} name="close" size={20} />
              </Pressable>
            </View>
            <View style={styles.rangeInputGroup}>
              <Text style={styles.inputLabel}>Start Month</Text>
              <TextInput
                onChangeText={setDraftStart}
                placeholder="YYYY-MM"
                style={styles.monthInput}
                value={draftStart}
              />
            </View>
            <View style={styles.rangeInputGroup}>
              <Text style={styles.inputLabel}>End Month</Text>
              <TextInput
                onChangeText={setDraftEnd}
                placeholder="YYYY-MM"
                style={styles.monthInput}
                value={draftEnd}
              />
            </View>
            <View style={styles.rangeActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setActiveDateFilter("all");
                  setRangeOpen(false);
                }}
                style={styles.rangeClear}
              >
                <Text style={styles.rangeClearText}>Clear</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={applyRange}
                style={styles.rangeApply}
              >
                <Text style={styles.rangeApplyText}>Apply Range</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ZevversScreen>
  );
}
