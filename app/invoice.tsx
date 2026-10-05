import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import {
  Card,
  EmptyState,
  ZevversScreen,
} from "../src/components/ZevversChrome";
import { ZevversLogo } from "../src/components/ZevversLogo";
import { styles } from "../src/styles/InvoicePreviewScreen.styles";
import { colors } from "../src/styles/zavverTheme";
import type { InvoiceJobRecord } from "../src/types/invoice";
import { loadInvoiceRecords } from "../src/utils/invoiceStorage";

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

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadInvoiceRecords().then((result) => {
        if (active) {
          setRecords(result);
          setLoaded(true);
        }
      });

      return () => {
        active = false;
      };
    }, []),
  );

  const invoiceNumber = "INV-2026-0041";
  const invoiceDate = "21 Sep 2026";

  const worker = {
    id: records[0]?.workerId ?? "",
    name: records[0]?.workerName ?? "Worker",
    address: "18 Example Street, Perth WA 6000",
    phone: "+61 400 000 000",
    email: "john@example.com",
    abn: "12 345 678 901",
    bsb: "066-000",
    accountNumber: "12345678",
  };

  const company = {
    name: "Zavvers Cleaning Services",
    address: "Perth, Western Australia",
  };

  const invoiceValid =
    records.length > 0 &&
    records.every((record) => record.workerId === records[0].workerId);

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

  const total = records.reduce((sum, record) => {
    const hours = record.approvedHours ?? record.workedHours;
    return sum + hours * record.hourlyRate;
  }, 0);

  function handlePrint() {
    if (!invoiceValid) {
      return;
    }

    Alert.alert(
      "Print / Save PDF",
      "Native invoice PDF export is not wired yet. Add a native PDF/print package here when ready.",
    );
  }

  if (loaded && records.length === 0) {
    return (
      <ZevversScreen
        onBack={() => router.push("/history")}
        showBack
        subtitle="SELECT JOBS FROM HISTORY FIRST"
        title="Invoice"
      >
        <EmptyState
          icon="document-text-outline"
          subtitle="Return to Job History and select one or more jobs first."
          title="No jobs selected"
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
          disabled={!invoiceValid}
          onPress={handlePrint}
          style={[
            styles.printTop,
            !invoiceValid && styles.printDisabled,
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
            <Text style={styles.warningText}>A Worker to Company invoice can contain jobs for only one worker.</Text>
          </View>
        </Card>
      ) : null}

      <Card style={styles.paper}>
        <View style={styles.documentHeader}>
          <View style={styles.brandBlock}>
            <ZevversLogo size="large" />
            <Text style={styles.brandSub}>CLEANING SERVICES</Text>
          </View>
          <View style={styles.titleBlock}>
            <Text style={styles.invoiceTitle}>INVOICE</Text>
            <Text style={styles.invoiceNumber}>{invoiceNumber}</Text>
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
            <Text style={styles.partyText}>{company.address}</Text>
          </View>
        </View>

        <View style={styles.itemsHead}>
          <Text style={styles.sectionTitle}>Work Records</Text>
          <Text style={styles.recordCount}>{records.length} {records.length === 1 ? "record" : "records"}</Text>
        </View>

        <View style={styles.recordList}>
          {records.map((record) => {
            const hours = record.approvedHours ?? record.workedHours;
            const amount = hours * record.hourlyRate;
            const hoursChanged =
              record.approvedHours !== null &&
              record.approvedHours !== record.scheduledHours;

            return (
              <View key={`${record.id}-${record.date}`} style={styles.recordRow}>
                <View style={styles.recordMain}>
                  <Text style={styles.recordCode}>{record.id}</Text>
                  <Text style={styles.recordAddress}>{record.projectAddress}</Text>
                  <Text style={styles.recordDate}>{record.displayDate}</Text>
                </View>
                <View style={styles.recordAmount}>
                  <Text style={styles.recordHours}>{formatHours(hours)}</Text>
                  {hoursChanged ? <Text style={styles.approved}>Admin approved</Text> : null}
                  <Text style={styles.recordRate}>{money(record.hourlyRate)}/hr</Text>
                  <Text style={styles.amount}>{money(amount)}</Text>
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
            <Text style={styles.paymentTitle}>Bank Transfer</Text>
          </View>
          <View style={styles.bankField}>
            <Text style={styles.bankLabel}>Account Name</Text>
            <Text style={styles.bankValue}>{worker.name}</Text>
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
          disabled={!invoiceValid}
          onPress={handlePrint}
          style={[
            styles.printButton,
            !invoiceValid && styles.printDisabled,
          ]}
        >
          <Ionicons color={colors.surface} name="print-outline" size={17} />
          <Text style={styles.printText}>PRINT / SAVE PDF</Text>
        </Pressable>
      </View>
    </ZevversScreen>
  );
}
