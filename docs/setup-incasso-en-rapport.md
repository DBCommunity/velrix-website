# Activeren: automatische incasso (Mollie) + maandrapport

Ongeveer 30 minuten werk. Volg de stappen op volgorde.

## 1. Database
Draai `supabase/migrations/0010_billing.sql` in de Supabase SQL-editor.
De migratie voegt alleen kolommen en tabellen toe en verandert geen bestaande data.

Draai ook `supabase/migrations/0011_prospects.sql` voor de prospects en QR-pagina's (zie hieronder).

## 2. Mollie
1. Maak een account op mollie.com en rond de verificatie af (KvK, bankrekening). Activeer **iDEAL** en **SEPA-incasso**.
   SEPA-incasso moet je bij Mollie apart aanvragen; zonder deze methode kan Mollie niet automatisch maandelijks afschrijven.
2. Kopieer de **test-API-key** (`test_...`).
3. Zet in Vercel → Settings → Environment Variables:
   - `MOLLIE_API_KEY` = `test_...`
   - `PUBLIC_BASE_URL` = `https://www.velrix.nl`
4. Redeploy en test: Admin → Abonnementen → nieuw abonnement met een eigen e-mailadres → **Betaallink**.
   De link staat nu op je klembord. Betaal in testmodus. Kijk daarna of:
   - de kolom Incasso op **automatisch** staat;
   - er een factuur "betaald" in Admin → Facturen staat.
5. Werkt het? Vervang de key door de **live-key** (`live_...`).

## 3. Maandrapport (Resend)
1. Maak een account op resend.com. Voeg het domein `velrix.nl` toe en zet de DNS-records die Resend opgeeft.
2. Zet in Vercel:
   - `RESEND_API_KEY`
   - `REPORT_FROM_EMAIL` = `VELRIX <rapport@velrix.nl>`
   - `REPORT_REPLY_TO` = `daniel@velrix.nl`
   - `CRON_SECRET` = een lange willekeurige string. Vercel stuurt die zelf mee bij de cron-aanroep.
3. De cron staat in `vercel.json` en draait op de 1e van elke maand om 07:00 UTC.
4. Testen: Admin → Abonnementen → **Maandrapport testen**. Dit is een proefrun en verstuurt niets.
   Klopt het overzicht? Klik dan op **Nu versturen**.

Klanten zonder activiteit in de maand, of zonder factuur-e-mailadres, krijgen geen rapport.

## Werkwijze bij een nieuwe klant
1. Admin → Organisaties → nieuwe organisatie (bestaande flow).
2. Admin → Abonnementen → nieuw abonnement. Kies een pakket; de bedragen worden dan automatisch ingevuld. Vul het factuur-e-mailadres in.
3. **Betaallink** → stuur de link naar de klant per mail of WhatsApp.
4. Na de betaling loopt alles vanzelf. Stopt een klant? Klik dan op **Incasso stoppen**.

Bedragen in de admin zijn **excl. btw**. Mollie schrijft ze af **incl. 21% btw**.

## Prospects: brief + QR-code per garage
1. Admin → **Prospects** → **Garages toevoegen**. Plak je lijst uit Google Sheets.
   Kolommen: Naam, Plaats, Adres, Postcode, Contactpersoon (alleen de naam is verplicht).
2. Elke garage krijgt een eigen pagina: `velrix.nl/voor/<garage>-<code>`. De code aan het eind maakt de link onraadbaar.
3. Per garage: **QR** downloadt een PNG voor op de brief. Met **CSV voor brieven** exporteer je alle adressen en links,
   om brieven samen te voegen in Word of bij een printservice.
4. Na het posten klik je op **Markeer als verstuurd**.
5. Kijk elke dag bij het filter **🔥 Bezocht, nog geen demo**. Die garages hebben je pagina bekeken.
   Stuur ze een mail, een WhatsApp of een video.

Bekijk je een pagina via het ↗-icoon in de admin? Dat telt niet als bezoek.
