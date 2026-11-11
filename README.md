# Trade Document Extraction Engine: demo

Prototype on synthetic documents. Built on IBM Granite and Docling.

One shipment PDF in (commercial invoice, packing list, bill of lading), validated JSON out. Every value shows its source page, a box on the page and a confidence score. Eleven plain-code rules catch mismatches between documents, and every step goes into a hash-chained, Ed25519-signed audit log that can be replayed.

## Start (three commands)

```bash
npm run setup          # installs engine + web, generates samples/shipment_{a,b,c}.pdf
cp .env.example .env   # add the watsonx.ai and Docling keys
npm run dev            # engine on :4000, review screen on http://localhost:3000
```

Run `npm run probe` to check the IBM connections before a demo. It finds your watsonx region, lists the Granite models there, and converts shipment A with Docling.

Without keys the app still runs. It reads the PDF text layer and uses a deterministic reader instead of Granite, and the screen says so. That mode is a fallback only, not the demo.

## Architecture

```
web/      Next.js 15 review screen (Revaik brand). /api/* is proxied to the engine.
server/   Express engine (TypeScript, run with tsx)
  src/engine/
    ingest.ts      Docling for IBM watsonx -> positioned page cells; PDF text layer; page quality
    classify.ts    keyword scoring, Granite when unsure; groups pages per document (works on shuffled bundles)
    extract.ts     Granite fills the schema and quotes its source; evidence located on the page; retry once
    reader.ts      deterministic label/table reader: the independent second reading on digital pages
    fallback.ts    vision model re-reads scanned pages and low-confidence fields
    confidence.ts  0.4·agreement + 0.3·rules + 0.2·page quality + 0.1·evidence
    rules.ts       R1–R11 (ISO 6346, GSTIN checksum, fuzzy matching), no AI
    audit.ts       SHA-256 hash chain, Ed25519 signatures, verify; replay lives in pipeline.ts
    pipeline.ts    runs the stages, decides straight-through vs review, approve, replay
  samples/generate.ts   builds the three shipments and their answer keys
  eval/score.ts         field accuracy against the answer keys
  test/                 rules (A passes all, B fails exactly R4+R6), checksums, audit tamper detection
samples/  generated PDFs + *.answers.json
data/     runtime files, SQLite, audit signing key (git-ignored)
```

API: `POST /files` · `GET /files/:id` · `GET /files/:id/pages/:n.png` · `PATCH /files/:id/fields/:path` (value + reason) · `POST /files/:id/fields/:path/accept` · `POST /files/:id/approve` (optional override reason) · `GET /files/:id/audit` · `POST /files/:id/audit/verify` · `GET /files/:id/replay` · `GET /files/:id/output` · `POST /samples/:id/run`.

Deep links for the demo: `/files/<id>?tab=checks`, `/files/<id>?field=invoice.lines.0.quantity`.

## Sample files

`npm --prefix server run samples` writes these to `samples/`, each with an answer key (`*.answers.json`) that also records which rules should flag.

| | File | What it tests | Expected flags |
|---|---|---|---|
| A | The clean run | digital, everything agrees | none, straight through |
| B | The planted mismatch (main demo) | 4,800 vs 5,000 cartons; B/L weight +2% | R4, R6 |
| C | The hard file (scanned) | image-only, skewed, stamp over one value, pages shuffled | none on paper; OCR misreads get flagged |
| D | Another exporter, another layout | coir mats to Rotterdam, EUR, boxed invoice template, US dates, 20 pieces per carton | none |
| E | Many problems | wrong line amount, bad GSTIN, bad container check digit, other consignee on B/L, wrong invoice ref | R1, R2, R7, R9, R10, R11 |
| F | Incomplete bundle | no bill of lading | R5, R6, R7, R11 (could not check) |
| G | Shuffled, with an extra page | pages out of order plus a certificate of origin | none |

A file that is not a shipment at all (a pitch deck, a letter) is refused with an explanation instead of being run through the rules.

## Measured on 11 Nov 2026 (Docling for IBM watsonx + ibm/granite-4-h-small, eu-de)

| Shipment | Fields correct | Time |
|---|---|---|
| A | 112 / 112 | 23.9 s |
| B | 112 / 112 | 25.1 s |
| C (scan) | 91 / 96 | 45.6 s |
| D | 90 / 92 | 25.4 s |
| E | 96 / 96 | 24.9 s |
| F | 74 / 74 | 23.7 s |
| G | 80 / 80 | 24.7 s |
| **All seven samples** | **98% of fields** | |

The plan's 95% target applies to A, B and C, the nine demo documents. Quote it only as "on our synthetic sample documents".

## Demo backup: /demo

`http://localhost:3000/demo` replays a recorded run if the venue network or IBM Cloud fails. The stages play back with their recorded timings and results, without calling IBM. From then on the file is ordinary: corrections, approval, the signed audit trail, Verify chain and Replay all run for real. The screen shows a small "recorded run" marker, and the first audit entry says it is a replay.

Record the backups on the demo laptop the day before, with the engine running:

```bash
npm --prefix server run demo:record      # runs A, B, C live and saves each as a snapshot
```

Or press **Save to demo** on any finished file. Snapshots live in `data/demo/` and include the PDF and page images, so copying `data/` copies the backups. The engine itself must run, because it is local and needs no network.

## Upload pack: files to drag in live

`samples/upload/` holds four PDFs made for uploading on stage. They are not on the sample cards, so the upload looks like a new file. Each has an answer key next to it.

| File | What it shows | Expected |
|---|---|---|
| `MLE-EXP-0472_clean.pdf` | Three products, clean | straight-through, no flags |
| `MLE-EXP-0479_short-shipped.pdf` | Invoice bills 3,000 cartons of 8-inch plates, packing list ships 2,850 | review, R4 |
| `MLE-EXP-0485_bl-errors.pdf` | B/L names a different consignee; one container fails its check digit | review, R7 + R10 |
| `IHS-EXP-0031_spices-clean.pdf` | A different exporter, product, unit (KGS) and port (Jeddah) | straight-through, no flags |

Check them through the real upload route before the pitch, with the engine running:

```bash
npm --prefix server run upload:check        # one round; add "-- 3" for three rounds
npm --prefix server run samples -- upload   # rebuild the pack from samples/data.ts
```

## When watsonx.ai stops answering

The trial plan allows 2 requests per second, and it also has a **token quota**. The quota ran out on 11 Nov during testing (`403 token_quota_reached`). The client spaces calls out and retries on HTTP 429, so don't run `npm run eval` while you demo.

If watsonx.ai refuses a request (quota, auth, rate limit that outlasts the retries, or no network), the engine pauses watsonx.ai, for 60 min on a quota error and less for the others. In that time the file still runs, on Docling and the deterministic reader. Nothing pretends otherwise: the header chip reads "Granite unavailable · offline reader", the file's Extract row says why, and the Vision check is marked skipped. The upload pack reads 100% in this mode too. Shipment C (the scan) needs a model, so use `/demo` for it.

## Deploy (Railway)

Two services from this one repo, each with its own **root directory**. Both build with Railpack and no Dockerfile. Node 22 is pinned by `.node-version`.

| Service | Root directory | Variables | Notes |
|---|---|---|---|
| `engine` | `server` | everything from `.env`, plus `DATA_DIR=/data` | Add a **volume** mounted at `/data` for the database, audit keys and `/demo` recordings. `npm run build` generates the sample PDFs. Leave it unexposed. |
| `web` | `web` | `ENGINE_URL=http://${{engine.RAILWAY_PRIVATE_DOMAIN}}:${{engine.PORT}}`, `DEMO_PASSWORD=…` (optional `DEMO_USER`, default `revaik`) | Generate a public domain. `ENGINE_URL` is read at **build** time, so redeploy `web` after changing it. |

Give the engine `PORT=4000` explicitly so the reference above resolves. After the first deploy, record the `/demo` backups against the hosted engine (for example from the engine service's shell: `npm run demo:record`).

## Known gaps and honesty notes

- **Granite-Docling.** The hosted Docling service runs its standard layout + OCR pipeline. The API docs list no VLM pipeline option, so do not claim Granite-Docling-258M unless it is confirmed with IBM or run locally.
- **Vision fallback model.** The watsonx project is in eu-de, which has no Granite Vision model. The fallback uses `mistral-small-3-1-24b-instruct-2503`, and the screen shows that name. Move to a region with `granite-vision-3-3-2b`, or say "vision model" rather than "Granite Vision".
- **Built on watsonx.** Extraction does run on watsonx.ai, so "Granite on watsonx.ai" is accurate.
- **Shipment C** is generated (rasterised, skewed, noise, stamp). The plan calls for a real 200 dpi scan and a phone photo. Replace `samples/shipment_c.pdf` before the demo; it still needs an answer key.
- **HS code** 44219990 is a placeholder. Confirm it with a customs reference before printing.
- Offline operation: live runs need IBM Cloud. If the network fails, use /demo (above).
