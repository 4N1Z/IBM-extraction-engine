/**
 * Builds samples/shipment_<id>.pdf and shipment_<id>.answers.json for every shipment in data.ts.
 * C is a stand-in for a printed-and-scanned file (rasterised, skewed, noise, a stamp, pages shuffled).
 * Replace it with a real 200 dpi scan and a phone photo before the demo.
 *
 * Run: npm run samples
 */
import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { PDFDocument as LibDoc } from "pdf-lib";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { renderPages } from "../src/engine/pdf.js";
import { config } from "../src/config.js";
import { derive, SHIPMENTS, type Shipment } from "./data.js";

const OUT = config.samplesDir;
// `--if-missing` (used by the hosted build) skips work when the samples already exist
if (process.argv.includes("--if-missing") && fs.existsSync(path.join(OUT, "shipment_a.pdf"))) {
  console.log(`samples already in ${OUT}`);
  process.exit(0);
}
fs.mkdirSync(OUT, { recursive: true });

const fmt = (n: number, d = 0) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function pdate(iso: string, style: Shipment["dateStyle"] = "dmy") {
  const [y, m, d] = iso.split("-").map(Number);
  const dd = String(d).padStart(2, "0");
  if (style === "us") return `${MON[m - 1]} ${dd}, ${y}`;
  if (style === "slash") return `${dd}/${String(m).padStart(2, "0")}/${y}`;
  return `${dd} ${MON[m - 1]} ${y}`;
}

type Doc = InstanceType<typeof PDFDocument>;
const M = 40;
const W = 595.28 - M * 2;
const INK = "#111111";
const GREY = "#5b5b5b";
const L = M + 14;
const R = M + W / 2 + 6;

function letterhead(doc: Doc, s: Shipment, title: string, sub: string) {
  const P = s.parties;
  doc.rect(M, M, W, 762).lineWidth(0.8).stroke(INK);
  doc.font("Helvetica-Bold").fontSize(15).fillColor(INK).text(P.exporter.toUpperCase(), M + 14, M + 14, { lineBreak: false });
  doc.font("Helvetica").fontSize(7.5).fillColor(GREY)
    .text(P.tagline, M + 14, M + 33, { lineBreak: false })
    .text(P.exporterAddress, M + 14, M + 43, { lineBreak: false });
  doc.font("Helvetica-Bold").fontSize(13).fillColor(INK).text(title.toUpperCase(), M, M + 18, { width: W - 14, align: "right", lineBreak: false });
  doc.font("Helvetica").fontSize(7.5).fillColor(GREY).text(sub, M, M + 36, { width: W - 14, align: "right", lineBreak: false });
  doc.moveTo(M, M + 60).lineTo(M + W, M + 60).lineWidth(0.8).stroke(INK);
}

function kv(doc: Doc, label: string, value: string, x: number, y: number, lw = 92, vw = 160) {
  doc.font("Helvetica").fontSize(7.5).fillColor(GREY).text(label, x, y + 1, { width: lw, lineBreak: false });
  doc.font("Helvetica").fontSize(9).fillColor(INK).text(value, x + lw, y, { width: vw, lineBreak: false });
}

/** Boxed form cell: small caps label on top, value below (a different invoice template). */
function box(doc: Doc, label: string, value: string, x: number, y: number, w: number, h = 30) {
  doc.rect(x, y, w, h).lineWidth(0.5).stroke("#444444");
  doc.font("Helvetica-Bold").fontSize(6.2).fillColor("#333333").text(label.toUpperCase(), x + 5, y + 4, { width: w - 10, lineBreak: false });
  doc.font("Helvetica").fontSize(8.6).fillColor(INK).text(value, x + 5, y + 15, { width: w - 10, lineBreak: false });
}

interface Col { h: string; w: number; align?: "left" | "right" | "center" }
function table(doc: Doc, cols: Col[], rows: string[][], x: number, y: number, rowH = 20): number {
  const total = cols.reduce((a, c) => a + c.w, 0);
  doc.rect(x, y, total, rowH).fill("#ececec");
  let cx = x;
  for (const c of cols) {
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor(INK).text(c.h, cx + 4, y + 7, { width: c.w - 8, align: c.align ?? "left", lineBreak: false });
    cx += c.w;
  }
  y += rowH;
  for (const r of rows) {
    cx = x;
    r.forEach((cell, i) => {
      doc.font("Helvetica").fontSize(8).fillColor(INK).text(cell, cx + 4, y + 6, { width: cols[i].w - 8, align: cols[i].align ?? "left", lineBreak: false });
      cx += cols[i].w;
    });
    doc.moveTo(x, y + rowH).lineTo(x + total, y + rowH).lineWidth(0.4).stroke("#9a9a9a");
    y += rowH;
  }
  doc.rect(x, y - rowH * (rows.length + 1), total, rowH * (rows.length + 1)).lineWidth(0.6).stroke(INK);
  return y;
}

function footer(doc: Doc, text: string) {
  doc.font("Helvetica").fontSize(7).fillColor(GREY).text(text, M + 14, 842 - M - 22, { width: W - 28, align: "center", lineBreak: false });
}

function words(n: number): string {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const under1000 = (x: number): string => {
    const h = Math.floor(x / 100), r = x % 100;
    const t = r < 20 ? ones[r] : `${tens[Math.floor(r / 10)]}${r % 10 ? " " + ones[r % 10] : ""}`;
    return [h ? `${ones[h]} Hundred` : "", t].filter(Boolean).join(" ");
  };
  const whole = Math.floor(n), cents = Math.round((n - whole) * 100);
  const th = Math.floor(whole / 1000), rest = whole % 1000;
  const w = [th ? `${under1000(th)} Thousand` : "", under1000(rest)].filter(Boolean).join(" ");
  return cents ? `${w} and Cents ${under1000(cents)}` : w;
}

const CURRENCY_WORD: Record<string, string> = { USD: "US Dollars", EUR: "Euro" };

/* ---------- documents ---------- */

function invoiceClassic(doc: Doc, s: Shipment, d: ReturnType<typeof derive>) {
  const P = s.parties;
  const ds = s.dateStyle;
  letterhead(doc, s, "Commercial Invoice", "Page 1 of 2");
  let y = M + 74;
  kv(doc, "Invoice No.", s.invoiceNo, L, y); kv(doc, "Invoice Date", pdate(s.invoiceDate, ds), R, y); y += 16;
  kv(doc, "Buyer's Order No.", s.buyerOrderNo, L, y); kv(doc, "Currency", P.currency, R, y); y += 16;
  kv(doc, "GSTIN", d.printedGstin, L, y); kv(doc, "IEC", P.iec, R, y); y += 22;
  kv(doc, "Exporter", P.exporter, L, y, 92, 400); y += 14;
  kv(doc, "Exporter Address", P.exporterAddress, L, y, 92, 420); y += 20;
  kv(doc, "Consignee", P.consignee, L, y, 92, 400); y += 14;
  kv(doc, "Consignee Address", P.consigneeAddress, L, y, 92, 420); y += 22;
  kv(doc, "Port of Loading", P.pol, L, y); kv(doc, "Port of Discharge", P.pod, R, y); y += 16;
  kv(doc, "Country of Origin", "India", L, y); kv(doc, "Final Destination", P.finalDestination, R, y); y += 16;
  kv(doc, "Terms of Delivery", P.incoterm, L, y); kv(doc, "Payment", "LC at sight", R, y); y += 26;
  y = table(doc, [
    { h: "No.", w: 26 }, { h: "Description of Goods", w: 170 }, { h: "HS Code", w: 58 },
    { h: "Qty", w: 46, align: "right" }, { h: "Unit", w: 34 }, { h: `Unit Price (${P.currency})`, w: 76, align: "right" }, { h: `Amount (${P.currency})`, w: 77, align: "right" },
  ], d.inv.map((l) => [String(l.line), l.description, P.hs, fmt(l.qty), P.unit, fmt(l.unitPrice, 2), fmt(l.amount, 2)]), L, y);
  doc.font("Helvetica").fontSize(7.5).fillColor(GREY).text("Totals, bank details and declaration continue on page 2.", L, y + 12, { lineBreak: false });
  footer(doc, `${s.invoiceNo}  ·  Commercial Invoice  ·  Page 1 of 2`);

  doc.addPage();
  letterhead(doc, s, "Commercial Invoice", "(continued)  ·  Page 2 of 2");
  y = M + 74;
  kv(doc, "Invoice No.", s.invoiceNo, L, y); y += 26;
  invoiceTotals(doc, s, d, y);
  footer(doc, `${s.invoiceNo}  ·  Commercial Invoice  ·  Page 2 of 2`);
}

function invoiceTotals(doc: Doc, s: Shipment, d: ReturnType<typeof derive>, y: number) {
  const P = s.parties;
  kv(doc, "Total Quantity", `${fmt(d.invQty)} ${P.unit}`, L, y, 120); y += 16;
  kv(doc, "Total Amount", `${P.currency} ${fmt(d.invTotal, 2)}`, L, y, 120); y += 16;
  kv(doc, "Amount in Words", `${CURRENCY_WORD[P.currency] ?? P.currency} ${words(d.invTotal)} only`, L, y, 120, 380); y += 30;
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(INK).text("Bank Details", L, y); y += 14;
  kv(doc, "Beneficiary Bank", "Federal Coast Bank (fictional), Kochi Branch", L, y, 120, 300); y += 14;
  kv(doc, "SWIFT", "FCBKINBBKOC", L, y, 120); y += 30;
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(INK).text("Declaration", L, y); y += 14;
  doc.font("Helvetica").fontSize(8).fillColor(INK).text(
    "We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct. " +
    "Goods are of Indian origin. Supply meant for export under LUT without payment of IGST.", L, y, { width: W - 28 });
  y += 60;
  doc.font("Helvetica").fontSize(8).fillColor(GREY).text(`For ${s.parties.exporter.toUpperCase()}`, R, y, { lineBreak: false });
  doc.font("Helvetica-Oblique").fontSize(11).fillColor("#1d3a8a").text("Authorised signature", R + 10, y + 18, { lineBreak: false });
}

/** A second invoice template: boxed form, labels above values, totals on the same page. */
function invoiceBoxed(doc: Doc, s: Shipment, d: ReturnType<typeof derive>) {
  const P = s.parties;
  const ds = s.dateStyle;
  doc.rect(M, M, W, 762).lineWidth(1).stroke(INK);
  doc.rect(M, M, W, 46).fill("#1f2a24");
  doc.font("Helvetica-Bold").fontSize(16).fillColor("#ffffff").text("COMMERCIAL INVOICE", M + 14, M + 15, { lineBreak: false });
  doc.font("Helvetica").fontSize(7.5).fillColor("#d9e2dc").text("Original for buyer  ·  Page 1 of 2", M, M + 19, { width: W - 14, align: "right", lineBreak: false });
  const x0 = M, half = W / 2;
  let y = M + 46;
  box(doc, "Exporter", P.exporter, x0, y, half); box(doc, "Invoice No.", s.invoiceNo, x0 + half, y, half / 2); box(doc, "Invoice Date", pdate(s.invoiceDate, ds), x0 + half * 1.5, y, half / 2); y += 30;
  box(doc, "Exporter Address", P.exporterAddress, x0, y, half); box(doc, "Buyer's Order No.", s.buyerOrderNo, x0 + half, y, half / 2); box(doc, "Currency", P.currency, x0 + half * 1.5, y, half / 2); y += 30;
  box(doc, "GSTIN", d.printedGstin, x0, y, half / 2); box(doc, "IEC", P.iec, x0 + half / 2, y, half / 2); box(doc, "Terms of Delivery", P.incoterm, x0 + half, y, half / 2); box(doc, "Payment", "30% advance, 70% against documents", x0 + half * 1.5, y, half / 2); y += 30;
  box(doc, "Consignee", P.consignee, x0, y, half); box(doc, "Port of Loading", P.pol, x0 + half, y, half); y += 30;
  box(doc, "Consignee Address", P.consigneeAddress, x0, y, half); box(doc, "Port of Discharge", P.pod, x0 + half, y, half); y += 30;
  box(doc, "Country of Origin", "India", x0, y, half); box(doc, "Final Destination", P.finalDestination, x0 + half, y, half); y += 46;
  y = table(doc, [
    { h: "Sl", w: 24 }, { h: "Description", w: 168 }, { h: "HS Code", w: 58 },
    { h: "Quantity", w: 52, align: "right" }, { h: "UOM", w: 34 }, { h: `Rate (${P.currency})`, w: 70, align: "right" }, { h: `Value (${P.currency})`, w: 81, align: "right" },
  ], d.inv.map((l) => [String(l.line), l.description, P.hs, fmt(l.qty), P.unit, fmt(l.unitPrice, 2), fmt(l.amount, 2)]), L, y, 22);
  footer(doc, `${s.invoiceNo}  ·  Page 1 of 2`);

  doc.addPage();
  doc.rect(M, M, W, 762).lineWidth(1).stroke(INK);
  doc.rect(M, M, W, 46).fill("#1f2a24");
  doc.font("Helvetica-Bold").fontSize(16).fillColor("#ffffff").text("COMMERCIAL INVOICE", M + 14, M + 15, { lineBreak: false });
  doc.font("Helvetica").fontSize(7.5).fillColor("#d9e2dc").text("Totals and declaration  ·  Page 2 of 2", M, M + 19, { width: W - 14, align: "right", lineBreak: false });
  y = M + 66;
  kv(doc, "Invoice No.", s.invoiceNo, L, y); y += 26;
  invoiceTotals(doc, s, d, y);
  footer(doc, `${s.invoiceNo}  ·  Page 2 of 2`);
}

function packingList(doc: Doc, s: Shipment, d: ReturnType<typeof derive>) {
  const P = s.parties;
  const ds = s.dateStyle;
  letterhead(doc, s, "Packing List", "Page 1 of 2");
  let y = M + 74;
  kv(doc, "Packing List No.", s.plNo, L, y); kv(doc, "Packing List Date", pdate(s.plDate, ds), R, y); y += 16;
  kv(doc, "Invoice No.", d.plInvoiceRef, L, y); kv(doc, "Buyer's Order No.", s.buyerOrderNo, R, y); y += 22;
  kv(doc, "Exporter", P.exporter, L, y, 92, 400); y += 14;
  kv(doc, "Consignee", P.consignee, L, y, 92, 400); y += 26;
  y = table(doc, [
    { h: "No.", w: 20 }, { h: "Description", w: 152 }, { h: "HS Code", w: 48 }, { h: "Qty", w: 36, align: "right" }, { h: "Unit", w: 26 },
    { h: "Pkgs", w: 34, align: "right" }, { h: "Net (kg)", w: 50, align: "right" }, { h: "Gross (kg)", w: 52, align: "right" }, { h: "Marks", w: 69 },
  ], d.pl.map((l) => [String(l.line), l.description, P.hs, fmt(l.qty), P.unit, fmt(l.packages), fmt(l.net, 2), fmt(l.gross, 2), l.marks]), L, y);
  y += 16;
  kv(doc, "Total Packages", `${fmt(d.plPackages)} CTN`, L, y, 120); y += 16;
  kv(doc, "Total Net Weight", `${fmt(d.plNet, 2)} KG`, L, y, 120); y += 16;
  kv(doc, "Total Gross Weight", `${fmt(d.plGross, 2)} KG`, L, y, 120);
  footer(doc, `${s.plNo}  ·  Packing List  ·  Page 1 of 2`);

  doc.addPage();
  letterhead(doc, s, "Packing List", "(continued)  ·  Page 2 of 2");
  y = M + 74;
  kv(doc, "Packing List No.", s.plNo, L, y); y += 22;
  kv(doc, "Container Nos.", d.containers.map((c) => c.no).join(", "), L, y, 120, 360); y += 26;
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(INK).text("Container-wise Stuffing", L, y); y += 14;
  y = table(doc, [{ h: "Container", w: 110 }, { h: "Size", w: 70 }, { h: "Seal", w: 100 }, { h: "Cartons", w: 80, align: "right" }],
    d.containers.map((c) => [c.no, "40' HC", c.seal, fmt(c.packages)]), L, y);
  y += 20;
  doc.font("Helvetica").fontSize(8).fillColor(INK).text(
    "Each carton is marked with the buyer's mark, item code and carton number. Goods are packed in 5-ply corrugated cartons " +
    "and fumigated; the fumigation certificate is attached separately.", L, y, { width: W - 28 });
  footer(doc, `${s.plNo}  ·  Packing List  ·  Page 2 of 2`);
}

const TERMS = [
  "Definitions. 'Carrier' means the carrier named on the face hereof. 'Merchant' includes the shipper, consignee, holder of this Bill of Lading and the owner of the goods.",
  "Carrier's tariff. The terms of the Carrier's applicable tariff are incorporated herein. Copies are obtainable from the Carrier on request.",
  "Responsibility. The Carrier shall be responsible for loss or damage occurring between the time of loading and the time of discharge.",
  "Shipper-packed containers. The Carrier is not liable for loss caused by the manner of stuffing or the unsuitability of the container contents.",
  "Freight. Freight shall be deemed fully earned on receipt of the goods and shall be paid in full without deduction.",
  "Lien. The Carrier shall have a lien on the goods for all sums payable to the Carrier under this contract.",
];

function billOfLading(doc: Doc, s: Shipment, d: ReturnType<typeof derive>) {
  const P = s.parties;
  const ds = s.dateStyle;
  doc.rect(M, M, W, 762).lineWidth(0.8).stroke(INK);
  doc.font("Helvetica-Bold").fontSize(14).fillColor(INK).text(P.carrier.toUpperCase(), L, M + 14, { lineBreak: false });
  doc.font("Helvetica").fontSize(7.5).fillColor(GREY).text("Fictional carrier  ·  Synthetic document", L, M + 32, { lineBreak: false });
  doc.font("Helvetica-Bold").fontSize(13).fillColor(INK).text("BILL OF LADING", M, M + 16, { width: W - 14, align: "right", lineBreak: false });
  doc.font("Helvetica").fontSize(7.5).fillColor(GREY).text("For combined transport or port to port shipment  ·  Page 1 of 2", M, M + 34, { width: W - 14, align: "right", lineBreak: false });
  doc.moveTo(M, M + 52).lineTo(M + W, M + 52).lineWidth(0.8).stroke(INK);
  let y = M + 64;
  kv(doc, "B/L No.", s.blNo, L, y); kv(doc, "Date of Issue", pdate(s.blDate, ds), R, y); y += 22;
  kv(doc, "Shipper", P.exporter, L, y, 92, 400); y += 14;
  kv(doc, "Shipper Address", P.exporterAddress, L, y, 92, 420); y += 20;
  kv(doc, "Consignee", d.blConsignee, L, y, 92, 400); y += 14;
  kv(doc, "Consignee Address", P.consigneeAddress, L, y, 92, 420); y += 20;
  kv(doc, "Notify Party", P.notify, L, y, 92, 400); y += 22;
  kv(doc, "Vessel", s.vessel, L, y); kv(doc, "Voyage No.", s.voyage, R, y); y += 16;
  kv(doc, "Port of Loading", P.pol, L, y); kv(doc, "Port of Discharge", P.pod, R, y); y += 16;
  kv(doc, "Shipped on Board", pdate(s.blDate, ds), L, y); kv(doc, "Freight", P.freight, R, y); y += 26;
  y = table(doc, [{ h: "Container No.", w: 130 }, { h: "Seal No.", w: 110 }, { h: "Packages", w: 100, align: "right" }, { h: "Gross Weight (kg)", w: 147, align: "right" }],
    d.containers.map((c) => [c.no, c.seal, `${fmt(c.packages)} CTN`, fmt(c.gross, 2)]), L, y);
  y += 16;
  doc.font("Helvetica-Bold").fontSize(8).fillColor(INK).text("Description of Goods", L, y); y += 12;
  doc.font("Helvetica").fontSize(8.5).fillColor(INK).text(`${fmt(d.blPackages)} cartons said to contain ${s.items.map((i) => i.description.split(" ").slice(0, 3).join(" ").toLowerCase()).filter((v, i, a) => a.indexOf(v) === i).join(", ")}. HS ${P.hs}.`, L, y, { lineBreak: false }); y += 14;
  kv(doc, "Invoice No.", s.invoiceNo, L, y); y += 22;
  kv(doc, "Total Packages", `${fmt(d.blPackages)} CTN`, L, y, 120); y += 16;
  kv(doc, "Total Gross Weight", `${fmt(d.blGross, 2)} KGS`, L, y, 120); y += 30;
  doc.font("Helvetica").fontSize(7.5).fillColor(GREY).text("Place of Issue: Kochi  ·  Number of original B/Ls: THREE (3)", L, y, { lineBreak: false });
  doc.font("Helvetica-Oblique").fontSize(11).fillColor("#1d3a8a").text(`for ${P.carrier}, as Carrier`, R, y + 26, { lineBreak: false });
  footer(doc, `${s.blNo}  ·  Bill of Lading  ·  Page 1 of 2`);

  doc.addPage();
  doc.rect(M, M, W, 762).lineWidth(0.8).stroke(INK);
  doc.font("Helvetica-Bold").fontSize(11).fillColor(INK).text("BILL OF LADING: TERMS AND CONDITIONS OF CARRIAGE", L, M + 16, { lineBreak: false });
  doc.font("Helvetica").fontSize(7.5).fillColor(GREY).text(`B/L No. ${s.blNo}  ·  Page 2 of 2`, L, M + 32, { lineBreak: false });
  y = M + 56;
  for (let i = 1; i <= 12; i++) {
    doc.font("Helvetica").fontSize(7.2).fillColor(INK).text(`${i}. ${TERMS[(i - 1) % TERMS.length]}`, L, y, { width: W - 28 });
    y = doc.y + 6;
  }
  footer(doc, `${s.blNo}  ·  Bill of Lading  ·  Page 2 of 2`);
}

/** Not one of the three documents: classification must leave it out. */
function certificateOfOrigin(doc: Doc, s: Shipment) {
  const P = s.parties;
  doc.rect(M, M, W, 762).lineWidth(0.8).stroke(INK);
  doc.font("Helvetica-Bold").fontSize(13).fillColor(INK).text("CERTIFICATE OF ORIGIN", M, M + 24, { width: W, align: "center", lineBreak: false });
  doc.font("Helvetica").fontSize(8).fillColor(GREY).text("Non-preferential  ·  Issued by a fictional chamber of commerce  ·  Synthetic document", M, M + 42, { width: W, align: "center", lineBreak: false });
  let y = M + 80;
  doc.font("Helvetica").fontSize(9).fillColor(INK).text(
    `The chamber certifies, on the basis of the documents presented, that the goods described below, exported by ${P.exporter}, ` +
    `are of Indian origin. Means of transport: by sea from ${P.pol} to ${P.pod}. Marks and numbers as per the shipper's records.`,
    L, y, { width: W - 28, lineGap: 3 });
  y = doc.y + 20;
  for (const it of s.items) {
    doc.text(`•  ${it.description}`, L + 10, y, { lineBreak: false });
    y += 16;
  }
  y += 30;
  doc.font("Helvetica-Oblique").fontSize(10).fillColor("#1d3a8a").text("Secretary, Kerala Export Chamber (fictional)", L, y, { lineBreak: false });
}

function buildDigital(s: Shipment): Promise<Buffer> {
  const d = derive(s);
  const doc = new PDFDocument({ size: "A4", margin: 0, autoFirstPage: false, info: { Title: `Shipment ${s.id.toUpperCase()} (synthetic)`, Author: "Revaik demo generator" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const omit = new Set(s.omit ?? []);
  if (!omit.has("invoice")) { doc.addPage(); (s.layout === "boxed" ? invoiceBoxed : invoiceClassic)(doc, s, d); }
  if (!omit.has("packing_list")) { doc.addPage(); packingList(doc, s, d); }
  if (!omit.has("bill_of_lading")) { doc.addPage(); billOfLading(doc, s, d); }
  if (s.extraPage) { doc.addPage(); certificateOfOrigin(doc, s); }
  doc.end();
  return done;
}

async function reorder(pdf: Buffer, order: number[]): Promise<Buffer> {
  const src = await LibDoc.load(pdf);
  const out = await LibDoc.create();
  const pages = await out.copyPages(src, order.map((n) => n - 1));
  pages.forEach((p) => out.addPage(p));
  return Buffer.from(await out.save());
}

/** Shipment C: rasterise, skew, add a stamp over the buyer's order number. */
async function scanify(pdf: Buffer, order: number[]): Promise<Buffer> {
  const pages = await renderPages(pdf, 200);
  const out = await LibDoc.create();
  for (const n of order) {
    const img = await loadImage(pages.get(n)!);
    const c = createCanvas(img.width, img.height);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#f4f1ea";
    ctx.fillRect(0, 0, c.width, c.height);
    const angle = (n === 4 ? 2.6 : n % 2 ? 0.9 : -0.7) * (Math.PI / 180);
    ctx.save();
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(angle);
    ctx.globalAlpha = 0.93;
    ctx.drawImage(img, -img.width / 2 + 6, -img.height / 2 + 4);
    ctx.restore();
    if (n === 1) {
      const sc = 200 / 72;
      ctx.save();
      ctx.translate((M + 14 + 92 + 40) * sc, (M + 74 + 16 + 6) * sc);
      ctx.rotate(-0.06);
      ctx.strokeStyle = "rgba(170,30,40,0.78)";
      ctx.fillStyle = "rgba(170,30,40,0.78)";
      // small enough to sit over one value only (the buyer's order number)
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.ellipse(0, 0, 118, 30, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.font = "bold 28px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("RECEIVED", 0, -2);
      ctx.font = "bold 15px sans-serif"; ctx.fillText("04 NOV 2026 · GHS", 0, 18);
      ctx.restore();
    }
    const g = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < g.data.length; i += 4) {
      const noise = (Math.random() - 0.5) * 22;
      g.data[i] += noise; g.data[i + 1] += noise; g.data[i + 2] += noise;
    }
    ctx.putImageData(g, 0, 0);
    const embedded = await out.embedJpg(await c.encode("jpeg", 72));
    out.addPage([595.28, 841.89]).drawImage(embedded, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }
  return Buffer.from(await out.save());
}

const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const UPLOAD = path.join(OUT, "upload");
fs.mkdirSync(UPLOAD, { recursive: true });
for (const s of SHIPMENTS) {
  if (only.length && !only.includes(s.id) && !(only.includes("upload") && s.uploadName)) continue;
  const d = derive(s);
  let pdf = await buildDigital(s);
  const count = (await LibDoc.load(pdf)).getPageCount();
  const order = s.order ?? Array.from({ length: count }, (_, i) => i + 1);
  if (s.scan) pdf = await scanify(pdf, order);
  else if (s.order) pdf = await reorder(pdf, order);
  const base = s.uploadName ? path.join(UPLOAD, s.uploadName) : path.join(OUT, `shipment_${s.id}`);
  fs.writeFileSync(`${base}.pdf`, pdf);
  fs.writeFileSync(
    `${base}.answers.json`,
    JSON.stringify({ shipment: s.id, purpose: s.purpose, note: s.note, demo: s.demo, expect: s.expect, ...d.answers }, null, 2),
  );
  console.log(`${path.basename(base)}.pdf ${String(count).padStart(2)} pages  ${(pdf.length / 1024).toFixed(0).padStart(5)} KB  · ${s.purpose}`);
}
