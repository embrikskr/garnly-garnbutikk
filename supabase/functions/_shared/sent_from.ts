/**
 * Hvilken butikk hver pakke i en ordre kommer fra, til e-posten med sporing. REN logikk.
 *
 * Shopify har ingen variabel for butikken som sender i e-postmalene, og er ordren delt, får kunden
 * én pakke fra hver butikk. Derfor skriver `ship.ts` alle pakkene i ordren på ett metafelt på ordren
 * (`garnly.sendt_fra`), og malen «Fraktbekreftelse» finner sin egen pakke på sporingsnummeret:
 *
 *   370438101000000001=Strikkefryd|370438101000000002=Garnkilden
 *
 * Det er ren tekst og ikke JSON, for Liquid i e-postmalene kan dele opp tekst, men ikke lese JSON.
 * Linjen som limes inn i malen, står i docs/epost/fraktbekreftelse_sendt_fra.liquid.
 */
export const SENDT_FRA = { namespace: "garnly", key: "sendt_fra", type: "single_line_text_field" } as const;

export interface Pakke {
  sporing: string | null | undefined;
  butikk: string | null | undefined;
}

/** Skilletegnene og linjeskift kan ikke stå i en verdi: da ville malen lest feil butikk. */
const rens = (s: string | null | undefined) => (s ?? "").replace(/[|=\s]+/g, " ").trim();

/**
 * Verdien til metafeltet, eller null når ingen pakke har både sporingsnummer og butikk.
 *
 * Står samme sporingsnummer to ganger, gjelder den siste: kalleren legger pakken som sendes nå, sist.
 */
export function sendtFraVerdi(pakker: Pakke[]): string | null {
  const paaNummer = new Map<string, string>();
  for (const p of pakker) {
    const nummer = rens(p.sporing).replaceAll(" ", "");
    const butikk = rens(p.butikk);
    if (nummer && butikk) paaNummer.set(nummer, butikk);
  }
  if (!paaNummer.size) return null;
  return [...paaNummer].map(([nummer, butikk]) => `${nummer}=${butikk}`).join("|");
}
