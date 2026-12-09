# Travel ERP

A travel agency ERP built with Next.js and MongoDB, following the design of the clickable prototype
(still available at `/prototype.html` once deployed).

## What's in this phase

- **Sign-in** for staff, with a one-time setup page that creates the first administrator.
- **Contacts**: customers, B2B agencies, corporate accounts and suppliers, with search and filters.
- **CRM**: opportunities in a drag-and-drop pipeline or a list, with a customer picker that searches
  existing contacts or creates a new one on the spot.
- **Activity log** on every contact and opportunity: changes are recorded by the server, and staff can add notes.
- **Settings**: company details, markup rules by channel and staff users (administrators only).
- **Bookings** (phase 2): trip files with trip types (return, one way, service only), services with From and To
  dates, suppliers, costs, markups and prices, customer and internal notes, and the Draft, Confirmed, Ticketed and
  Cancelled flow with credit-limit checks for agencies and corporate accounts.
- **Convert an opportunity to a booking** from the CRM; the opportunity becomes Won and links to the booking.
- **Documents** on bookings: tickets, vouchers, e-visas and passports in a private Vercel Blob store. Large photos
  are shrunk in the browser before upload, and files open only through the app after a sign-in check.
- **Invoicing** (phase 3): create a draft invoice from a confirmed or ticketed booking, with VAT per service type
  from Settings, then post it to give it a number (INV/2026/0001). Record customer payments into a bank, cash or
  wallet account; each payment gets a receipt number and a printable receipt. A Payments received tab lists them all.
- **Purchasing** (phase 3): purchase orders are created per supplier when a booking is confirmed (or on demand),
  then confirmed, billed with the supplier's bill number, and paid with a printable payment voucher.
- **Expenses** (phase 3): water, stationery, rent and other running costs, by category, paid from an account or
  on credit with a vendor, with a monthly total.
- **Credit limits** now count unpaid invoices as well as open bookings.
- **Accounting** (phase 4, administrators only): journal entries are created automatically from posted invoices,
  customer payments, supplier bills and payments, and posted expenses, on a starter Lebanese chart of accounts
  (classes 1 to 7). If a document goes back to draft or changes, its entry follows. Manual entries cover opening
  balances and adjustments and post only when debits equal credits. Reports: trial balance, general ledger,
  profit and loss, balance sheet, VAT summary by quarter with LBP equivalents, and outstanding balances with ageing.
  Settings choose which account each service, expense category and payment account posts to, and hold currency rates.
- **B2B portal, part 1** (phase 5): customers, agencies and corporate accounts sign in at `/portal` with their own
  accounts, separate from staff sign-in. Staff tick Portal access on a contact, then invite its people from the
  B2B portal app; each person sets their own password from a one-time link. Built-in roles (Account admin, Booker,
  Finance, Viewer, Traveller) plus custom roles control requests, quote acceptance with approval limits, bookings,
  prices, personal documents, invoices, the statement and team management, and every rule is checked on the server.
  Requests appear in the CRM pipeline and stay in step both ways. After 5 wrong passwords, staff and portal
  accounts are locked for 15 minutes.
- **B2B portal, part 2**: suppliers sign in at the same `/portal`. They see purchase orders once you confirm
  them (never your selling prices or internal notes), confirm them with their own reference, message your team,
  upload their bill for you to check and record, and see payment vouchers and their statement. Supplier roles:
  Supplier admin, Reservations and Accounts. Staff and account admins can edit a portal user's name and email.
- VAT now defaults to 0% for every service type; 11% stays available on each line.
- **Products and pricing** (phase 6): a catalogue of the services you sell often, each with its supplier, cost,
  markup (channel default, percentage or fixed USD) and VAT. The list shows the selling price for B2C, B2B and
  Corporate. On a booking, Add from catalogue fills in the service in one click; changing a product later never
  changes bookings already made. Products used on bookings are archived rather than deleted.
- **Calendar** (phase 6): a month grid and a list, built live from your records: departures and returns, hotel
  check-ins and check-outs and other services, customer payments due, supplier payments due, travel dates of open
  opportunities, portal quotes about to expire, and shared reminders your team adds.
- **Reports** (phase 7): sales, cost and margin for confirmed bookings (by booking date, before VAT) over the last
  12 months, a year, a quarter or a month. Overview with a monthly chart; tables by month, channel, service type,
  staff member, customer, destination, supplier and catalogue product; pipeline and portal request figures.
  Each table exports to CSV for Excel, and the page prints cleanly.
- **Email sending** (phase 8, part 1): Settings → Email sending connects your mailbox over SMTP (Zoho:
  smtppro.zoho.com, port 465, an application-specific password). The password is stored encrypted with a key
  derived from AUTH_SECRET and never shown again. The ERP then emails portal invitations and new-password links
  (with Forgot your password on the portal sign-in), notifies customers and suppliers of quotes, approvals,
  messages, new orders and payments, notifies your team of new requests, accepted quotes and supplier actions,
  and can send shared documents directly. Every email is in the log in Settings. If sending fails or is off,
  nothing else is affected: links are still shown to copy.
- **Marketing** (phase 8, part 2): audiences are saved filters over contacts and bookings (type, country, city,
  destination travelled to, booked or not within N months, minimum spent, portal access), recalculated each time.
  Campaigns are written in the ERP with a live preview, tested through your own mailbox, then sent or scheduled
  through **Mailchimp or Brevo** (choose in Marketing → Connection; both keys can be stored, encrypted). Only
  contacts with an email and Marketing messages set to Subscribed receive campaigns. Results (delivered, opened,
  clicked, unsubscribed, bounced) are read back, and anyone who unsubscribes or bounces is switched off in the ERP.
  For tests, MAILCHIMP_API_BASE and BREVO_API_BASE can point the ERP at a simulated service.
- **Document layouts** (phase 8, part 3): Settings → Documents sets the company logo (PNG, JPG or WebP, shrunk in
  the browser and kept with the settings) and, per document, the title, accent colour, logo and tax lines,
  signature boxes, footer note and terms, with a live preview. Defaults reproduce the original documents. The logo
  is also served publicly at /logo for emails and the portal.
- **Appearance**: colour presets, light or dark, font, spacing and corners, applied to the ERP and the portal.
- **Two-step sign-in** for staff: each person turns it on under Settings → Your account with any authenticator app
  (RFC 6238 codes, checked against the standard's test values). The secret is stored encrypted, recovery codes only
  as hashes; a code can't be reused, wrong codes count towards the sign-in lock, and administrators can reset it.
- **Rates desk** (phase 9): one search for flights, hotels, transfers and insurance across every connected
  provider, run in parallel with a 25-second limit each, results in USD (other currencies converted with the
  Accounting exchange rates) and priced for the chosen customer's channel. Selected results become a new draft
  booking, go into an existing draft, or become a portal quote that books exactly those services when accepted.
  On the booking, each service is reserved with its provider after a price re-check (a change must be accepted),
  showing the PNR or confirmation, ticketing limits and free-cancellation deadlines (also on the Calendar), and
  can be cancelled with any fee recorded. Reserved costs can't be edited and provider links can't be forged from
  the form. Rates → Connections (administrators) holds each provider account: test or live, the supplier its
  costs are booked under, encrypted credentials, a connection check and a 30-day call log.
  **Adding a real provider:** write one file in `src/lib/rates/` implementing `Connector` (search, recheck,
  reserve, cancel, check; see `types.ts` and `demo.ts`) and list it in `registry.ts`.
- **Duffel connector** (phase 9.1): flights through Duffel (src/lib/rates/duffel.ts, API v2). Add a connection
  with a duffel_test_ token for test mode (Duffel's fictional airline, nothing charged) or duffel_live_ for live;
  the token type must match the mode. Offers that can be held are reserved as a hold and issued later with
  **Issue ticket** (paid from the Duffel balance); pay-now offers are ticketed at once. Cancellation creates and
  confirms a Duffel order cancellation and records the penalty as the fee. DUFFEL_API_BASE can point at a test server.
- **Flight filters** (phase 9.2): flight results show Best, Cheapest and Fastest tabs (price and average duration),
  and filters for stops, baggage, departure and arrival times, journey duration, layover time, airlines,
  connecting airports, refundable or holdable, price and lower emissions. Rules live in src/lib/flightfilter.ts;
  up to 200 offers per provider, shown 50 at a time.
- **Service details in booking notes** (phase 9.3): every Rates desk service added to a booking (new booking,
  added to a draft, or an accepted portal quote) writes its full details into the booking's internal notes:
  each flight segment with flight number and times, connection times, baggage, CO₂, fare conditions, refund and
  deadlines, provider and offer reference, cost, markup and selling price. Customer notes are never touched.
- **PNRs and confirmation numbers** (phase 9.5): reserving keeps the provider's order id for its own calls and the
  airline PNR or hotel confirmation number separately. The reference is added to the service's first line (so it
  prints on the booking confirmation), shown in Provider reservations, and every reserve, issue and cancel adds a
  dated line to the internal notes (PNR, provider order, ticketing deadline, cancellation fee).
- **Credit notes, refunds, cancelled payments, currencies** (phase 10.7): src/lib/credits.ts. Cancel payment (customer
  receipts and supplier vouchers) keeps the payment listed as cancelled with the reason and adds a mirror reversal
  entry; the document goes back to unpaid. Credit notes (CN/YYYY/NNNN; supplier SCN-NNNN with their reference) credit
  all or part of a posted invoice or a recorded bill, are applied first to its open balance (a "credit" entry in its
  payments), and the rest can be refunded (RF-NNNN / SR-NNNN, cancellable) or applied to another open document of the
  same partner and currency. Invoices with credit notes can't go back to draft. Invoices can be in any currency set in
  Accounting settings, at a rate fixed on the invoice; the books, statements and totals stay in USD. New documents:
  credit note and refund voucher (print, share, layouts). Invoicing has a Credit notes and refunds tab.
- **Global Visa, setup** (phase 11.0): Visas → Visa setup (/visas/setup, role area `visasetup`). Collections
  `visaDests`, `visaProducts`, `visaReqs` (requirement library), `visaRules`, `countryGroups`; settings `visa`
  (switched-off passports, extra grid rows, default residence). src/lib/visa.ts holds the shapes and the two engines,
  safe in the browser: eligibility (`decideDestination`: the most specific matching rule wins — passport by name 4,
  through a group 3, all-except 2, all 1, ×100; residence the same ×10; +5 with an extra condition; ties go to the most
  cautious result; a condition whose answer isn't known yet is reported as a question) and the form (`evaluateForm`:
  product requirements resolved from the library, then if → then conditions: require, optional, hide, show, surcharge,
  warn, block). src/lib/visadb.ts: reading, first-use seed (4 groups, 28 starter requirements), coverage grid and rule
  tester. src/lib/visaxlsx.ts: whole catalogue to and from Excel (Groups, Library, Destinations, Products, Rules; the
  rules of each destination on the sheet are replaced, unless one of its rows has a problem). One API route:
  src/app/api/visa-setup/[a] (and [a]/[b], [a]/[b]/[c]) with the handlers in src/lib/visaroutes.ts. Checklist steps carry due rules and follow-up flags, used from 11.2.
  11.0.2–11.0.3: destinations are added region first (REGION_COUNTRIES / regionOf in countries.ts) and listed by
  region; Clone on destination and product rows; a field hidden by default and shown by a condition is placed right
  after the field that condition checks, in that field's section.
- **Global Visa, requests** (phase 11.1): collection `visaRequests` (VIS-NNNN), src/lib/visareq.ts (create, edit, the
  full check `checkVR`: missing fields and documents per traveller and for the request, passport validity after return,
  blocks, eligibility per traveller with their age; price per traveller = adult or child price, rule override, condition
  surcharges, express), files in src/lib/filestore.ts (private Blob; LOCAL_FILES_DIR for local tests only; 4 MB per
  file). Portal: /portal/visas (role permissions `visas` and `approveVisas`, older custom roles fall back to requests /
  approveQuotes). Agency approval: contact `visaApproval {on, above}`, set by staff on the contact page or by the
  agency's admin on the portal Team page; approvers' own requests go straight through. Staff: /visas (area `visas`),
  /visas/requests/new prepares a request for an agency; when the agency requires approval, staff send it for approval
  or skip with a reason. APIs: src/app/api/visas/[a]… and src/app/api/portal/visas/[a]…, handlers in
  src/lib/visareqroutes.ts. Statuses so far: draft, approval, submitted, cancelled (11.2 adds the visa desk).
  11.1.1: CRM link — a request sent to us creates an opportunity (source “Visa request”, value = total) unless it was
  started from one (/visas/requests/new?lead=…); the opportunity follows its value, travellers and date, gets its
  messages in the activity, and is marked lost when a request it created is cancelled (`syncLead`). Staff requests can
  be for individual customers (B2C), priced with the product's `priceB2C` / `childPriceB2C`. /visas is the dashboard
  (src/lib/visadash.ts: KPIs, busiest destinations and clients, filters, Excel export).
- **Global Visa, desk** (phase 11.2): src/lib/visadesk.ts. Statuses submitted → review (accepted: assigned,
  checklist copied with due dates, booking with one visa line per traveller + draft invoice) → info (client fixes
  the items marked “Needs fixing”, then sends back) → process (lodged; embassy reference, appointment, expected
  decision) → done (outcome per traveller; approved needs the visa file, reqKey `__visa`). The opportunity moves
  New → Qualified → Won/Lost. Steps with due dates feed the dashboard follow-ups and the calendar. Retention: the
  daily cron (/api/cron/backup) deletes request documents `retentionDays` (Visa setup → settings, default 90) after
  closing, keeping the visa files. The portal never receives steps, internal notes, booking or invoice links
  (`forPortal`). Also: ERP forgot password (/api/auth/forgot, /reset/[token], one-hour links), administrator
  New password link, Change my password in Settings; numbered requirements; file previews (FilePreview).
- **10.12.1, supplier bills**: each bill stores a due date (typed, or bill date + the supplier's payment days
  `paymentDays` on the contact, else Settings' supplier terms), used by supplier aging and the Calendar. A recorded bill
  can be corrected (action editBill): its number at any time, its dates and notes while nothing is paid, credited or
  reconciled on it (the entry follows the date; audit-logged with before → after). "Back to purchase order" (action
  unbill) removes an unpaid bill and its entry so the lines can change. The same bill number from the same supplier asks
  for confirmation (allowDuplicate). Reconciliation includes invoices in other currencies at their own rate.
- **Agencies on both sides** (phase 10.12): an agency contact can be "Also a supplier" (SUPPLIER_FILTER / isSupplier in
  constants.ts): it appears in supplier lists and purchase orders. Portal users get roleId (buying) and supplierRoleId
  (selling); users with both switch sides (cookie portal_side, POST /api/portal/side). Reconciliation (src/lib/recon.ts,
  collection `recons`, REC-NNNN): chosen open USD invoices and bills are matched oldest first for the smaller total; each
  document gets a "recon" line in its payments, and one OD entry debits Payable and credits Receivable; cancelling
  reverses it. Agency page "Both sides" panel, Outstanding "Agencies on both sides", printable reconciliation statement,
  customer statement with what we owe and the net. Merge (POST /api/contacts/[id]/merge, admin): a supplier record of the
  same company moves into the agency.
- **10.11**: Social posts also go to Threads (graph.threads.net; THREADS_API_BASE for tests; token renewed after 45
  days, warning in Settings if renewal fails; 500 characters) and X (api.x.com, OAuth 1.0a HMAC-SHA1 with the API key
  and secret plus the account's access token and secret; X_API_BASE for tests; picture uploaded to /2/media/upload
  then attached; 280 characters; pay-per-use credits). Settings → Markups and pricing has "active until N days after
  departure" (Pricing.activeDays, default 3) for the dashboard's active bookings. Pages the role can only view open in
  view-only mode: editing controls hidden, with a note.
- **Social posts** (phase 10.10): src/lib/social.ts, src/lib/socialpost.ts. Marketing → Social posts: write once, add a
  JPEG/PNG picture (Instagram needs JPEG), choose Facebook and/or Instagram, preview, then save a draft, schedule or
  publish now (Meta Graph API v21.0; META_GRAPH_BASE for tests). Pictures are private except an unguessable public
  link (/api/public/social-media/[token]) that Meta fetches. Results per channel with links; a retry only redoes the
  channels that failed. Scheduled posts go out when /api/cron/social is called with CRON_SECRET (header or ?key=), from
  an external scheduler every few minutes on the free Vercel plan, or when Social posts is opened. Settings → Social
  media accounts: Page ID, Instagram business account ID, access token (encrypted), Check connection. Collections
  `socialposts`, `socialmedia`; SOCIAL_DIR keeps pictures in a folder for tests.
- **10.9.1**: Contacts → Download for Excel (filtered list, or Export selected), with the import's columns so a file
  can be edited and imported back (GET /api/contacts/export, audit-logged). Settings has a sticky section list with
  jump links. The dashboard has a follow-ups pane (overdue, today, this week; passports to check) beside the tiles;
  follow-ups can be marked done (noted in the activity, cleared), done with the next one set, or undone
  (POST /api/leads/[id]/followup), also from the opportunity.
- **Import, follow-ups, passports, itinerary** (phase 10.9): Contacts → Import reads Excel (.xlsx, via ExcelJS 4.4.0)
  or CSV (comma, semicolon or tab), guesses the columns, kept an hour in `imports`; duplicates by email or phone are
  skipped or updated; problems reported by row; email offers "no" unless the file says yes. Opportunities have a
  follow-up date and note (board, Calendar "Follow-ups", dashboard "Follow-ups due", CRM filter). Passport checks
  (src/lib/passports.ts): expired before or during the trip, or valid less than six months after it, and missing
  details on bookings with flights; shown on the booking, the dashboard (next 90 days) and the Calendar. The booking
  confirmation prints a flight itinerary from the Rates offer stored on each flight (src/lib/itinerary.tsx): booking
  reference, flights, local times, connections, baggage; never prices. Invoice totals show a Refunded line.
- **Roles, permissions and the audit log** (phase 10.8): src/lib/roles.ts, src/lib/areas.ts, src/lib/audit.ts,
  src/lib/costmask.ts. Each staff user is an Administrator or has a role (collection `roles`; starting roles Staff
  (full access), Sales, Reservations, Accounts, Viewer) giving No access / View / Edit per app, plus "See costs and
  margins". The page guard passes x-erp-path and x-erp-method (always overwritten); requireUser checks the role for
  every API route, the app and print layouts for every page; menu and dashboard show only allowed apps. Without
  costs: bookings, Rates results, products and reports carry selling prices only (no costs, markups, margins or
  internal notes); saving keeps real costs, catalogue products are priced from the catalogue, other new services
  arrive unpriced. Audit log (collection `audit`, kept a year): sign-ins and failures (staff and portal), refused
  access, user and role changes with before/after, settings, backups, provider reservations, cancelled payments,
  credit notes, refunds, deletions; Settings → Security audit log with filters and CSV export. A restore never
  rolls back the audit log.
- **10.7.1 fixes**: the payment amount follows the balance due and can't exceed it; the account list follows the
  payment method (transfer and cheque: bank; card: gateway or bank; cash: cash; wallet: wallet), also checked on the
  server; invoice totals show credit notes, net invoice and "Owed to the customer" (with a "Credit due to customer"
  label); Accounting → Outstanding lists credit owed to customers and by suppliers; clearer credit note wording.
- **Backups and settings transfer** (phase 10.6): Settings → Backups and settings transfer. Whole-database backups
  (every collection, BSON, gzip, AES-256-GCM with a key from AUTH_SECRET) are kept in the private Vercel Blob store
  (or BACKUP_DIR) and listed in `backups`; Back up now, Download, Upload a kept file, and Restore (type RESTORE; a
  "before restore" backup is taken first, so it can be undone). Daily at 01:00 UTC through Vercel Cron (vercel.json
  → /api/cron/backup, which requires CRON_SECRET). Retention: 14 daily, one a week for 8 weeks, 10 manual, 5
  before-restore. Settings export/import (src/lib/settingsio.ts) carries company, branding, pricing, accounting and
  chart of accounts, email, marketing and audiences, WhatsApp, enquiry sources and form, portal roles, rates
  connections, products and staff users, to load into a fresh database; secrets stay encrypted (same AUTH_SECRET).
- **CRM filters, menu, tags, WhatsApp campaigns** (phase 10.5): the CRM board and list filter by source (Website,
  WhatsApp, B2B portal, partners, typed in), created date, travel date, customer type, destination, needs attention
  and booking, with quick chips; filters live in the address and also work on GET /api/leads. The top menu is
  grouped (Sales, Finance, Customers, Reports, Settings). Contacts have tags and a separate WhatsApp-offers consent;
  the Contacts list can select many contacts to tag, untag or add to an audience. Audiences combine rules, tags and
  hand-picked contacts (or hand-picked only) and count email and WhatsApp reach separately. Campaigns can be sent on
  WhatsApp with an approved template ({name} personalises it), queued and sent in batches of 25 from the screen,
  with delivered, read, replies and STOP opt-outs (STOP turns the contact's WhatsApp offers off). Website requests
  accept page.destination for packages.
- **Website integration** (phase 10.4): Settings → Enquiry sources holds one key per sender (the Website, partners),
  shown once and stored only as a hash. Senders POST JSON to /api/public/enquiries with "Authorization: Bearer <key>",
  using the website's own field names (requestId, formType, channel, firstName/lastName or fullName, email, phone,
  subjectLabel, message, packageId, packageName, departureDate, numberOfNights, adults, children, departureCity,
  roomType, rooms, notes, submittedAt, page{type,name,id,url,price,currency}). 201 = created (opportunityRef OPP-…),
  200 + duplicate:true = same requestId from the same source already received (also when it arrives again by
  WhatsApp), 400 names the field, 401 key, 403 source off, 429 limit (120 a minute per source). Each source has
  team-email and auto-reply switches (Website off: the site sends its own) and a 30-day request log. Opportunities
  get OPP numbers, a source label and an Enquiry panel. The WhatsApp inbox's Create opportunity reads the site's
  package message (src/lib/waparse.ts), links chats quoting a known REQ- ID, and titles service and destination chats.
- **CRM search** (phase 10.3): the pipeline search also finds opportunities by the customer's name, email or phone
  (with or without spaces) and by text in the notes, such as a website enquiry ID (REQ-…).
- **Website enquiries** (phase 10, part 2): Settings → Website enquiries gives a copy-and-paste form for a WordPress
  Custom HTML block, a hosted form at /enquire (link or iframe), and a webhook address for form plugins. Enquiries
  post to /api/public/enquiry (site key, allowed websites only) and become CRM opportunities in New, linked to the
  contact with the same email or phone or to a new contact; the team is emailed and the visitor gets an automatic
  reply. Spam: hidden trap field, 3-second minimum, 5 per visitor per hour (IP kept only as a hash, for an hour).
- **WhatsApp Business** (phase 10, part 1): Meta's WhatsApp Cloud API (src/lib/whatsapp.ts). Settings → WhatsApp
  Business holds the phone number ID, business account ID, a permanent access token and the app secret (both
  encrypted), shows the webhook URL and verify token for Meta, syncs approved templates, and chooses a template per
  event. Documents go out from the share dialog (Send now on WhatsApp) with a View document link button, and
  automatically on booking confirmed, invoice posted, payment received and purchase order sent (to the contact's
  phone). The WhatsApp page is the inbox: replies arrive on /api/whatsapp/webhook (signature-checked), linked to
  contacts by phone; free text within 24 hours of the customer's last message, templates otherwise; delivery and
  read receipts and failures on every message. WHATSAPP_API_BASE can point at a test server.
- **Expired offers** (phase 9.7): provider offers expire (Duffel's after about 30 minutes). Reserving an expired
  offer repeats the original search in the background, finds the same service (for flights: same flight numbers
  and departure times; the closest fare first), saves the fresh offer and continues; a changed price still needs
  confirming, and an option no longer sold gets a clear message to search again. Each refresh is noted on the booking.
- **Airport picker** (phase 9.6): the flight search's From and To fields search every airport with an IATA code and
  scheduled flights (public/airports.json, about 4,150 airports plus multi-airport city codes like LON, PAR, NYC,
  built from the public-domain OurAirports data) by code, city, airport name or country, accents ignored, main
  airports first. A typed 3-letter code is accepted even if it isn't listed. Search rules: src/lib/airports.ts.
- **Dates as dd/mm/yyyy everywhere** (phase 9.4): every date box uses DateInput (src/components/DateInput.tsx),
  which shows dd/mm/yyyy whatever the browser's region, adds slashes while typing, refuses impossible dates, and
  keeps the browser calendar behind a button. Stored values stay YYYY-MM-DD. Rules in src/lib/dates.ts.
- **Traveller details** on bookings: title, names as in the passport, gender, date of birth, nationality, email,
  phone with country code, passport number, issuing country and expiry. Passport details are encrypted, shown only
  to staff, and never included in booking data sent to the portal. Reserving with a provider uses them, and
  names exactly which details are missing for whom.
- Upload buttons name the chosen file and pulse until it is uploaded, and the browser asks before leaving the page
  with a file chosen but not sent.
- **Share links**: every printed document can be shared by email or WhatsApp. The ERP creates a random link that
  opens only that document, without signing in, and stops working after 30 days (or when cancelled). The message
  opens in your own email app or WhatsApp, and each share is noted in the record's activity log.
- **Printing**: invoices, payment receipts, purchase orders and payment vouchers, plus booking confirmations (prices hidden by default, with a Show prices switch) and hotel vouchers,
  ready to print or save as PDF.
- Every API route checks the signed-in user on the server, and all input is validated before it reaches the database.

## Deploy on Vercel

1. **Upload the code to GitHub.** Delete the old `index.html` from the repository, then upload the contents
   of this folder (not the folder itself) so `package.json` sits at the top level.
2. **Set the framework.** In Vercel, open the project, go to **Settings → Build and Deployment** and set
   **Framework Preset** to **Next.js**. The project was first imported as a plain HTML site, so this matters.
3. **Add the database.** In the project, open **Storage** (or the **Marketplace**), add **MongoDB Atlas**,
   choose the free cluster and connect it to this project. Vercel adds `MONGODB_URI` for you.
   - If you create the cluster yourself at cloud.mongodb.com instead: create a database user, allow
     access from `0.0.0.0/0` under Network Access, and add the connection string as `MONGODB_URI`.
4. **Add the session secret.** Under **Settings → Environment Variables**, add `AUTH_SECRET` with at least
   32 random characters. Generate one with `openssl rand -base64 48`, or any password manager's generator.
5. **Add file storage (phase 2).** In the project, open **Storage → Create → Blob**, choose **Private** access,
   and connect it to this project. Vercel adds `BLOB_READ_WRITE_TOKEN` for you. Without it, everything works
   except attaching documents, which shows a clear message.
6. **Redeploy** from the **Deployments** tab (the three-dot menu on the latest deployment, then **Redeploy**),
   so the new variables are used.
7. **Open your site.** The first visit goes to `/setup`: enter the company name and your administrator
   account, and optionally load the sample data.

Choose the database region close to your users (for Lebanon, Frankfurt is a good choice) and set the
same region for Vercel functions under **Settings → Functions**.

## Run it on your computer

```bash
npm install
cp .env.example .env.local   # then fill in MONGODB_URI and AUTH_SECRET
npm run dev                  # opens on http://localhost:3000
```

## Data

| Collection | Holds |
|---|---|
| `users` | Staff accounts; passwords are stored only as bcrypt hashes |
| `contacts` | Customers, agencies, corporate accounts and suppliers |
| `leads` | CRM opportunities, linked to a contact by `contactId` |
| `activity` | The log and notes for each record (`model`, `recordId`) |
| `settings` | Company details (`company`), markup rules (`pricing`), payment terms, VAT, accounts and expense categories (`finance`) |
| `bookings` | Trip files with their services, notes and document records (`ref`, `contactId`, `status`) |
| `invoices` | Customer invoices with their lines and payments |
| `purchases` | Purchase orders, supplier bills and payments to suppliers |
| `expenses` | Running costs |
| `accounts` | Chart of accounts (code, name, type) |
| `moves` | Journal entries; automatic ones carry the key of the document they come from |
| `portalUsers` | Portal sign-ins for customer accounts; passwords and invitation tokens stored only as hashes |
| `portalRoles` | Custom portal roles (the built-in ones are in the code) |
| `requests` | Portal requests, with quote, conversation and attached files |
| `products` | Catalogue of services with cost, markup and VAT |
| `reminders` | Shared calendar reminders |
| `emails` | Log of every email sent, failed or skipped |
| `audiences` | Saved marketing audiences (filters) |
| `campaigns` | Marketing campaigns, their recipients and results |
| `connections` | Rates desk provider accounts; credentials encrypted |
| `offers` | Search results, kept 3 hours |
| `ratelog` | Provider call log, kept 30 days |
| `recons` | Reconciliations of an agency's invoices against its bills |
| `roles`, `audit` | Staff roles and their permissions; the security audit log (kept a year) |
| `credits` | Credit notes (customer and supplier), where they were applied, and refunds |
| `backups` | The list of database backups (the files are in the private file store) |
| `waqueue` | WhatsApp campaign recipients and their sending status |
| `wamessages` | WhatsApp messages in and out, with delivery status |
| `enqsources`, `enqlog` | Enquiry sources (hashed keys, switches) and their 30-day request log |
| `waleads` | Which WhatsApp chat is linked to which opportunity |
| `shares` | Share links for documents; they delete themselves when they expire |
| `counters` | Running numbers for bookings, invoices (per year), receipts, orders, vouchers and expenses |

Indexes are created automatically the first time the app connects after each deployment.
Document files themselves live in the private Blob store, never in MongoDB.

## Next phases

1. ~~Bookings~~ (done in phase 2).
2. ~~Invoicing and payments with receipts, purchasing and expenses~~ (done in phase 3).
3. ~~Accounting on the Lebanese chart of accounts, currencies and reports~~ (done in phase 4).
4. ~~B2B portal for customers~~ (phase 5, part 1). Part 2: supplier portal (done).
5. Marketing, calendar, document layouts, appearance and WhatsApp or email sharing.

## Before real use

- Move to Vercel Pro or your own servers: the Vercel Hobby plan is for non-commercial use only.
- Add a limit on repeated sign-in attempts and two-step sign-in for administrators.
- Check that backups are enabled for the database, or schedule your own exports.
