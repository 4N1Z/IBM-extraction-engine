import { z } from "zod";

/**
 * One declarative spec per document type. The same spec drives the Granite
 * prompt, the JSON validation, the offline text-layer reader, the answer-key
 * scoring and the labels on the review screen.
 */
export type DocType = "invoice" | "packing_list" | "bill_of_lading";
export const DOC_TYPES: DocType[] = ["invoice", "packing_list", "bill_of_lading"];

export type FieldKind = "string" | "number" | "date" | "port" | "name" | "list" | "code";

export interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  /** Printed labels the offline reader looks for. */
  labels?: string[];
}

export interface DocSpec {
  title: string;
  short: string;
  header: FieldSpec[];
  lineKey: "lines" | "containers";
  lineLabel: string;
  line: FieldSpec[];
}

export const SPECS: Record<DocType, DocSpec> = {
  invoice: {
    title: "Commercial invoice",
    short: "Invoice",
    header: [
      { key: "invoice_no", label: "Invoice no.", kind: "code", labels: ["Invoice No"] },
      { key: "invoice_date", label: "Invoice date", kind: "date", labels: ["Invoice Date"] },
      { key: "exporter_name", label: "Exporter", kind: "name", labels: ["Exporter"] },
      { key: "exporter_address", label: "Exporter address", kind: "string", labels: ["Exporter Address"] },
      { key: "exporter_gstin", label: "Exporter GSTIN", kind: "code", labels: ["GSTIN"] },
      { key: "exporter_iec", label: "Exporter IEC", kind: "code", labels: ["IEC"] },
      { key: "consignee_name", label: "Consignee", kind: "name", labels: ["Consignee"] },
      { key: "consignee_address", label: "Consignee address", kind: "string", labels: ["Consignee Address"] },
      { key: "buyer_order_no", label: "Buyer order no.", kind: "code", labels: ["Buyer's Order No", "Buyer Order No"] },
      { key: "incoterm", label: "Incoterm", kind: "code", labels: ["Terms of Delivery", "Incoterm"] },
      { key: "currency", label: "Currency", kind: "code", labels: ["Currency"] },
      { key: "port_of_loading", label: "Port of loading", kind: "port", labels: ["Port of Loading"] },
      { key: "port_of_discharge", label: "Port of discharge", kind: "port", labels: ["Port of Discharge"] },
      { key: "country_of_origin", label: "Country of origin", kind: "string", labels: ["Country of Origin"] },
      { key: "final_destination", label: "Final destination", kind: "string", labels: ["Final Destination"] },
      { key: "total_amount", label: "Total amount", kind: "number", labels: ["Total Amount"] },
      { key: "total_quantity", label: "Total quantity", kind: "number", labels: ["Total Quantity"] },
    ],
    lineKey: "lines",
    lineLabel: "Line",
    line: [
      { key: "line_no", label: "No.", kind: "number" },
      { key: "description", label: "Description", kind: "string" },
      { key: "hs_code", label: "HS code", kind: "code" },
      { key: "quantity", label: "Quantity", kind: "number" },
      { key: "unit", label: "Unit", kind: "code" },
      { key: "unit_price", label: "Unit price", kind: "number" },
      { key: "amount", label: "Amount", kind: "number" },
    ],
  },
  packing_list: {
    title: "Packing list",
    short: "Packing list",
    header: [
      { key: "packing_list_no", label: "Packing list no.", kind: "code", labels: ["Packing List No"] },
      { key: "date", label: "Date", kind: "date", labels: ["Packing List Date", "Date"] },
      { key: "invoice_no_ref", label: "Invoice ref.", kind: "code", labels: ["Invoice No", "Invoice Ref"] },
      { key: "exporter_name", label: "Exporter", kind: "name", labels: ["Exporter"] },
      { key: "consignee_name", label: "Consignee", kind: "name", labels: ["Consignee"] },
      { key: "total_packages", label: "Total packages", kind: "number", labels: ["Total Packages"] },
      { key: "total_net_weight_kg", label: "Total net weight (kg)", kind: "number", labels: ["Total Net Weight"] },
      { key: "total_gross_weight_kg", label: "Total gross weight (kg)", kind: "number", labels: ["Total Gross Weight"] },
      { key: "container_nos", label: "Containers", kind: "list", labels: ["Container Nos", "Containers"] },
    ],
    lineKey: "lines",
    lineLabel: "Line",
    line: [
      { key: "line_no", label: "No.", kind: "number" },
      { key: "description", label: "Description", kind: "string" },
      { key: "hs_code", label: "HS code", kind: "code" },
      { key: "quantity", label: "Quantity", kind: "number" },
      { key: "unit", label: "Unit", kind: "code" },
      { key: "packages", label: "Packages", kind: "number" },
      { key: "net_weight_kg", label: "Net weight (kg)", kind: "number" },
      { key: "gross_weight_kg", label: "Gross weight (kg)", kind: "number" },
      { key: "carton_marks", label: "Carton marks", kind: "string" },
    ],
  },
  bill_of_lading: {
    title: "Bill of lading",
    short: "Bill of lading",
    header: [
      { key: "bl_no", label: "B/L no.", kind: "code", labels: ["B/L No"] },
      { key: "bl_date", label: "B/L date", kind: "date", labels: ["B/L Date", "Date of Issue"] },
      { key: "shipped_on_board_date", label: "Shipped on board", kind: "date", labels: ["Shipped on Board"] },
      { key: "shipper_name", label: "Shipper", kind: "name", labels: ["Shipper"] },
      { key: "consignee_name", label: "Consignee", kind: "name", labels: ["Consignee"] },
      { key: "notify_party", label: "Notify party", kind: "name", labels: ["Notify Party"] },
      { key: "vessel", label: "Vessel", kind: "string", labels: ["Vessel"] },
      { key: "voyage", label: "Voyage", kind: "code", labels: ["Voyage No", "Voyage"] },
      { key: "port_of_loading", label: "Port of loading", kind: "port", labels: ["Port of Loading"] },
      { key: "port_of_discharge", label: "Port of discharge", kind: "port", labels: ["Port of Discharge"] },
      { key: "invoice_no_ref", label: "Invoice ref.", kind: "code", labels: ["Invoice No", "Invoice Ref"] },
      { key: "total_packages", label: "Total packages", kind: "number", labels: ["Total Packages"] },
      { key: "gross_weight_kg", label: "Gross weight (kg)", kind: "number", labels: ["Total Gross Weight", "Gross Weight"] },
      { key: "freight_terms", label: "Freight terms", kind: "string", labels: ["Freight"] },
    ],
    lineKey: "containers",
    lineLabel: "Container",
    line: [
      { key: "container_no", label: "Container no.", kind: "code" },
      { key: "seal_no", label: "Seal no.", kind: "code" },
      { key: "packages", label: "Packages", kind: "number" },
      { key: "gross_weight_kg", label: "Gross weight (kg)", kind: "number" },
    ],
  },
};

/* ---------- the shape every extracted value takes ---------- */

export type BBox = [number, number, number, number]; // x0, y0, x1, y1 in PDF points, top-left origin

export interface Evidence {
  page: number;
  text: string;
  bbox: BBox | null;
}

export type FieldStatus = "ok" | "review" | "corrected" | "accepted";
export type FieldValue = string | number | string[] | null;

export interface Reading {
  by: string; // "granite" | "text-layer" | "granite-vision"
  value: FieldValue;
}

export interface Field {
  value: FieldValue;
  /** As printed, for display. */
  raw: string | null;
  evidence: Evidence | null;
  confidence: number;
  status: FieldStatus;
  readings: Reading[];
  /** Confidence parts, so the screen can explain the score. */
  parts?: { A: number; R: number; Q: number; E: number };
  flags: string[];
}

export type FieldMap = Record<string, Field>;

export interface ExtractedDoc {
  id: string; // invoice | packing_list | bill_of_lading
  type: DocType;
  pages: number[];
  method: "keyword" | "model";
  header: FieldMap;
  lines: FieldMap[];
  status: "ok" | "review";
  notes: string[];
}

/* ---------- what the model must return ---------- */

const modelValue = z.union([z.string(), z.number(), z.array(z.string()), z.null()]);
const modelField = z
  .object({ value: modelValue.optional(), source: z.string().nullable().optional() })
  .passthrough();

export const ModelReply = z.object({
  fields: z.record(z.string(), modelField),
  items: z.array(z.record(z.string(), modelField)).default([]),
});
export type ModelReply = z.infer<typeof ModelReply>;

/** A JSON schema for the reply, generated from the spec, sent to Granite. */
export function replyJsonSchema(type: DocType) {
  const spec = SPECS[type];
  const fieldSchema = (f: FieldSpec) => ({
    type: "object",
    properties: {
      value:
        f.kind === "number"
          ? { type: ["number", "null"] }
          : f.kind === "list"
            ? { type: ["array", "null"], items: { type: "string" } }
            : { type: ["string", "null"] },
      source: { type: ["string", "null"], description: "exact text copied from the document" },
    },
    required: ["value", "source"],
  });
  return {
    type: "object",
    properties: {
      fields: {
        type: "object",
        properties: Object.fromEntries(spec.header.map((f) => [f.key, fieldSchema(f)])),
        required: spec.header.map((f) => f.key),
      },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: Object.fromEntries(spec.line.map((f) => [f.key, fieldSchema(f)])),
          required: spec.line.map((f) => f.key),
        },
      },
    },
    required: ["fields", "items"],
  };
}

export function emptyField(): Field {
  return { value: null, raw: null, evidence: null, confidence: 0, status: "review", readings: [], flags: [] };
}
