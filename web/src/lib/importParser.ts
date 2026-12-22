// Lettura dei file esportati dal gestionale della farmacia (CSV, TXT, XLSX).
// Riconosce da solo le colonne (EAN, descrizione, lotto, scadenza, quantità, prezzo…)
// e i formati italiani di date e prezzi. Nessun dato lascia il browser finché
// la farmacia non conferma l'importazione.

export type Field = "ean" | "name" | "lot" | "expiry" | "quantity" | "price" | "cost" | "category";
export const FIELDS: { key: Field; label: string; required: boolean }[] = [
  { key: "ean", label: "Codice (EAN o minsan)", required: true },
  { key: "name", label: "Descrizione", required: false },
  { key: "lot", label: "Lotto", required: false },
  { key: "expiry", label: "Scadenza", required: true },
  { key: "quantity", label: "Quantità / giacenza", required: true },
  { key: "price", label: "Prezzo al pubblico", required: false },
  { key: "cost", label: "Costo d'acquisto", required: false },
  { key: "category", label: "Categoria / reparto", required: false },
];

export type Category = "integratori" | "cosmesi" | "dispositivi" | "infanzia" | "igiene" | "alimenti" | "erboristeria" | "veterinaria" | "medicinale";
export type ColumnMap = Partial<Record<Field, number>>;
export type Cell = string | number | boolean | Date | null | undefined;

export interface ParsedRow {
  ean: string;
  name?: string;
  category?: Category;
  lot: string;
  expiry: string; // YYYY-MM-DD
  precision: "day" | "month";
  quantity: number;
  price_cents?: number;
  cost_cents?: number;
}
export interface RowProblem { row: number; msg: string }

// ---------------------------------------------------------------------------
// Intestazioni: sinonimi usati dai gestionali (confronto senza accenti, punti, spazi)
// ---------------------------------------------------------------------------
const SYN: Record<Field, string[]> = {
  ean: ["ean", "codiceean", "codean", "ean13", "barcode", "codiceabarre", "minsan", "codminsan", "codiceminsan", "aic", "codiceaic", "codice", "codprodotto", "codiceprodotto", "codicearticolo", "codart", "paraf", "codiceparaf"],
  name: ["descrizione", "descrizioneprodotto", "prodotto", "nome", "nomeprodotto", "denominazione", "articolo", "desc", "descr"],
  lot: ["lotto", "nlotto", "numerolotto", "lot", "batch", "codicelotto"],
  expiry: ["scadenza", "datascadenza", "datadiscadenza", "scad", "dtscadenza", "expiry", "exp", "scadenzalotto", "validita"],
  quantity: ["quantita", "qta", "qt", "giacenza", "esistenza", "pezzi", "qtagiacenza", "giacenzalotto", "quantitalotto", "stock", "disponibilita", "qtamagazzino"],
  price: ["prezzo", "prezzovendita", "prezzoalpubblico", "prezzopubblico", "pvp", "listino", "prezzolistino", "pubblico", "prezzoivato", "prezzoivainclusa"],
  cost: ["costo", "prezzoacquisto", "costoacquisto", "costomedio", "costoultimo", "prezzodiacquisto", "pa"],
  category: ["categoria", "reparto", "classe", "settore", "tipologia", "tipo", "famiglia", "categoriamerceologica"],
};
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function guessColumns(header: Cell[]): ColumnMap {
  const map: ColumnMap = {};
  const h = header.map((c) => norm(String(c ?? "")));
  // 1) uguaglianza esatta, 2) l'intestazione inizia con il sinonimo (es. "scadenza lotto")
  for (const pass of [0, 1] as const) {
    for (const f of FIELDS.map((x) => x.key)) {
      if (map[f] !== undefined) continue;
      const i = h.findIndex((col, idx) => !Object.values(map).includes(idx) && col && SYN[f].some((s) => (pass === 0 ? col === s : col.startsWith(s) && s.length >= 3)));
      if (i >= 0) map[f] = i;
    }
  }
  return map;
}

/** Trova la riga d'intestazione (alcuni export hanno righe di titolo sopra). */
export function findHeaderRow(rows: Cell[][]): number {
  let best = 0, bestScore = -1;
  rows.slice(0, 15).forEach((r, i) => {
    const m = guessColumns(r);
    const score = Object.keys(m).length + (m.ean !== undefined ? 2 : 0) + (m.expiry !== undefined ? 2 : 0);
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return best;
}

// ---------------------------------------------------------------------------
// CSV con separatore riconosciuto (; , tab |) e virgolette
// ---------------------------------------------------------------------------
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, "");
  const firstLines = t.split(/\r?\n/).slice(0, 10).join("\n");
  const counts = [";", ",", "\t", "|"].map((d) => ({ d, n: (firstLines.match(new RegExp(d === "|" ? "\\|" : d, "g")) ?? []).length }));
  const delim = counts.sort((a, b) => b.n - a.n)[0].n > 0 ? counts[0].d : ";";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"' && cell === "") q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// ---------------------------------------------------------------------------
// Valori
// ---------------------------------------------------------------------------
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const validDate = (y: number, m: number, d: number) => {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(y, m, 0).getDate();
};
const fullYear = (y: number) => (y < 100 ? 2000 + y : y);

/** Scadenza → data ISO. Con solo mese e anno vale il primo del mese (prudente). */
export function parseExpiry(v: Cell): { date: string; precision: "day" | "month" } | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date && !isNaN(v.getTime())) {
    return { date: iso(v.getFullYear(), v.getMonth() + 1, v.getDate()), precision: "day" };
  }
  if (typeof v === "number") {
    if (v > 20000 && v < 80000) { // numero di serie di Excel
      const d = new Date(Math.round((v - 25569) * 864e5));
      return { date: iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()), precision: "day" };
    }
    v = String(Math.trunc(v));
  }
  const s = String(v).trim();
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/))) { // 2027-03-31
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    return validDate(y, mo, d) ? { date: iso(y, mo, d), precision: "day" } : null;
  }
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:\s.*)?$/))) { // 31/03/2027 (giorno prima del mese)
    const [d, mo, y] = [+m[1], +m[2], fullYear(+m[3])];
    return validDate(y, mo, d) ? { date: iso(y, mo, d), precision: "day" } : null;
  }
  if ((m = s.match(/^(\d{1,2})[-/.](\d{4}|\d{2})$/))) { // 03/2027
    const [mo, y] = [+m[1], fullYear(+m[2])];
    return validDate(y, mo, 1) ? { date: iso(y, mo, 1), precision: "month" } : null;
  }
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})$/))) { // 2027-03
    const [y, mo] = [+m[1], +m[2]];
    return validDate(y, mo, 1) ? { date: iso(y, mo, 1), precision: "month" } : null;
  }
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) { // 20270331
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    return validDate(y, mo, d) ? { date: iso(y, mo, d), precision: "day" } : null;
  }
  if ((m = s.match(/^(\d{4})(\d{2})$/)) && validDate(+m[1], +m[2], 1)) { // 202703 (altrimenti prova GGMMAA)
    return { date: iso(+m[1], +m[2], 1), precision: "month" };
  }
  if ((m = s.match(/^(\d{2})(\d{2})(\d{2})$/))) { // 310327 (GGMMAA)
    const [d, mo, y] = [+m[1], +m[2], 2000 + +m[3]];
    return validDate(y, mo, d) ? { date: iso(y, mo, d), precision: "day" } : null;
  }
  return null;
}

/** "12,90" · "€ 1.234,50" · 12.9 · "12.90" → centesimi */
export function parseMoney(v: Cell): number | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  if (typeof v === "number") return isFinite(v) && v > 0 ? Math.round(v * 100) : undefined;
  let s = String(v).replace(/[€\s]|EUR/gi, "");
  if (!s) return undefined;
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = Number(s);
  return isFinite(n) && n > 0 ? Math.round(n * 100) : undefined;
}

export function parseQuantity(v: Cell): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim().replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")); // 1.234 = migliaia, 4.00 = quattro
  return isFinite(n) ? Math.max(0, Math.floor(n)) : null;
}

const ean8ok = (c: string) => {
  const d = c.split("").map(Number);
  const s = d.slice(0, 7).reduce((a, x, i) => a + x * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (s % 10)) % 10 === d[7];
};

/** Codice prodotto. Un minsan a cui Excel ha tolto lo 0 iniziale (8 cifre non EAN-8 valido) torna a 9 cifre. */
export function parseCode(v: Cell): string | null {
  if (v === null || v === undefined) return null;
  let s = typeof v === "number" ? (Number.isInteger(v) ? v.toFixed(0) : "") : String(v).trim();
  s = s.replace(/^A/i, "").replace(/[\s.-]/g, "");
  if (/e\+/i.test(s)) return null; // notazione scientifica: le cifre finali sono perse
  if (!/^\d+$/.test(s)) return null;
  if (s.length === 8 && !ean8ok(s)) s = "0" + s;
  if (s.length < 8 || s.length > 14) return null;
  return s;
}

export function parseCategory(v: Cell): Category | undefined {
  const s = norm(String(v ?? ""));
  if (!s || /^parafarmac[oi]$/.test(s)) return undefined;
  const rules: [RegExp, Category][] = [
    // "etico" solo da solo o con farmaco/prodotto: "cosmETICO" e "dietETICO" non sono medicinali
    [/medicinal|farmac|^etic[oi]|(prodott[oi]|reparto)etic[oi]|^sop$|sopotc|otc|ricetta|fascia[ac]/, "medicinale"],
    [/integrat|vitamin|sportiv|nutraceut/, "integratori"],
    [/cosm|derm|bellezza|viso|corpo|solar|trucco|makeup/, "cosmesi"],
    [/dispositiv|medicaz|elettromed|ortoped|sanitari|medical/, "dispositivi"],
    [/infanzia|bambin|baby|neonat|prima/, "infanzia"],
    [/igien|oral|dent|intim|capell|shampoo/, "igiene"],
    [/aliment|dietet|celiac|glutine|senza|nutriz/, "alimenti"],
    [/erbor|fitoter|omeopat|erbe|tisan|natural/, "erboristeria"],
    [/veterin|animal|cane|gatto|pet/, "veterinaria"],
  ];
  return rules.find(([r]) => r.test(s))?.[1];
}

// ---------------------------------------------------------------------------
// Righe → dati da importare
// ---------------------------------------------------------------------------
export function buildRows(rows: Cell[][], headerRow: number, map: ColumnMap): { rows: ParsedRow[]; problems: RowProblem[] } {
  const out: ParsedRow[] = [];
  const problems: RowProblem[] = [];
  const get = (r: Cell[], f: Field) => (map[f] === undefined ? undefined : r[map[f] as number]);
  for (let i = headerRow + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.every((c) => c === null || c === undefined || String(c).trim() === "")) continue;
    const line = i + 1;
    const ean = parseCode(get(r, "ean"));
    if (!ean) { problems.push({ row: line, msg: "codice mancante o non valido" }); continue; }
    const exp = parseExpiry(get(r, "expiry"));
    if (!exp) { problems.push({ row: line, msg: "scadenza mancante o non leggibile" }); continue; }
    const qty = parseQuantity(get(r, "quantity"));
    if (qty === null) { problems.push({ row: line, msg: "quantità mancante" }); continue; }
    const name = String(get(r, "name") ?? "").trim() || undefined;
    out.push({
      ean,
      name,
      category: parseCategory(get(r, "category")),
      lot: String(get(r, "lot") ?? "").trim().toUpperCase(),
      expiry: exp.date,
      precision: exp.precision,
      quantity: qty,
      price_cents: parseMoney(get(r, "price")),
      cost_cents: parseMoney(get(r, "cost")),
    });
  }
  // Stesso codice, lotto e scadenza su più righe (es. più ubicazioni): si sommano
  const merged = new Map<string, ParsedRow>();
  for (const r of out) {
    const k = `${r.ean}|${r.lot}|${r.expiry}`;
    const prev = merged.get(k);
    if (prev) prev.quantity += r.quantity;
    else merged.set(k, { ...r });
  }
  return { rows: [...merged.values()], problems };
}

/** Riepilogo per l'anteprima: quanti lotti per fascia di scadenza. */
export function summarize(rows: ParsedRow[], today = new Date()) {
  const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const b = { scaduti: 0, entro30: 0, da1a6mesi: 0, oltre6mesi: 0 };
  for (const r of rows) {
    if (r.quantity <= 0) continue;
    const [y, m, d] = r.expiry.split("-").map(Number);
    const days = Math.round((Date.UTC(y, m - 1, d) - t0) / 864e5);
    if (days < 0) b.scaduti++; else if (days < 30) b.entro30++; else if (days <= 182) b.da1a6mesi++; else b.oltre6mesi++;
  }
  return b;
}

/** Legge un file scelto dall'utente: righe di celle. */
export async function readFile(file: File): Promise<Cell[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) {
    const { default: readXlsxFile } = await import("read-excel-file");
    return (await readXlsxFile(file)) as Cell[][];
  }
  if (name.endsWith(".xls")) {
    throw new Error("I file .xls (Excel vecchio formato) non si leggono: dal gestionale esporta in .xlsx o .csv, oppure aprilo in Excel e salvalo come .xlsx.");
  }
  const buf = await file.arrayBuffer();
  let text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  if (text.includes("�")) text = new TextDecoder("windows-1252").decode(buf); // export con accenti in formato Windows
  return parseCsv(text);
}
