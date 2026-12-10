# Pixelgroet

Digitale uitnodigingen met een lakzegel dat je gasten zelf openbreken. Kies een ontwerp, vul je verhaal in en stuur één link. Gasten openen de envelop, zien de hele uitnodiging en laten weten of ze komen. Jij ziet de antwoorden op je eigen beheerpagina.

## Wat er in zit

- **12 ontwerpen** voor bruiloften, verjaardagen, kinderfeestjes, jubilea en meer, elk met een eigen animatie.
- **Editor** met live voorbeeld in een telefoon.
- **Versturen**: één gastlink, persoonlijke links per gast (de naam staat op de envelop en in het antwoordformulier), en knoppen voor WhatsApp, Gmail, Outlook en gewone mail.
- **Antwoorden**: gasten reageren zonder account. De organisator ziet een lijst met totalen en kan die downloaden voor Excel.
- **Mailen via Gmail**: de site kan de uitnodigingen zelf mailen naar je gasten, met een afbeelding van de kaart in de mail en (als je wilt) de kaart als pdf in de bijlage. Antwoorden op die mail komen bij jou binnen. De site mailt jou ook je beheerlink zodat je die nooit kwijtraakt, en stuurt je een mail bij elk nieuw antwoord.
- **Wie heeft hem gezien?** Gasten die je via Pixelgroet mailt krijgen een persoonlijke link met een eigen code. Op de beheerpagina zie je wie de uitnodiging heeft geopend maar nog niet heeft gereageerd, en wie hem nog niet heeft geopend. Met één knop stuur je die mensen een herinnering (hooguit één per gast per 20 uur).
- **Automatische herinnering**: een paar dagen voor het feest (standaard 3, in te stellen op 1, 2, 3 of 7 dagen of uit) krijgen gasten die komen of nog niet reageerden een mail met "zet in je agenda" (.ics-bestand en Google Agenda). Wie nee zei, krijgt niets. Na een "ja" staan dezelfde agendaknoppen ook op de uitnodiging zelf.
- **Exporteren**: de uitnodiging als pdf (één pagina in de vorm van de kaart; tik je erop, dan opent de uitnodiging) of als afbeelding, of alleen het lakzegel. De pdf staat ook op de beheerpagina.
- **Betalen via Mollie** (iDEAL, creditcard, Bancontact, Apple Pay). Er is geen gratis versie: ontwerpen en bekijken kan altijd, maar gasten openen de uitnodiging pas als er betaald is. Per kaart €2,49 (één kaart per gast, later bij te kopen), of een pakket: Feestje €59,95 (tot 50 gasten), Groot feest €124,95 (tot 150), Bruiloft €224,95 (onbeperkt). Op de pakketten nu 20% korting (aan te passen in `api/_lib/plans.js` via `KORTING`, of zonder code via de Vercel-variabele `KORTING_PROCENT`; 0 zet de korting uit). Prijzen staan in `api/_lib/plans.js`.

## Hoe het werkt

| Adres | Wat |
| --- | --- |
| `/` | Ontwerpen, editor en prijzen |
| `/u/{id}` | De uitnodiging zoals een gast hem ziet. `?voor=Naam` zet een naam op de envelop |
| `/beheer/{id}#sleutel=…` | De antwoordenlijst. Alleen te openen met de geheime sleutel |
| `/#mijn` | Uitnodigingen die je op dit apparaat hebt gemaakt |

Er zijn geen accounts. Wie een uitnodiging maakt, krijgt een geheime sleutel. De server bewaart alleen een hash daarvan, dus ook wie bij de database kan, kan er niets mee. De sleutel staat in de beheerlink en in de browser van de maker.

Een pakket wordt alleen actief nadat Mollie zelf bevestigt dat er betaald is: de server vraagt de betaling altijd opnieuw op bij Mollie, dus een nep-melding verandert niets.

```
public/index.html        de hele site (één pagina)
api/                     serverfuncties (Vercel)
  invites/index.js       POST   nieuwe uitnodiging
  invites/[id].js        GET    uitnodiging ophalen, PUT aanpassen (eigenaar)
  invites/[id]/rsvp.js   POST   antwoord van een gast
  invites/[id]/rsvps.js  GET    antwoordenlijst (eigenaar)
  invites/[id]/checkout.js POST betaling starten (eigenaar)
  invites/[id]/send.js   POST   uitnodigingen mailen naar gasten (eigenaar)
  invites/[id]/remind.js POST   herinnering naar wie nog niet reageerde (eigenaar)
  invites/[id]/agenda.js GET    de uitnodiging als agenda-bestand (.ics)
  cron/reminders.js      GET    elke ochtend: automatische herinneringen (Vercel Cron)
  mollie-webhook.js      melding van Mollie na betalen
  config.js              staat betalen aan, welke opslag
  _lib/                  gedeelde code (geen routes)
supabase/schema.sql      de tabellen
server.js                lokale server die Vercel nadoet
test/                    tests
```

## Lokaal draaien

Je hebt [Node.js](https://nodejs.org) 22 of nieuwer nodig. Er zijn geen pakketten om te installeren.

```bash
npm run dev      # http://localhost:3000
npm test
```

Zonder instellingen bewaart de lokale server alles in `.data/db.json` en staan betalen en mailen uit. Dat is genoeg om alles behalve betalen uit te proberen.

## Online zetten

Dit kost niets zolang het klein blijft: Vercel en Supabase hebben allebei een gratis laag.

1. **Supabase** (database)
   1. Maak een project op [supabase.com](https://supabase.com), regio Frankfurt of Amsterdam.
   2. Open de SQL-editor, plak de inhoud van `supabase/schema.sql` en voer hem uit. Dat kan ook later nog eens: het bestand werkt bestaande tabellen bij.
   3. Kopieer onder *Project settings → API* de **Project URL** en de **service_role**-sleutel. Die sleutel is geheim: hij hoort alleen in Vercel, nooit in de site of in Git.
2. **Mollie** (betalen)
   1. Maak een account op [mollie.com](https://www.mollie.com). Voor echte betalingen vraagt Mollie om je KvK-nummer en bankrekening.
   2. Zet onder *Betaalmethoden* iDEAL, creditcard, Bancontact en Apple Pay aan.
   3. Kopieer onder *Developers → API-sleutels* de **test**-sleutel (`test_…`). Pas als alles werkt, vervang je die door de `live_…`-sleutel.
3. **Vercel** (website)
   1. Log in op [vercel.com](https://vercel.com) met GitHub en importeer deze repository. Framework: *Other*, geen build-commando.
   2. Zet onder *Settings → Environment Variables*:

      | Naam | Waarde |
      | --- | --- |
      | `SUPABASE_URL` | Project URL uit stap 1 |
      | `SUPABASE_SERVICE_ROLE_KEY` | service_role-sleutel uit stap 1 |
      | `MOLLIE_API_KEY` | test- of live-sleutel uit stap 2 |
      | `PUBLIC_BASE_URL` | het adres van de site, bijvoorbeeld `https://kaartpost.vercel.app` |
      | `GMAIL_USER` | Gmail-adres waar de mails vandaan komen (stap 4) |
      | `GMAIL_APP_PASSWORD` | app-wachtwoord van dat account (stap 4) |
      | `CRON_SECRET` | een lange willekeurige tekst (bijvoorbeeld 32 letters en cijfers). Vercel stuurt die mee als het elke ochtend de automatische herinneringen start; zonder deze variabele gaan er geen automatische herinneringen uit |

   3. Deploy opnieuw. Op `/api/config` zie je dan `"storage":"supabase"` en `"payments":"test"`.
4. **Gmail** (mailen)
   1. Gebruik een Google-account voor de site, bijvoorbeeld een nieuw adres als `pixelgroet.uitnodigingen@gmail.com`. Mails komen van dat adres.
   2. Zet in dat account [verificatie in twee stappen](https://myaccount.google.com/signinoptions/twosv) aan.
   3. Maak een [app-wachtwoord](https://myaccount.google.com/apppasswords) met de naam "Pixelgroet". Je krijgt 16 letters.
   4. Zet in Vercel `GMAIL_USER` (het Gmail-adres) en `GMAIL_APP_PASSWORD` (de 16 letters). Op `/api/config` staat dan `"mail":"gmail"`.

   Gmail verstuurt zo'n 500 mails per dag. Wordt Pixelgroet groter, stap dan over op een mailbezorger als Resend of Postmark; alleen `api/_lib/mail.js` hoeft dan te veranderen.
5. **Automatische herinneringen**: `vercel.json` laat Vercel elke ochtend rond 8 uur (Nederlandse wintertijd) `/api/cron/reminders` openen. Dat werkt ook op het gratis Hobby-plan (één keer per dag). Nodig: `CRON_SECRET` in Vercel (zie de tabel) en de nieuwste `supabase/schema.sql` uitgevoerd. Onder *Settings → Cron Jobs* in Vercel zie je of hij draait.
6. **Eigen domein** (optioneel): koppel het onder *Settings → Domains* en pas `PUBLIC_BASE_URL` aan.

Mollie stuurt na een betaling een melding naar `/api/mollie-webhook`. Dat werkt alleen op een adres dat vanaf internet bereikbaar is, dus test betalen op Vercel en niet op localhost.

## Voor je echt geld ontvangt

- Algemene voorwaarden en een privacyverklaring (je bewaart namen en opmerkingen van gasten).
- Een KvK-inschrijving, die Mollie nodig heeft voor live betalingen.
- Btw: de prijzen zijn inclusief 21% btw.
