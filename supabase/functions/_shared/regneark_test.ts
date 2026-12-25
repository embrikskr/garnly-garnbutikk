import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { ArkError, csvRader, lesArk, lesRader } from "./regneark.ts";

const t = (s: string) => new TextEncoder().encode(s);

/** Lager en ekte .xlsx (zip med deflate) av noen filer. */
async function zip(filer: Record<string, string>): Promise<Uint8Array> {
  const deler: Uint8Array[] = [], sentral: Uint8Array[] = [];
  let pos = 0;
  for (const [navn, tekst] of Object.entries(filer)) {
    const n = t(navn);
    const d = new Uint8Array(await new Response(new Blob([t(tekst)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    const lokal = new Uint8Array(30 + n.length), lv = new DataView(lokal.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, 8, true); lv.setUint32(18, d.length, true); lv.setUint16(26, n.length, true); lokal.set(n, 30);
    const s = new Uint8Array(46 + n.length), sv = new DataView(s.buffer);
    sv.setUint32(0, 0x02014b50, true); sv.setUint16(10, 8, true); sv.setUint32(20, d.length, true); sv.setUint16(28, n.length, true); sv.setUint32(42, pos, true); s.set(n, 46);
    deler.push(lokal, d); sentral.push(s); pos += lokal.length + d.length;
  }
  const slutt = new Uint8Array(22), e = new DataView(slutt.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(10, sentral.length, true); e.setUint32(16, pos, true);
  return new Uint8Array(await new Blob([...deler, ...sentral, slutt] as BlobPart[]).arrayBuffer());
}

Deno.test("CSV: norsk, dansk og tysk oppsett, og sitattegn", async () => {
  const r = await lesArk(t('\uFEFFStregkode;Navn;Antal\r\n5711028832101;"Bella; 101";1,0\r\n'));
  assertEquals(r.feil, []);
  assertEquals(r.lines, [{ ean: "5711028832101", sku: null, name: "Bella; 101", qty: 1, external_id: "r:5711028832101" }]);
  assertEquals((await lesArk(t("EAN,Bestand\n4006381333931,12"))).lines[0].qty, 12);
  assertEquals((await lesArk(t("Strekkode\tPå lager\n7072993002511\t3"))).lines[0].qty, 3);
});

Deno.test("CSV fra Excel på Windows leses med æøå", async () => {
  const b = new Uint8Array([...t("EAN;Navn;Antall\n7072993002511;Bl"), 0xe5, ...t(";2")]);
  assertEquals((await lesArk(b)).lines[0].name, "Blå");
});

Deno.test("hver linje som ikke kan brukes, meldes med linjenummer og grunn", async () => {
  const r = await lesArk(t("Lager per 24.12\n\nEAN;Varenr;Navn;Antall\n7,07E+12;;a;3\n123;;b;3\n;;c;3\n7072993002511;;d;\n7072993002511;;e;mange\n;A1;f;-2\n"));
  assertEquals(r.feil, [
    { linje: 4, hva: "odelagt_strekkode" },
    { linje: 5, hva: "ugyldig_strekkode" },
    { linje: 6, hva: "mangler_id" },
    { linje: 7, hva: "mangler_antall" },
    { linje: 8, hva: "mangler_antall" },
  ]);
  assertEquals(r.lines, [{ ean: null, sku: "A1", name: "f", qty: 0, external_id: "r:A1" }]);
});

Deno.test("mangler kolonnene, eller fila er tom", async () => {
  assertEquals((await lesArk(t("Navn;Pris\na;1"))).feil[0].hva, "mangler_kolonner");
  assertEquals(lesRader([["EAN", "Antall"]]).feil[0].hva, "tomt");
  // «Lagerverdi» og «Lagerplass» er ikke antall.
  assertEquals(lesRader([["EAN", "Lagerverdi", "Lagerplass"], ["7072993002511", "300", "4"]]).lines.length, 0);
});

Deno.test("linjeskift inne i et felt", () => {
  assertEquals(csvRader('a;b\n"x\ny";2'), [["a", "b"], ["x\ny", "2"]]);
});

Deno.test("Excel: delte tekster, tall med alle sifrene, hull i raden og et ark med eget navn", async () => {
  const fil = await zip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Lager" sheetId="1" r:id="rId3"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId3" Type="x" Target="worksheets/lager.xml"/></Relationships>',
    "xl/sharedStrings.xml": '<sst><si><t>Strekkode</t></si><si><t>Antall</t></si><si><r><t>Garn &amp; </t></r><r><t>ull</t></r></si><si><t>Navn</t></si></sst>',
    "xl/worksheets/lager.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>3</v></c><c r="D1" t="s"><v>1</v></c></row>' +
      '<row r="3"><c r="A3"><v>7.0729930025110E12</v></c><c r="B3"/><c r="C3" t="s"><v>2</v></c><c r="D3"><v>4</v></c></row>' +
      '<row r="4"><c r="A4" t="inlineStr"><is><t>5711028832101</t></is></c><c r="D4" t="e"><v>#N/A</v></c></row></sheetData></worksheet>',
  });
  const r = await lesArk(fil);
  assertEquals(r.lines, [{ ean: "7072993002511", sku: null, name: "Garn & ull", qty: 4, external_id: "r:7072993002511" }]);
  assertEquals(r.feil, [{ linje: 4, hva: "mangler_antall" }]);
});

Deno.test("gammel Excel, ødelagt zip og en fil som pakkes ut til mye mer", async () => {
  await assertRejects(() => lesArk(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), ArkError, "gammel_excel");
  await assertRejects(() => lesArk(t("PK\x03\x04tull")), ArkError, "kan_ikke_leses");
  await assertRejects(async () => lesArk(await zip({ "xl/worksheets/sheet1.xml": " ".repeat(61 * 1024 * 1024) })), ArkError, "for_stort");
});
