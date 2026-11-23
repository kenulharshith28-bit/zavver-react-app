import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import {
  Card,
  EmptyState,
  ZevversScreen,
} from "../src/components/ZevversChrome";
import { styles } from "../src/styles/InvoicePreviewScreen.styles";
import { colors } from "../src/styles/zavverTheme";
import type { InvoiceJobRecord } from "../src/types/invoice";
import { createInvoiceDocument } from "../src/utils/invoiceDocument";
import { outputInvoice, isInvoiceOutputCancelled, type InvoiceOutput } from "../src/services/invoiceOutputService";
import { loadInvoiceRecords } from "../src/utils/invoiceStorage";
import { applyInvoiceWorkerProfile, loadInvoiceWorkerProfile } from "../src/services/invoiceProfileService";

function money(value: number) {
  return new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency: "AUD",
  }).format(value);
}

function formatHours(value: number) {
  return `${value.toFixed(value % 1 === 0 ? 0 : 2)} h`;
}

export default function InvoicePreviewScreen() {
  const router = useRouter();
  const [records, setRecords] = useState<InvoiceJobRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [document, setDocument] = useState<ReturnType<typeof createInvoiceDocument> | null>(null);
  const busy = useRef(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setRecords([]);
      setLoaded(false);
      setLoadError("");
      setDocument(null);
      void Promise.all([loadInvoiceRecords(), loadInvoiceWorkerProfile()]).then(([result, profile]) => {
        if (!active) return;
        const invoiceRecords = applyInvoiceWorkerProfile(result, profile);
        // Generate once per preview so rerenders and PDF/print share its reference.
        const invoiceDocument = invoiceRecords.length ? createInvoiceDocument(invoiceRecords) : null;
        setRecords(invoiceRecords);
        setDocument(invoiceDocument);
        setLoaded(true);
      }).catch((caught) => {
        if (active) {
          setRecords([]);
          setLoadError(caught instanceof Error ? caught.message : "Unable to load invoice details. Please try again from History.");
          setLoaded(true);
        }
      });

      return () => {
        active = false;
      };
    }, []),
  );

  const invoiceValid = document !== null;
  const referenceNumber = document?.referenceNumber ?? "Unavailable";
  const invoiceDate = document?.invoiceDate ?? "Unavailable";
  const worker = document?.worker ?? { name: "Unavailable", address: "Not provided", phone: "Not provided", email: "Not provided", abn: "Not provided", bsb: "Not provided", accountNumber: "Not provided" };
  const company = document?.company ?? { name: "Zavvers", addressLine1: "14A Newbury Street Balga", addressLine2: "WA 6061", email: "connect@zavvers.com.au", phone: "1800 957 229" };

  const invoicePeriod = useMemo(() => {
    if (records.length === 0) {
      return "-";
    }
    const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length === 1) {
      return sorted[0].displayDate;
    }
    return `${sorted[0].displayDate} to ${sorted[sorted.length - 1].displayDate}`;
  }, [records]);

  const total = document?.total ?? 0;

  async function generate(mode: InvoiceOutput) {
    if (!document || busy.current) return;
    busy.current = true;
    setGenerating(true);
    try { await outputInvoice(document.html, mode); }
    catch (caught) {
      if (!isInvoiceOutputCancelled(caught)) Alert.alert("Invoice output failed", caught instanceof Error ? caught.message : "Please try again.");
    } finally { busy.current = false; setGenerating(false); }
  }

  function handlePrint() {
    if (!invoiceValid || busy.current) return;
    Alert.alert("Invoice", "Choose an action for this invoice.", [
      { text: "Cancel", style: "cancel" },
      { text: "Save / Share PDF", onPress: () => { void generate("pdf"); } },
      { text: "Print", onPress: () => { void generate("print"); } },
    ]);
  }

  if (!loaded || loadError || records.length === 0) {
    return (
      <ZevversScreen
        onBack={() => router.push("/history")}
        showBack
        subtitle="WORKER TO COMPANY PREVIEW"
        title="Invoice"
      >
        <EmptyState
          icon="document-text-outline"
          subtitle={!loaded ? "Loading your work records and worker details." : loadError || "Return to Job History and select one or more jobs first."}
          title={!loaded ? "Loading invoice" : loadError ? "Invoice unavailable" : "No jobs selected"}
        />
      </ZevversScreen>
    );
  }

  return (
    <ZevversScreen
      onBack={() => router.push("/history")}
      right={
        <Pressable
          accessibilityRole="button"
          disabled={!invoiceValid || generating}
          onPress={handlePrint}
          style={[
            styles.printTop,
            (!invoiceValid || generating) && styles.printDisabled,
          ]}
        >
          <Ionicons color={colors.navy} name="print-outline" size={18} />
        </Pressable>
      }
      showBack
      subtitle="WORKER TO COMPANY PREVIEW"
      title="Invoice"
    >
      {!invoiceValid ? (
        <Card style={styles.warningCard}>
          <Ionicons color={colors.warning} name="alert-circle-outline" size={18} />
          <View style={styles.warningCopy}>
            <Text style={styles.warningTitle}>These records cannot be combined</Text>
            <Text style={styles.warningText}>Select valid work records for one worker, with real job dates, hours and hourly rates.</Text>
          </View>
        </Card>
      ) : null}

      <Card style={styles.paper}>
        <View style={styles.documentHeader}>
          <View style={styles.titleBlock}>
            <Text style={styles.invoiceTitle}>INVOICE</Text>
            <Text style={styles.invoiceNumber}>Reference: {referenceNumber}</Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaBox}>
            <Ionicons color={colors.navy} name="calendar-outline" size={16} />
            <Text style={styles.metaLabel}>Invoice Date</Text>
            <Text style={styles.metaValue}>{invoiceDate}</Text>
          </View>
          <View style={styles.metaBox}>
            <Ionicons color={colors.navy} name="document-text-outline" size={16} />
            <Text style={styles.metaLabel}>Invoice Period</Text>
            <Text style={styles.metaValue}>{invoicePeriod}</Text>
          </View>
        </View>

        <View style={styles.parties}>
          <View style={styles.party}>
            <Text style={styles.smallLabel}>FROM</Text>
            <Text style={styles.partyName}>{worker.name}</Text>
            <Text style={styles.partyText}>{worker.address}</Text>
            <Text style={styles.partyText}>{worker.phone}</Text>
            <Text style={styles.partyText}>{worker.email}</Text>
            <Text style={styles.partyText}>ABN: {worker.abn}</Text>
          </View>
          <View style={styles.party}>
            <Text style={styles.smallLabel}>BILL TO</Text>
            <Text style={styles.partyName}>{company.name}</Text>
            <Text style={styles.partyText}>{company.addressLine1}</Text>
            <Text style={styles.partyText}>{company.addressLine2}</Text>
            <Text style={styles.partyText}>{company.email}</Text>
            <Text style={styles.partyText}>{company.phone}</Text>
          </View>
        </View>

        <View style={styles.itemsHead}>
          <Text style={styles.sectionTitle}>Work Records</Text>
          <Text style={styles.recordCount}>{records.length} {records.length === 1 ? "record" : "records"}</Text>
        </View>

        <View style={styles.recordList}>
          {records.map((record) => {
            const hours = record.approvedHours ?? record.workedHours;
            const amount = document?.rows.find(row => (row.reviewId || `${row.id}:${row.date}`) === (record.reviewId || `${record.id}:${record.date}`))?.cents ?? 0;

            return (
              <View key={record.reviewId || `${record.id}-${record.date}`} style={styles.recordRow}>
                <View style={styles.recordMain}>
                  <Text style={styles.recordCode}>{record.id}</Text>
                  <Text style={styles.recordAddress}>{record.projectAddress}</Text>
                  <Text style={styles.recordDate}>{record.displayDate}</Text>
                </View>
                <View style={styles.recordAmount}>
                  <Text style={styles.recordHours}>Billable hours: {formatHours(hours)}</Text>
                  <Text style={styles.recordRate}>{money(record.hourlyRate)}/hr</Text>
                  <Text style={styles.amount}>{money(amount / 100)}</Text>
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.totalSection}>
          <Text style={styles.totalLabel}>TOTAL</Text>
          <Text style={styles.totalValue}>{money(total)}</Text>
          <Text style={styles.totalCurrency}>AUD</Text>
        </View>

        <View style={styles.payment}>
          <View style={styles.paymentIcon}>
            <Ionicons color={colors.surface} name="card-outline" size={21} />
          </View>
          <View style={styles.paymentCopy}>
            <Text style={styles.smallLabel}>PAYMENT DETAILS</Text>
          </View>
          <View style={styles.bankField}>
            <Text style={styles.bankLabel}>BSB</Text>
            <Text style={styles.bankValue}>{worker.bsb}</Text>
          </View>
          <View style={styles.bankField}>
            <Text style={styles.bankLabel}>Account Number</Text>
            <Text style={styles.bankValue}>{worker.accountNumber}</Text>
          </View>
        </View>
      </Card>

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/history")}
          style={styles.changeButton}
        >
          <Text style={styles.changeText}>Change Selection</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!invoiceValid || generating}
          onPress={handlePrint}
          style={[
            styles.printButton,
            (!invoiceValid || generating) && styles.printDisabled,
          ]}
        >
          <Ionicons color={colors.surface} name="print-outline" size={17} />
          <Text style={styles.printText}>{generating ? "PREPARING..." : "PRINT / SAVE PDF"}</Text>
        </Pressable>
      </View>
    </ZevversScreen>
  );
}
