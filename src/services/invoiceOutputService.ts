import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export type InvoiceOutput = "print" | "pdf";

export async function outputInvoice(html: string, mode: InvoiceOutput): Promise<void> {
  if (!html.trim()) throw new Error("The invoice document is empty.");
  if (mode === "print") {
    await Print.printAsync({ html });
    return;
  }
  if (!await Sharing.isAvailableAsync()) throw new Error("PDF sharing is unavailable on this device. Use Print to save through the system print dialog.");
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 });
  if (!uri) throw new Error("The PDF could not be created. Please try again.");
  await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: "Save or share invoice PDF" });
}

export function isInvoiceOutputCancelled(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  return code === "ERR_PRINT_INCOMPLETE" || code === "ERR_PICKER_CANCELED" ||
    (error instanceof Error && /\bcancel(?:led|ed)\b/i.test(error.message));
}
