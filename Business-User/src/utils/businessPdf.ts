// PDFs for business accounts: per-schedule invoice, monthly statement, and
// the monthly journey report. Rendered on the device with expo-print and
// handed to the share sheet (save to Files, email, WhatsApp...).
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import type { CompanySchedule, Company } from "@/api/business.service";
import { serviceSummary } from "./tripLabels";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const naira = (n?: number | null) => `&#8358;${Math.round(n ?? 0).toLocaleString("en-NG")}`;
const dt = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const d = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "—";
const monthName = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-NG", { month: "long", year: "numeric" });
};

const invoiceNo = (b: CompanySchedule) => `INV-${(b.trackingId ?? b.id.slice(0, 8)).replace(/^LOG-/, "")}`;

const STYLE = `
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #111827; margin: 32px; font-size: 12px; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #E4C77B; padding-bottom: 16px; margin-bottom: 20px; }
    .brand { font-size: 22px; font-weight: 800; color: #0B1B2B; letter-spacing: 1px; }
    .brand small { display: block; font-size: 11px; font-weight: 500; color: #6B7280; letter-spacing: 0; }
    h1 { font-size: 18px; margin: 0 0 4px; color: #0B1B2B; }
    .muted { color: #6B7280; }
    .two { display: flex; gap: 24px; margin-bottom: 20px; }
    .two > div { flex: 1; }
    .label { font-size: 10px; text-transform: uppercase; color: #6B7280; letter-spacing: .5px; margin-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { text-align: left; background: #0B1B2B; color: #E4C77B; padding: 8px; font-size: 11px; }
    td { padding: 8px; border-bottom: 1px solid #E5E7EB; vertical-align: top; }
    td.r, th.r { text-align: right; }
    .total td { font-weight: 800; font-size: 13px; border-top: 2px solid #0B1B2B; }
    .paid { display: inline-block; padding: 3px 10px; border-radius: 999px; background: #D1FAE5; color: #065F46; font-weight: 700; font-size: 11px; }
    .stops { font-size: 11px; color: #374151; margin: 4px 0 0; padding-left: 14px; }
    .foot { margin-top: 28px; font-size: 10px; color: #9CA3AF; text-align: center; }
  </style>`;

const header = (title: string, sub: string) => `
  <div class="head">
    <div class="brand">22 LOGISTICS<small>Premium Mobility Scheduling</small></div>
    <div style="text-align:right"><h1>${esc(title)}</h1><div class="muted">${sub}</div></div>
  </div>`;

const billTo = (c: Company) => `
  <div>
    <div class="label">Billed to</div>
    <strong>${esc(c.companyName)}</strong><br/>
    ${c.companyAddress ? `${esc(c.companyAddress)}<br/>` : ""}
    ${esc(c.companyEmail)}${c.companyPhone ? ` · ${esc(c.companyPhone)}` : ""}
    ${c.cacNumber ? `<br/>RC: ${esc(c.cacNumber)}` : ""}
  </div>`;

const lineItems = (b: CompanySchedule) => {
  const fuel = b.fuelAddOnAmount ?? 0;
  const discount = b.discountAmount ?? 0;
  const service = b.totalAmount + discount - fuel;
  return [
    [`${esc(serviceSummary(b))} schedule`, service],
    ...(fuel ? [[`Fueling${b.fuelLitres ? ` (approx. ${b.fuelLitres} L)` : ""}`, fuel]] : []),
    ...(discount ? [["Promo discount", -discount]] : []),
  ] as [string, number][];
};

async function share(html: string, name: string) {
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: name });
  } else {
    await Print.printAsync({ uri });
  }
}

/** Single paid schedule. */
export async function shareInvoicePdf(company: Company, b: CompanySchedule) {
  const rows = lineItems(b)
    .map(([label, amt]) => `<tr><td>${label}</td><td class="r">${amt < 0 ? "-" : ""}${naira(Math.abs(amt))}</td></tr>`)
    .join("");
  const html = `<html><head><meta charset="utf-8"/>${STYLE}</head><body>
    ${header("INVOICE", `${invoiceNo(b)} · ${d(b.createdAt)}`)}
    <div class="two">
      ${billTo(company)}
      <div>
        <div class="label">Schedule</div>
        Tracking ID: <strong>${esc(b.trackingId ?? "—")}</strong><br/>
        Scheduled for: ${dt(b.scheduledAt)}<br/>
        Booked by: ${esc(b.member?.name ?? b.customer.name)}${b.department ? ` (${esc(b.department)})` : ""}<br/>
        Payment ref: ${esc(b.paymentRef ?? "—")} &nbsp;<span class="paid">PAID</span>
      </div>
    </div>
    <div class="label">Route</div>
    <div>${esc(b.pickupAddress)} &rarr; ${esc(b.dropoffAddress)}</div>
    ${b.addOns?.length ? `<div class="muted" style="margin-top:4px">Add-ons: ${esc(b.addOns.join(", "))}</div>` : ""}
    <table>
      <tr><th>Description</th><th class="r">Amount</th></tr>
      ${rows}
      <tr class="total"><td>Total paid</td><td class="r">${naira(b.totalAmount)}</td></tr>
    </table>
    <div class="foot">Thank you for choosing 22 Logistics · hello@22logistics.com</div>
  </body></html>`;
  await share(html, invoiceNo(b));
}

/** All paid schedules in a month. */
export async function shareStatementPdf(company: Company, month: string, invoices: CompanySchedule[]) {
  const total = invoices.reduce((s, b) => s + b.totalAmount, 0);
  const fuel = invoices.reduce((s, b) => s + (b.fuelAddOnAmount ?? 0), 0);
  const rows = invoices
    .map(
      (b) => `<tr>
        <td>${d(b.createdAt)}</td>
        <td>${esc(invoiceNo(b))}<br/><span class="muted">${esc(b.trackingId ?? "")}</span></td>
        <td>${esc(b.member?.name ?? b.customer.name)}<br/><span class="muted">${esc(b.department ?? "—")}</span></td>
        <td>${esc(serviceSummary(b))}</td>
        <td class="r">${naira(b.totalAmount)}</td>
      </tr>`,
    )
    .join("");
  const html = `<html><head><meta charset="utf-8"/>${STYLE}</head><body>
    ${header("MONTHLY STATEMENT", esc(monthName(month)))}
    <div class="two">
      ${billTo(company)}
      <div>
        <div class="label">Summary</div>
        Schedules: <strong>${invoices.length}</strong><br/>
        Fuel included: ${naira(fuel)}<br/>
        Total paid: <strong>${naira(total)}</strong>
      </div>
    </div>
    <table>
      <tr><th>Date</th><th>Invoice</th><th>Staff / Dept.</th><th>Service</th><th class="r">Amount</th></tr>
      ${rows || `<tr><td colspan="5" class="muted">No paid schedules this month.</td></tr>`}
      <tr class="total"><td colspan="4">Total</td><td class="r">${naira(total)}</td></tr>
    </table>
    <div class="foot">Generated ${dt(new Date().toISOString())} · 22 Logistics</div>
  </body></html>`;
  await share(html, `Statement ${month}`);
}

/** Journey report: who travelled, department, driver, timestamps, stops, amount, fuel. */
export async function shareReportPdf(companyName: string, month: string, rows: CompanySchedule[]) {
  const total = rows.reduce((s, b) => s + b.totalAmount, 0);
  const litres = rows.reduce((s, b) => s + (b.fuelLitres ?? 0), 0);
  const body = rows
    .map((b) => {
      const stops = (b.stops ?? [])
        .map((s) => `<li>${dt(s.arrivedAt)} — ${esc(s.address)}</li>`)
        .join("");
      return `<tr>
        <td>${dt(b.scheduledAt)}<br/><span class="muted">${esc(b.trackingId ?? "")}</span></td>
        <td>${esc(b.member?.name ?? b.customer.name)}<br/><span class="muted">${esc(b.department ?? "—")}</span></td>
        <td>${esc(serviceSummary(b))}<br/><span class="muted">${esc(b.status.replace(/_/g, " "))}</span></td>
        <td>${esc(b.driver?.name ?? "Not assigned")}${b.driver?.driverProfile?.plateNumber ? `<br/><span class="muted">${esc(b.driver.driverProfile.plateNumber)}</span>` : ""}</td>
        <td>
          Started: ${dt(b.startedAt)}<br/>Ended: ${dt(b.completedAt)}
          <div class="muted">${esc(b.pickupAddress)} &rarr; ${esc(b.dropoffAddress)}</div>
          ${stops ? `<ol class="stops">${stops}</ol>` : ""}
        </td>
        <td class="r">${naira(b.totalAmount)}${b.fuelAddOnAmount ? `<br/><span class="muted">Fuel ${naira(b.fuelAddOnAmount)}${b.fuelLitres ? ` / ${b.fuelLitres} L` : ""}</span>` : ""}</td>
      </tr>`;
    })
    .join("");
  const html = `<html><head><meta charset="utf-8"/>${STYLE}</head><body>
    ${header("JOURNEY REPORT", `${esc(companyName)} · ${esc(monthName(month))}`)}
    <div class="muted" style="margin-bottom:8px">${rows.length} paid schedules · ${naira(total)} · fuel approx. ${Math.round(litres * 10) / 10} L</div>
    <table>
      <tr><th>Scheduled</th><th>Staff / Dept.</th><th>Service</th><th>Driver</th><th>Journey &amp; stops</th><th class="r">Amount</th></tr>
      ${body || `<tr><td colspan="6" class="muted">No schedules this month.</td></tr>`}
    </table>
    <div class="foot">Generated ${dt(new Date().toISOString())} · 22 Logistics</div>
  </body></html>`;
  await share(html, `Report ${month}`);
}
