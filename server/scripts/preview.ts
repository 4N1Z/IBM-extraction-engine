import fs from "node:fs";
import { renderPages } from "../src/engine/pdf.js";
const [file, out, ...pages] = process.argv.slice(2);
const imgs = await renderPages(fs.readFileSync(file), 80, pages.length ? pages.map(Number) : undefined);
for (const [n, b] of imgs) fs.writeFileSync(`${out}-p${n}.png`, b);
