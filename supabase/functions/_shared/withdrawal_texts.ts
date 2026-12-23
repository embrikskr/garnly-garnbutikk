/**
 * Tekstene i angrefunksjonen (24.12.2026), på de ni språkene i nettbutikken: siden i temaet, og kvitteringen kunden får.
 * Ett sted: temaets locales lages av `side` her (scripts/angre-locales.ts), så siden og e-posten sier det samme.
 *
 * UTKAST: ordlyden skal godkjennes av rådgiver før siden publiseres (oppgave «Angreknapp for kunder i EU»).
 */
export type Sprak = "nb" | "da" | "en" | "sv" | "de" | "nl" | "fr" | "es" | "fi";

export type Tekster = {
  /** Siden i temaet. `{{ time }}` byttes ut av Shopify. */
  side: {
    link: string; title: string; intro: string; name: string; order: string; email: string;
    scope: string; all: string; some: string; items: string; next: string;
    review: string; whole: string; back: string; confirm: string; sending: string;
    done: string; done_text: string; error: string; required: string; bad_email: string; noscript: string;
  };
  /** Kvitteringen på e-post. */
  epost: { emne: string; tittel: string; tekst: string; mottatt: string; videre: string };
};

export const TEKSTER: Record<Sprak, Tekster> = {
  nb: {
    side: {
      link: "Angre avtalen", title: "Angre avtalen", intro: "Du trenger ikke oppgi noen grunn.", name: "Navn", order: "Ordrenummer", email: "E-post",
      scope: "Hva vil du angre?", all: "Hele ordren", some: "Noen av varene", items: "Hvilke varer?", next: "Fortsett",
      review: "Dette angrer du", whole: "Hele ordren", back: "Endre", confirm: "Bekreft at du angrer", sending: "Sender …",
      done: "Vi har fått meldingen din", done_text: "Mottatt {{ time }}. Vi sender en kvittering til {{ email }}.", error: "Meldingen ble ikke sendt. Prøv igjen, eller skriv til support@garnly.no.",
      required: "Fyll ut feltet.", bad_email: "Skriv en gyldig e-postadresse.", noscript: "Skriv til support@garnly.no for å angre avtalen.",
    },
    epost: { emne: "Vi har fått meldingen om at du angrer", tittel: "Vi har fått meldingen din", tekst: "Du har gitt beskjed om at du angrer avtalen. Dette er kvitteringen din.", mottatt: "Mottatt", videre: "Vi går gjennom meldingen og skriver til deg om retur og tilbakebetaling. Er noe feil, svar på denne e-posten." },
  },
  da: {
    side: {
      link: "Fortryd aftalen her", title: "Fortryd aftalen", intro: "Du behøver ikke at oplyse nogen grund.", name: "Navn", order: "Ordrenummer", email: "E-mail",
      scope: "Hvad vil du fortryde?", all: "Hele ordren", some: "Nogle af varerne", items: "Hvilke varer?", next: "Fortsæt",
      review: "Dette fortryder du", whole: "Hele ordren", back: "Ret", confirm: "Bekræft fortrydelse", sending: "Sender …",
      done: "Vi har modtaget din besked", done_text: "Modtaget {{ time }}. Vi sender en kvittering til {{ email }}.", error: "Beskeden blev ikke sendt. Prøv igen, eller skriv til support@garnly.no.",
      required: "Udfyld feltet.", bad_email: "Skriv en gyldig e-mailadresse.", noscript: "Skriv til support@garnly.no for at fortryde aftalen.",
    },
    epost: { emne: "Vi har modtaget din fortrydelse", tittel: "Vi har modtaget din besked", tekst: "Du har givet besked om, at du fortryder aftalen. Dette er din kvittering.", mottatt: "Modtaget", videre: "Vi gennemgår beskeden og skriver til dig om returnering og tilbagebetaling. Er noget forkert, så svar på denne e-mail." },
  },
  en: {
    side: {
      link: "Withdraw from contract here", title: "Withdraw from your contract", intro: "You do not need to give a reason.", name: "Name", order: "Order number", email: "Email",
      scope: "What do you want to withdraw from?", all: "The whole order", some: "Some of the items", items: "Which items?", next: "Continue",
      review: "You are withdrawing from", whole: "The whole order", back: "Edit", confirm: "Confirm withdrawal", sending: "Sending …",
      done: "We have received your notice", done_text: "Received {{ time }}. We are sending a receipt to {{ email }}.", error: "Your notice was not sent. Try again, or write to support@garnly.no.",
      required: "Fill in this field.", bad_email: "Enter a valid email address.", noscript: "Write to support@garnly.no to withdraw from your contract.",
    },
    epost: { emne: "We have received your withdrawal", tittel: "We have received your notice", tekst: "You have told us that you withdraw from the contract. This is your receipt.", mottatt: "Received", videre: "We will go through your notice and write to you about the return and refund. If something is wrong, reply to this email." },
  },
  sv: {
    side: {
      link: "Ångra avtalet här", title: "Ångra avtalet", intro: "Du behöver inte ange något skäl.", name: "Namn", order: "Ordernummer", email: "E-post",
      scope: "Vad vill du ångra?", all: "Hela ordern", some: "Några av varorna", items: "Vilka varor?", next: "Fortsätt",
      review: "Detta ångrar du", whole: "Hela ordern", back: "Ändra", confirm: "Bekräfta att du ångrar", sending: "Skickar …",
      done: "Vi har fått ditt meddelande", done_text: "Mottaget {{ time }}. Vi skickar ett kvitto till {{ email }}.", error: "Meddelandet skickades inte. Försök igen, eller skriv till support@garnly.no.",
      required: "Fyll i fältet.", bad_email: "Skriv en giltig e-postadress.", noscript: "Skriv till support@garnly.no för att ångra avtalet.",
    },
    epost: { emne: "Vi har fått meddelandet om att du ångrar dig", tittel: "Vi har fått ditt meddelande", tekst: "Du har meddelat att du ångrar avtalet. Detta är ditt kvitto.", mottatt: "Mottaget", videre: "Vi går igenom meddelandet och skriver till dig om retur och återbetalning. Är något fel, svara på det här mejlet." },
  },
  de: {
    side: {
      link: "Vertrag widerrufen", title: "Vertrag widerrufen", intro: "Du musst keinen Grund angeben.", name: "Name", order: "Bestellnummer", email: "E-Mail",
      scope: "Was möchtest du widerrufen?", all: "Die ganze Bestellung", some: "Einzelne Artikel", items: "Welche Artikel?", next: "Weiter",
      review: "Das widerrufst du", whole: "Die ganze Bestellung", back: "Ändern", confirm: "Widerruf bestätigen", sending: "Wird gesendet …",
      done: "Dein Widerruf ist eingegangen", done_text: "Eingegangen {{ time }}. Wir senden eine Bestätigung an {{ email }}.", error: "Dein Widerruf wurde nicht gesendet. Versuche es erneut oder schreibe an support@garnly.no.",
      required: "Bitte ausfüllen.", bad_email: "Gib eine gültige E-Mail-Adresse ein.", noscript: "Schreibe an support@garnly.no, um den Vertrag zu widerrufen.",
    },
    epost: { emne: "Dein Widerruf ist eingegangen", tittel: "Dein Widerruf ist eingegangen", tekst: "Du hast den Vertrag widerrufen. Dies ist deine Eingangsbestätigung.", mottatt: "Eingegangen", videre: "Wir prüfen deine Nachricht und schreiben dir zu Rücksendung und Erstattung. Stimmt etwas nicht, antworte auf diese E-Mail." },
  },
  nl: {
    side: {
      link: "Overeenkomst hier herroepen", title: "Overeenkomst herroepen", intro: "Je hoeft geen reden op te geven.", name: "Naam", order: "Bestelnummer", email: "E-mail",
      scope: "Wat wil je herroepen?", all: "De hele bestelling", some: "Sommige artikelen", items: "Welke artikelen?", next: "Doorgaan",
      review: "Dit herroep je", whole: "De hele bestelling", back: "Wijzigen", confirm: "Herroeping bevestigen", sending: "Verzenden …",
      done: "We hebben je bericht ontvangen", done_text: "Ontvangen {{ time }}. We sturen een ontvangstbewijs naar {{ email }}.", error: "Je bericht is niet verzonden. Probeer het opnieuw of schrijf naar support@garnly.no.",
      required: "Vul dit veld in.", bad_email: "Vul een geldig e-mailadres in.", noscript: "Schrijf naar support@garnly.no om de overeenkomst te herroepen.",
    },
    epost: { emne: "We hebben je herroeping ontvangen", tittel: "We hebben je bericht ontvangen", tekst: "Je hebt laten weten dat je de overeenkomst herroept. Dit is je ontvangstbewijs.", mottatt: "Ontvangen", videre: "We bekijken je bericht en schrijven je over de retour en terugbetaling. Klopt er iets niet, beantwoord dan deze e-mail." },
  },
  fr: {
    side: {
      link: "Renoncer au contrat ici", title: "Renoncer au contrat", intro: "Vous n’avez pas à donner de raison.", name: "Nom", order: "Numéro de commande", email: "E-mail",
      scope: "À quoi souhaitez-vous renoncer ?", all: "Toute la commande", some: "Certains articles", items: "Quels articles ?", next: "Continuer",
      review: "Vous renoncez à", whole: "Toute la commande", back: "Modifier", confirm: "Confirmer la rétractation", sending: "Envoi …",
      done: "Nous avons bien reçu votre demande", done_text: "Reçue le {{ time }}. Nous envoyons un accusé de réception à {{ email }}.", error: "Votre demande n’a pas été envoyée. Réessayez ou écrivez à support@garnly.no.",
      required: "Remplissez ce champ.", bad_email: "Saisissez une adresse e-mail valide.", noscript: "Écrivez à support@garnly.no pour renoncer au contrat.",
    },
    epost: { emne: "Nous avons reçu votre rétractation", tittel: "Nous avons bien reçu votre demande", tekst: "Vous nous avez informés que vous renoncez au contrat. Ceci est votre accusé de réception.", mottatt: "Reçue", videre: "Nous examinons votre demande et vous écrirons au sujet du retour et du remboursement. En cas d’erreur, répondez à cet e-mail." },
  },
  es: {
    side: {
      link: "Desistir del contrato aquí", title: "Desistir del contrato", intro: "No tienes que dar ningún motivo.", name: "Nombre", order: "Número de pedido", email: "Correo electrónico",
      scope: "¿De qué quieres desistir?", all: "Todo el pedido", some: "Algunos artículos", items: "¿Qué artículos?", next: "Continuar",
      review: "Vas a desistir de", whole: "Todo el pedido", back: "Cambiar", confirm: "Confirmar desistimiento", sending: "Enviando …",
      done: "Hemos recibido tu aviso", done_text: "Recibido {{ time }}. Enviamos un justificante a {{ email }}.", error: "El aviso no se ha enviado. Inténtalo de nuevo o escribe a support@garnly.no.",
      required: "Rellena este campo.", bad_email: "Escribe un correo electrónico válido.", noscript: "Escribe a support@garnly.no para desistir del contrato.",
    },
    epost: { emne: "Hemos recibido tu desistimiento", tittel: "Hemos recibido tu aviso", tekst: "Nos has comunicado que desistes del contrato. Este es tu justificante.", mottatt: "Recibido", videre: "Revisaremos tu aviso y te escribiremos sobre la devolución y el reembolso. Si algo no es correcto, responde a este correo." },
  },
  fi: {
    side: {
      link: "Peruuta sopimus tästä", title: "Peruuta sopimus", intro: "Sinun ei tarvitse kertoa syytä.", name: "Nimi", order: "Tilausnumero", email: "Sähköposti",
      scope: "Mitä haluat peruuttaa?", all: "Koko tilauksen", some: "Osan tuotteista", items: "Mitkä tuotteet?", next: "Jatka",
      review: "Peruutat nämä", whole: "Koko tilaus", back: "Muuta", confirm: "Vahvista peruutus", sending: "Lähetetään …",
      done: "Olemme vastaanottaneet ilmoituksesi", done_text: "Vastaanotettu {{ time }}. Lähetämme vahvistuksen osoitteeseen {{ email }}.", error: "Ilmoitusta ei lähetetty. Yritä uudelleen tai kirjoita osoitteeseen support@garnly.no.",
      required: "Täytä kenttä.", bad_email: "Anna kelvollinen sähköpostiosoite.", noscript: "Peruuta sopimus kirjoittamalla osoitteeseen support@garnly.no.",
    },
    epost: { emne: "Olemme vastaanottaneet peruutuksesi", tittel: "Olemme vastaanottaneet ilmoituksesi", tekst: "Olet ilmoittanut peruuttavasi sopimuksen. Tämä on vahvistuksesi.", mottatt: "Vastaanotettu", videre: "Käymme ilmoituksen läpi ja kirjoitamme sinulle palautuksesta ja hyvityksestä. Jos jokin on väärin, vastaa tähän viestiin." },
  },
};
