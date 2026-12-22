import { describe, expect, it } from "vitest";
import { buildRows, findHeaderRow, guessColumns, parseCategory, parseCode, parseCsv, parseExpiry, parseMoney, parseQuantity, summarize } from "./importParser";

describe("date di scadenza", () => {
  it.each([
    ["31/03/2027", "2027-03-31", "day"],
    ["31-03-27", "2027-03-31", "day"],
    ["31.03.2027", "2027-03-31", "day"],
    ["2027-03-31", "2027-03-31", "day"],
    ["2027-03-31 00:00:00", "2027-03-31", "day"],
    ["03/2027", "2027-03-01", "month"],
    ["3/27", "2027-03-01", "month"],
    ["2027-03", "2027-03-01", "month"],
    ["20270331", "2027-03-31", "day"],
    ["202703", "2027-03-01", "month"],
    ["310327", "2027-03-31", "day"],
  ])("%s", (input, date, precision) => {
    expect(parseExpiry(input)).toEqual({ date, precision });
  });
  it("numero di serie di Excel", () => expect(parseExpiry(46477)?.date).toBe("2027-03-31"));
  it("oggetto Date", () => expect(parseExpiry(new Date(2027, 2, 31))?.date).toBe("2027-03-31"));
  it("date impossibili rifiutate", () => {
    expect(parseExpiry("31/02/2027")).toBeNull();
    expect(parseExpiry("13/2027")).toBeNull();
    expect(parseExpiry("")).toBeNull();
    expect(parseExpiry("n.d.")).toBeNull();
  });
});

describe("prezzi", () => {
  it.each([
    ["12,90", 1290], ["€ 12,90", 1290], ["1.234,50", 123450], ["12.90", 1290], ["1,234.50", 123450], [12.9, 1290], ["0", undefined], ["", undefined],
  ])("%s", (v, c) => expect(parseMoney(v as string)).toBe(c));
});

describe("codici", () => {
  it("EAN-13", () => expect(parseCode("8001234567890")).toBe("8001234567890"));
  it("EAN da numero Excel", () => expect(parseCode(8001234567890)).toBe("8001234567890"));
  it("minsan con lo 0 tolto da Excel torna a 9 cifre", () => expect(parseCode(12345678)).toBe("012345678"));
  it("minsan con la A davanti", () => expect(parseCode("A012345678")).toBe("012345678"));
  it("EAN-8 valido resta EAN-8", () => expect(parseCode("96385074")).toBe("96385074"));
  it("notazione scientifica rifiutata", () => expect(parseCode("8,00123E+12")).toBeNull());
});

describe("categorie", () => {
  it.each([
    ["INTEGRATORI ALIMENTARI", "integratori"], ["Dermocosmesi", "cosmesi"], ["SOP", "medicinale"], ["Farmaco etico", "medicinale"],
    ["Prima infanzia", "infanzia"], ["Igiene orale", "igiene"], ["Alimenti senza glutine", "alimenti"], ["Fitoterapia", "erboristeria"], ["", undefined],
  ])("%s", (v, c) => expect(parseCategory(v)).toBe(c));
});

describe("file del gestionale", () => {
  const csv = [
    "Esportazione magazzino;;;;;",
    "Farmacia di prova;;;;;",
    "Cod. Minsan/EAN;Descrizione;Reparto;N. Lotto;Data Scadenza;Giacenza;Prezzo al pubblico",
    '8001234567890;"Magnesio + B6; 60 cpr";Integratori;l24b07;31/03/2027;5;12,90',
    "8001234567890;Magnesio + B6 60 cpr;Integratori;L24B07;31/03/2027;2;12,90",
    "012345678;Tachipirina 500;SOP;T1;06/2027;10;5,00",
    "8001234567891;Crema viso;Dermocosmesi;C1;;2;24,00",
    "abc;Riga sbagliata;;;01/01/2027;1;1",
    ";;;;;;",
  ].join("\r\n");

  it("separatore ; e virgolette", () => {
    const rows = parseCsv(csv);
    expect(rows[3][1]).toBe("Magnesio + B6; 60 cpr");
  });

  it("trova l'intestazione sotto le righe di titolo e riconosce le colonne", () => {
    const rows = parseCsv(csv);
    const h = findHeaderRow(rows);
    expect(h).toBe(2);
    expect(guessColumns(rows[h])).toEqual({ ean: 0, name: 1, category: 2, lot: 3, expiry: 4, quantity: 5, price: 6 });
  });

  it("costruisce i lotti, somma i doppioni e segnala le righe scartate", () => {
    const rows = parseCsv(csv);
    const h = findHeaderRow(rows);
    const { rows: out, problems } = buildRows(rows, h, guessColumns(rows[h]));
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ ean: "8001234567890", lot: "L24B07", expiry: "2027-03-31", precision: "day", quantity: 7, price_cents: 1290, category: "integratori" });
    expect(out[1]).toMatchObject({ ean: "012345678", category: "medicinale", precision: "month", expiry: "2027-06-01" });
    expect(problems.map((p) => p.msg)).toEqual(["scadenza mancante o non leggibile", "codice mancante o non valido"]);
  });

  it("riepilogo per fasce", () => {
    const s = summarize([
      { ean: "1", lot: "", expiry: "2026-11-01", precision: "day", quantity: 1 },
      { ean: "2", lot: "", expiry: "2026-12-20", precision: "day", quantity: 1 },
      { ean: "3", lot: "", expiry: "2027-03-01", precision: "day", quantity: 1 },
      { ean: "4", lot: "", expiry: "2028-01-01", precision: "day", quantity: 1 },
    ], new Date(2026, 11, 3));
    expect(s).toEqual({ scaduti: 1, entro30: 1, da1a6mesi: 1, oltre6mesi: 1 });
  });
});

describe("casi reali", () => {
  it.each([["Cosmetico", "cosmesi"], ["Prodotto dietetico", "alimenti"], ["Etico", "medicinale"], ["SOP", "medicinale"], ["Farmaco etico", "medicinale"], ["Parafarmaco", undefined]])(
    "categoria %s", (v, c) => expect(parseCategory(v)).toBe(c));
  it.each([["4.00", 4], ["1.234", 1234], ["4,00", 4], ["12", 12], ["1.234,00", 1234]])("quantità %s", (v, n) => expect(parseQuantity(v)).toBe(n));
});
