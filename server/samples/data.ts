/**
 * Synthetic shipments. Fictional companies, fictional identifiers in real formats.
 *   A, B, C   the demo set (clean, planted mismatch, scanned)
 *   D, E, F, G   test files: another exporter and invoice layout, many errors,
 *               an incomplete bundle, a shuffled bundle with an unrelated page.
 * Every answer key holds the printed value of every field and which rules should flag.
 */
import { gstinCheckChar, iso6346CheckDigit } from "../src/engine/normalize.js";

export function gstin(state: string, pan: string) {
  const first14 = `${state}${pan}1Z`;
  return first14 + gstinCheckChar(first14);
}
export function container(owner: string, serial: string) {
  return `${owner}${serial}${iso6346CheckDigit(owner + serial)}`;
}

export interface Parties {
  exporter: string;
  tagline: string;
  exporterAddress: string;
  consignee: string;
  consigneeAddress: string;
  notify: string;
  pol: string;
  pod: string;
  polCode: string;
  podCode: string;
  finalDestination: string;
  incoterm: string;
  currency: string;
  hs: string;
  gstin: string;
  iec: string;
  carrier: string;
  unit: string;
  freight: string;
}

export interface Item {
  description: string;
  qty: number;
  unitPrice: number;
  /** units per carton; packages = qty / perCtn */
  perCtn?: number;
  netPerCtn: number;
  grossPerCtn: number;
  marks: string;
}

export interface Shipment {
  id: string;
  purpose: string;
  note: string;
  demo: boolean;
  parties: Parties;
  invoiceNo: string;
  invoiceDate: string;
  plNo: string;
  plDate: string;
  blNo: string;
  blDate: string;
  buyerOrderNo: string;
  vessel: string;
  voyage: string;
  items: Item[];
  containers: { no: string; seal: string; share: number }[];
  /** Packing-list quantities that differ from the invoice (index -> qty). */
  plQty?: Record<number, number>;
  /** Bill of lading gross weight multiplier. */
  blWeightFactor?: number;
  layout?: "classic" | "boxed";
  dateStyle?: "dmy" | "us" | "slash";
  /** Printed values that are wrong on purpose. */
  mutate?: { lineAmount?: { line: number; amount: number }; gstin?: string; blConsignee?: string; plInvoiceRef?: string; containerNo?: { index: number; no: string } };
  omit?: ("invoice" | "packing_list" | "bill_of_lading")[];
  /** Add a certificate of origin page (not one of the three documents). */
  extraPage?: boolean;
  /** Final page order, 1-based over the generated pages. */
  order?: number[];
  scan?: boolean;
  /** Upload pack: written to samples/upload/<uploadName>.pdf, not shown as a sample card. */
  uploadName?: string;
  expect: { flagged: string[]; route: "straight-through" | "review" };
}

const MALABAR: Parties = {
  exporter: "Malabar Leafware Exports",
  tagline: "Manufacturers & Exporters of Areca Leaf Tableware",
  exporterAddress: "14/220 Industrial Estate, Kalamassery, Kochi, Kerala 683104, India",
  consignee: "Gulf Hospitality Supplies LLC",
  consigneeAddress: "Warehouse 7, Al Quoz Industrial Area 3, Dubai, United Arab Emirates",
  notify: "Al Noor Clearing & Forwarding LLC",
  pol: "Cochin Port, India (INCOK)",
  pod: "Jebel Ali, UAE (AEJEA)",
  polCode: "INCOK",
  podCode: "AEJEA",
  finalDestination: "Dubai, United Arab Emirates",
  incoterm: "CIF Jebel Ali",
  currency: "USD",
  hs: "44219990", // "other articles of wood" [confirm with a customs reference before printing]
  gstin: gstin("32", "AAMFM4821Q"),
  iec: "AAMFM4821Q",
  carrier: "Arabian Sea Lines",
  unit: "CTN",
  freight: "Freight Prepaid",
};

const COIR: Parties = {
  exporter: "Kerala Coir Crafts Pvt Ltd",
  tagline: "Natural Fibre Floor Coverings since 1998",
  exporterAddress: "Plot 22, Coir Park, Alappuzha, Kerala 688012, India",
  consignee: "Rotterdam Home Goods BV",
  consigneeAddress: "Waalhaven Zuidzijde 41, 3089 JH Rotterdam, Netherlands",
  notify: "Maas Customs Brokers BV",
  pol: "Cochin Port, India (INCOK)",
  pod: "Rotterdam, Netherlands (NLRTM)",
  polCode: "INCOK",
  podCode: "NLRTM",
  finalDestination: "Rotterdam, Netherlands",
  incoterm: "FOB Cochin",
  currency: "EUR",
  hs: "57021000", // coir floor coverings [confirm]
  gstin: gstin("32", "AAGCK5512M"),
  iec: "AAGCK5512M",
  carrier: "Laccadive Sea Shipping",
  unit: "PCS",
  freight: "Freight Collect",
};

const SPICE: Parties = {
  exporter: "Idukki Highland Spices Pvt Ltd",
  tagline: "Growers & Exporters of Cardamom and Pepper",
  exporterAddress: "Survey 118/4, Spices Park, Puttady, Idukki, Kerala 685551, India",
  consignee: "Al Rawdah Foodstuff Trading Co",
  consigneeAddress: "King Abdulaziz Road, Al Baghdadiyah, Jeddah 21422, Saudi Arabia",
  notify: "Red Sea Clearing Agency",
  pol: "Cochin Port, India (INCOK)",
  pod: "Jeddah, Saudi Arabia (SAJED)",
  polCode: "INCOK",
  podCode: "SAJED",
  finalDestination: "Jeddah, Saudi Arabia",
  incoterm: "CFR Jeddah",
  currency: "USD",
  hs: "09083120", // cardamom, small [confirm with a customs reference before printing]
  gstin: gstin("32", "AADCI7736K"),
  iec: "AADCI7736K",
  carrier: "Arabian Sea Lines",
  unit: "KGS",
  freight: "Freight Prepaid",
};

const leaf: Item[] = [
  { description: "Areca Leaf Round Plate 10 inch", qty: 5000, unitPrice: 4.2, netPerCtn: 4.5, grossPerCtn: 4.9, marks: "MLE/GHS/RP10" },
  { description: "Areca Leaf Round Plate 8 inch", qty: 3000, unitPrice: 3.1, netPerCtn: 3.2, grossPerCtn: 3.55, marks: "MLE/GHS/RP08" },
  { description: "Areca Leaf Square Bowl 6 inch", qty: 1500, unitPrice: 2.75, netPerCtn: 2.0, grossPerCtn: 2.3, marks: "MLE/GHS/SB06" },
  { description: "Areca Leaf Rectangular Tray 12x8 inch", qty: 800, unitPrice: 5.6, netPerCtn: 5.0, grossPerCtn: 5.4, marks: "MLE/GHS/RT12" },
];

/** A container number whose check digit is deliberately wrong. */
const badContainer = (owner: string, serial: string) => `${owner}${serial}${(iso6346CheckDigit(owner + serial) + 1) % 10}`;
const badGstin = (g: string) => g.slice(0, 14) + (g[14] === "X" ? "Y" : "X");

export const SHIPMENTS: Shipment[] = [
  {
    id: "a", purpose: "The clean run", demo: true,
    note: "Digital PDFs. Every rule passes, so the file goes straight through.",
    parties: MALABAR, invoiceNo: "MLE/EXP/2026/0412", invoiceDate: "2026-10-14", plNo: "MLE/PL/2026/0412", plDate: "2026-10-16",
    blNo: "ASLCOK2610458", blDate: "2026-10-21", buyerOrderNo: "GHS/PO/7781", vessel: "MV KAVERI STAR", voyage: "042W", items: leaf,
    containers: [{ no: container("ASLU", "482106"), seal: "ASL0918841", share: 0.5 }, { no: container("ASLU", "482107"), seal: "ASL0918842", share: 0.5 }],
    expect: { flagged: [], route: "straight-through" },
  },
  {
    id: "b", purpose: "The planted mismatch", demo: true,
    note: "Packing list ships 4,800 cartons of 10-inch plates; the invoice bills 5,000. B/L weight 2% high.",
    parties: MALABAR, invoiceNo: "MLE/EXP/2026/0427", invoiceDate: "2026-10-22", plNo: "MLE/PL/2026/0427", plDate: "2026-10-24",
    blNo: "ASLCOK2610517", blDate: "2026-10-29", buyerOrderNo: "GHS/PO/7804", vessel: "MV MALABAR PEARL", voyage: "117W", items: leaf,
    plQty: { 0: 4800 }, blWeightFactor: 1.02,
    containers: [{ no: container("ASLU", "490213"), seal: "ASL0920117", share: 0.5 }, { no: container("TGHU", "771530"), seal: "ASL0920118", share: 0.5 }],
    expect: { flagged: ["R4", "R6"], route: "review" },
  },
  {
    id: "c", purpose: "The hard file (scanned)", demo: true, scan: true,
    note: "Printed-and-scanned look, skewed, a stamp over one value, pages shuffled.",
    parties: MALABAR, invoiceNo: "MLE/EXP/2026/0436", invoiceDate: "2026-11-02", plNo: "MLE/PL/2026/0436", plDate: "2026-11-03",
    blNo: "ASLCOK2611032", blDate: "2026-11-07", buyerOrderNo: "GHS/PO/7822", vessel: "MV KAVERI STAR", voyage: "046W",
    items: [{ ...leaf[0], qty: 4200 }, { ...leaf[1], qty: 2600 }, { ...leaf[3], qty: 1200 }],
    containers: [{ no: container("ASLU", "501884"), seal: "ASL0921560", share: 0.52 }, { no: container("ASLU", "501885"), seal: "ASL0921561", share: 0.48 }],
    order: [3, 1, 5, 2, 4, 6],
    expect: { flagged: [], route: "review" },
  },
  {
    id: "d", purpose: "Another exporter, another layout", demo: false,
    note: "Coir mats to Rotterdam in EUR. Boxed invoice template, US-style dates, pieces packed 20 to a carton. Should pass.",
    parties: COIR, invoiceNo: "KCC/26-27/EX/0089", invoiceDate: "2026-10-27", plNo: "KCC/26-27/PL/0089", plDate: "2026-10-28",
    blNo: "LSSCOK0045721", blDate: "2026-11-03", buyerOrderNo: "RHG-PO-55120", vessel: "MV LAKSHADWEEP SUN", voyage: "211E", layout: "boxed", dateStyle: "us",
    items: [
      { description: "Coir Door Mat Natural 40x60 cm", qty: 2400, unitPrice: 3.85, perCtn: 20, netPerCtn: 16.0, grossPerCtn: 17.2, marks: "RHG/NAT/4060" },
      { description: "Coir Door Mat Printed 45x75 cm", qty: 1800, unitPrice: 5.4, perCtn: 10, netPerCtn: 14.5, grossPerCtn: 15.6, marks: "RHG/PRT/4575" },
      { description: "Coir Runner Natural 60x180 cm", qty: 600, unitPrice: 11.2, perCtn: 5, netPerCtn: 19.0, grossPerCtn: 20.3, marks: "RHG/RUN/6018" },
    ],
    containers: [{ no: container("LSSU", "305512"), seal: "LS22047719", share: 1 }],
    expect: { flagged: [], route: "straight-through" },
  },
  {
    id: "e", purpose: "Many problems (test file)", demo: false,
    note: "A wrong line amount, a bad GSTIN, a container with a wrong check digit, a different consignee on the B/L, a wrong invoice reference.",
    parties: MALABAR, invoiceNo: "MLE/EXP/2026/0451", invoiceDate: "2026-11-04", plNo: "MLE/PL/2026/0451", plDate: "2026-11-05",
    blNo: "ASLCOK2611109", blDate: "2026-11-10", buyerOrderNo: "GHS/PO/7840", vessel: "MV MALABAR PEARL", voyage: "121W", items: leaf.slice(0, 3),
    containers: [{ no: container("ASLU", "512340"), seal: "ASL0922301", share: 0.5 }, { no: badContainer("ASLU", "512341"), seal: "ASL0922302", share: 0.5 }],
    mutate: {
      lineAmount: { line: 1, amount: 9500 },
      gstin: badGstin(MALABAR.gstin),
      blConsignee: "Gulf Horizon Trading FZE",
      plInvoiceRef: "MLE/EXP/2026/0415",
    },
    expect: { flagged: ["R1", "R2", "R7", "R9", "R10", "R11"], route: "review" },
  },
  {
    id: "f", purpose: "Incomplete bundle", demo: false,
    note: "Invoice and packing list only. The bill of lading is missing, so the checks that need it cannot run.",
    parties: MALABAR, invoiceNo: "MLE/EXP/2026/0458", invoiceDate: "2026-11-06", plNo: "MLE/PL/2026/0458", plDate: "2026-11-07",
    blNo: "-", blDate: "2026-11-12", buyerOrderNo: "GHS/PO/7851", vessel: "-", voyage: "-", items: leaf.slice(1),
    containers: [{ no: container("ASLU", "520017"), seal: "ASL0923010", share: 1 }],
    omit: ["bill_of_lading"],
    expect: { flagged: ["R5", "R6", "R7", "R11"], route: "review" },
  },
  {
    id: "g", purpose: "Shuffled, with an extra page", demo: false,
    note: "Pages out of order and a certificate of origin mixed in. Classification sorts it out; the extra page is ignored.",
    parties: MALABAR, invoiceNo: "MLE/EXP/2026/0463", invoiceDate: "2026-11-08", plNo: "MLE/PL/2026/0463", plDate: "2026-11-09",
    blNo: "ASLCOK2611188", blDate: "2026-11-13", buyerOrderNo: "GHS/PO/7859", vessel: "MV KAVERI STAR", voyage: "050W", items: [leaf[0], leaf[2]],
    containers: [{ no: container("ASLU", "533401"), seal: "ASL0924112", share: 0.5 }, { no: container("ASLU", "533402"), seal: "ASL0924113", share: 0.5 }],
    extraPage: true, order: [5, 2, 7, 1, 6, 3, 4],
    expect: { flagged: [], route: "straight-through" },
  },

  /* ---------- upload pack: files to drag in during the pitch (samples/upload) ---------- */
  {
    id: "u", purpose: "Upload · clean", demo: false, uploadName: "MLE-EXP-0472_clean",
    note: "Three products, digital PDFs. Every rule passes, so it goes straight through.",
    parties: MALABAR, invoiceNo: "MLE/EXP/2026/0472", invoiceDate: "2026-11-09", plNo: "MLE/PL/2026/0472", plDate: "2026-11-10",
    blNo: "ASLCOK2611214", blDate: "2026-11-14", buyerOrderNo: "GHS/PO/7866", vessel: "MV MALABAR PEARL", voyage: "125W",
    items: [{ ...leaf[0], qty: 6000 }, { ...leaf[2], qty: 2000 }, { ...leaf[3], qty: 1000 }],
    containers: [{ no: container("ASLU", "540118"), seal: "ASL0925307", share: 0.5 }, { no: container("ASLU", "540119"), seal: "ASL0925308", share: 0.5 }],
    expect: { flagged: [], route: "straight-through" },
  },
  {
    id: "v", purpose: "Upload · short shipment", demo: false, uploadName: "MLE-EXP-0479_short-shipped",
    note: "The invoice bills 3,000 cartons of 8-inch plates; the packing list ships 2,850. Only the quantity check fails.",
    parties: MALABAR, invoiceNo: "MLE/EXP/2026/0479", invoiceDate: "2026-11-11", plNo: "MLE/PL/2026/0479", plDate: "2026-11-12",
    blNo: "ASLCOK2611263", blDate: "2026-11-16", buyerOrderNo: "GHS/PO/7871", vessel: "MV KAVERI STAR", voyage: "054W",
    items: [leaf[0], leaf[1], leaf[2]], plQty: { 1: 2850 },
    containers: [{ no: container("ASLU", "547702"), seal: "ASL0925590", share: 0.5 }, { no: container("ASLU", "547703"), seal: "ASL0925591", share: 0.5 }],
    expect: { flagged: ["R4"], route: "review" },
  },
  {
    id: "w", purpose: "Upload · wrong consignee and container", demo: false, uploadName: "MLE-EXP-0485_bl-errors",
    note: "The bill of lading names a different consignee and one container number fails its check digit.",
    parties: MALABAR, invoiceNo: "MLE/EXP/2026/0485", invoiceDate: "2026-11-12", plNo: "MLE/PL/2026/0485", plDate: "2026-11-13",
    blNo: "ASLCOK2611297", blDate: "2026-11-17", buyerOrderNo: "GHS/PO/7880", vessel: "MV MALABAR PEARL", voyage: "129W",
    items: [leaf[0], leaf[3]],
    containers: [{ no: container("ASLU", "551260"), seal: "ASL0926014", share: 0.5 }, { no: badContainer("ASLU", "551261"), seal: "ASL0926015", share: 0.5 }],
    mutate: { blConsignee: "Gulf Horizon Trading FZE" },
    expect: { flagged: ["R7", "R10"], route: "review" },
  },
  {
    id: "x", purpose: "Upload · new exporter (spices)", demo: false, uploadName: "IHS-EXP-0031_spices-clean",
    note: "A different exporter, product and port: cardamom by the kilo to Jeddah, packed in 50 kg bags. Should pass.",
    parties: SPICE, invoiceNo: "IHS/EXP/26-27/0031", invoiceDate: "2026-11-05", plNo: "IHS/PL/26-27/0031", plDate: "2026-11-06",
    blNo: "ASLCOK2611140", blDate: "2026-11-11", buyerOrderNo: "ARF-PO-2026-118", vessel: "MV KAVERI STAR", voyage: "052W",
    items: [
      { description: "Green Cardamom 8 mm Bold", qty: 4000, unitPrice: 21.5, perCtn: 50, netPerCtn: 50, grossPerCtn: 50.6, marks: "ARF/CARD/8MM" },
      { description: "Green Cardamom 7 mm Extra", qty: 3000, unitPrice: 18.75, perCtn: 50, netPerCtn: 50, grossPerCtn: 50.6, marks: "ARF/CARD/7MM" },
    ],
    containers: [{ no: container("ASLU", "538845"), seal: "ASL0924876", share: 1 }],
    expect: { flagged: [], route: "straight-through" },
  },
];

const r2= (n: number) => Math.round(n * 100) / 100;

/** Every printed number for a shipment, and the answer key (printed values, normalised). */
export function derive(s: Shipment) {
  const P = s.parties;
  const m = s.mutate ?? {};
  const inv = s.items.map((it, i) => {
    const amount = r2(it.qty * it.unitPrice);
    return { ...it, line: i + 1, amount: m.lineAmount?.line === i ? m.lineAmount.amount : amount, trueAmount: amount };
  });
  const pl = s.items.map((it, i) => {
    const qty = s.plQty?.[i] ?? it.qty;
    const packages = Math.round(qty / (it.perCtn ?? 1));
    return { ...it, line: i + 1, qty, packages, net: r2(packages * it.netPerCtn), gross: r2(packages * it.grossPerCtn) };
  });
  const invTotal = r2(inv.reduce((a, l) => a + l.trueAmount, 0)); // the printed total is the true one
  const invQty = inv.reduce((a, l) => a + l.qty, 0);
  const plPackages = pl.reduce((a, l) => a + l.packages, 0);
  const plNet = r2(pl.reduce((a, l) => a + l.net, 0));
  const plGross = r2(pl.reduce((a, l) => a + l.gross, 0));
  const blGross = r2(plGross * (s.blWeightFactor ?? 1));
  const blPackages = plPackages;
  let pkLeft = blPackages;
  let wtLeft = blGross;
  const containers = s.containers.map((c, i) => {
    const last = i === s.containers.length - 1;
    const pk = last ? pkLeft : Math.round(blPackages * c.share);
    const wt = last ? r2(wtLeft) : r2(Math.round(blGross * c.share));
    pkLeft -= pk;
    wtLeft -= wt;
    return { ...c, packages: pk, gross: wt };
  });
  const printedGstin = m.gstin ?? P.gstin;
  const blConsignee = m.blConsignee ?? P.consignee;
  const plInvoiceRef = m.plInvoiceRef ?? s.invoiceNo;

  const answers: Record<string, unknown> = {
    invoice: {
      header: {
        invoice_no: s.invoiceNo, invoice_date: s.invoiceDate, exporter_name: P.exporter, exporter_address: P.exporterAddress,
        exporter_gstin: printedGstin, exporter_iec: P.iec, consignee_name: P.consignee, consignee_address: P.consigneeAddress,
        buyer_order_no: s.buyerOrderNo, incoterm: P.incoterm, currency: P.currency, port_of_loading: P.polCode, port_of_discharge: P.podCode,
        country_of_origin: "India", final_destination: P.finalDestination, total_amount: invTotal, total_quantity: invQty,
      },
      lines: inv.map((l) => ({ line_no: l.line, description: l.description, hs_code: P.hs, quantity: l.qty, unit: P.unit, unit_price: l.unitPrice, amount: l.amount })),
    },
    packing_list: {
      header: {
        packing_list_no: s.plNo, date: s.plDate, invoice_no_ref: plInvoiceRef, exporter_name: P.exporter, consignee_name: P.consignee,
        total_packages: plPackages, total_net_weight_kg: plNet, total_gross_weight_kg: plGross, container_nos: containers.map((c) => c.no),
      },
      lines: pl.map((l) => ({ line_no: l.line, description: l.description, hs_code: P.hs, quantity: l.qty, unit: P.unit, packages: l.packages, net_weight_kg: l.net, gross_weight_kg: l.gross, carton_marks: l.marks })),
    },
    bill_of_lading: {
      header: {
        bl_no: s.blNo, bl_date: s.blDate, shipped_on_board_date: s.blDate, shipper_name: P.exporter, consignee_name: blConsignee,
        notify_party: P.notify, vessel: s.vessel, voyage: s.voyage, port_of_loading: P.polCode, port_of_discharge: P.podCode,
        invoice_no_ref: s.invoiceNo, total_packages: blPackages, gross_weight_kg: blGross, freight_terms: P.freight,
      },
      lines: containers.map((c) => ({ container_no: c.no, seal_no: c.seal, packages: c.packages, gross_weight_kg: c.gross })),
    },
  };
  for (const o of s.omit ?? []) delete answers[o];
  return { inv, pl, invTotal, invQty, plPackages, plNet, plGross, blGross, blPackages, containers, answers, printedGstin, blConsignee, plInvoiceRef };
}
