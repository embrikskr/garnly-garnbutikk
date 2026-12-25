import { assertEquals } from "jsr:@std/assert@1";
import { sendtFraVerdi } from "./sent_from.ts";

/** Det samme som linjen i e-postmalen gjør i Liquid: del på «|», så på «=», og finn eget nummer. */
function malen(verdi: string | null, sporing: string): string {
  let butikk = "";
  for (const pakke of (verdi ?? "").split("|")) {
    const del = pakke.split("=");
    if (del[0] === sporing) butikk = del[1] ?? "";
  }
  return butikk;
}

Deno.test("sendt fra: én pakke gir én butikk", () => {
  const v = sendtFraVerdi([{ sporing: "370438101000000001", butikk: "Strikkefryd" }]);
  assertEquals(v, "370438101000000001=Strikkefryd");
  assertEquals(malen(v, "370438101000000001"), "Strikkefryd");
});

Deno.test("sendt fra: delt ordre, hver e-post får sin egen butikk", () => {
  const v = sendtFraVerdi([
    { sporing: "370438101000000001", butikk: "Strikkefryd" },
    { sporing: "370438101000000002", butikk: "Garnkilden" },
  ]);
  assertEquals(malen(v, "370438101000000001"), "Strikkefryd");
  assertEquals(malen(v, "370438101000000002"), "Garnkilden");
});

Deno.test("sendt fra: et ukjent sporingsnummer gir ingen butikk", () => {
  assertEquals(malen(sendtFraVerdi([{ sporing: "1", butikk: "Strikkefryd" }]), "2"), "");
});

Deno.test("sendt fra: uten sporingsnummer eller butikk skrives ingenting", () => {
  assertEquals(sendtFraVerdi([]), null);
  assertEquals(sendtFraVerdi([{ sporing: null, butikk: "Strikkefryd" }, { sporing: "1", butikk: " " }]), null);
});

Deno.test("sendt fra: pakken som ikke er sendt ennå, er ikke med", () => {
  assertEquals(
    sendtFraVerdi([{ sporing: null, butikk: "Garnkilden" }, { sporing: "1", butikk: "Strikkefryd" }]),
    "1=Strikkefryd",
  );
});

Deno.test("sendt fra: skilletegn i navnet gir ikke feil butikk", () => {
  const v = sendtFraVerdi([{ sporing: " 37 04 ", butikk: "Garn = gull | Bergen\nog omegn" }, { sporing: "2", butikk: "Garn & Tråd" }]);
  assertEquals(malen(v, "3704"), "Garn gull Bergen og omegn");
  assertEquals(malen(v, "2"), "Garn & Tråd");
});

Deno.test("sendt fra: samme nummer to ganger, den siste gjelder", () => {
  assertEquals(sendtFraVerdi([{ sporing: "1", butikk: "Garnkilden" }, { sporing: "1", butikk: "Strikkefryd" }]), "1=Strikkefryd");
});
