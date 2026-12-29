# Open-invoice-studio

![Open Invoice Studio Dashboard](assets/Screenshot%20(246).png)

A free, browser-based invoicing and small-business record-keeping
application. Open Invoice Studio helps you manage customers, create
GST-style invoices and quotations, record payments and expenses, and
review basic business reports.

The application is designed to run in a web browser without a mandatory
account or subscription. Business records are stored locally in the
browser on the device where you use the app.
Features
- Dashboard --- View invoiced, received and outstanding amounts,
  along with customer and recent-invoice information.
- Customer management --- Add, edit and delete customer records,
  including contact details, GSTIN and billing address.
- Products & services --- Maintain a reusable list of items and
  services.
- Invoices --- Create, edit, search, review, print and delete
  invoices. Track payment status and record payments.
- GST calculations --- Calculate line-item tax using the seller
  and customer states selected on a document. The app displays CGST
  and SGST for matching states, or IGST for different states.
  Amounts are rounded to paise so the tax split and grand total add up.
  If Tax Settings mark the business as not registered or on the
  composition scheme, new invoices and quotations do not add GST.
- Quotations --- Create, edit, print and manage quotations, then
  convert an accepted quotation into an invoice.
- Payments and receipts --- Record payments against invoices and
  print payment receipts.
- Expense tracking --- Record and manage business expenses.
- Reports --- Review business activity for a selected date range
  and export report data as CSV.
- Business settings --- Save business contact details, upload a
  logo, and add bank and UPI payment information. A UPI QR image can
  be displayed on printed invoices.
- Tax settings --- Set a default GST rate and choose whether
  HSN/SAC codes are required on invoice and quotation line items.
Screenshots
Add screenshots of the current application here as the project evolves.
For example:
docs/
  screenshots/
    dashboard.png
    invoices.png
    quotations.png
    tax-settings.png
Then embed them in this section using relative image paths:
![Open Invoice Studio dashboard](docs/screenshots/dashboard.png)
Getting started
Use the hosted application
Open the published application in a modern browser:

https://bibekkary.github.io/open-invoice-studio/
Run locally
1. Download or clone this repository.
2. Keep the application files together in the project folder.
3. Open index.html in a modern web browser.
If you use GitHub Desktop:
1. Open the repository in GitHub Desktop.
2. Select Repository → Show in Explorer to open the project folder.
3. Open index.html in your browser.
No backend server or database setup is required for the current
browser-based version.
Technology
The current application is built with:
- HTML
- CSS
- Vanilla JavaScript
- Browser localStorage for local data persistence
- Browser print functionality for printable documents
- CSV file generation for report exports
The current version does not require a framework, server-side database,
or user login.
Data storage and privacy
Open Invoice Studio currently stores application data in the browser's
local storage on the device and browser profile being used.

This has important implications:
- Data is not automatically synchronised between devices or browsers.
- Clearing browser data, using a private browsing session, or changing
  browser profiles may make locally stored records unavailable.
- The current application does not provide cloud backup or
  account-based recovery.
- Anyone with access to the same browser profile may be able to access
  the locally stored business records.
Back up important business records independently. Print or save
important invoices and receipts, and retain any other records you need
in a secure location. Do not rely on this application as the only copy
of your business data.
GST and accounting disclaimer
The GST features provide document calculations based on the rates and
states selected by the user. They are intended as practical
record-keeping assistance, not as tax, legal, or accounting advice.

The application's state-based CGST/SGST and IGST split is a simplified
calculation. It does not independently determine place of supply,
registration eligibility, exemptions, reverse charge, exports, special
schemes, or other statutory exceptions. GSTIN checks look at structure,
state code and check digit, and can flag a mismatch with the selected
state. They do not confirm registration with the GST portal.

Users are responsible for checking customer and business details,
HSN/SAC codes, applicable tax rates, and statutory obligations before
issuing documents. Consult a qualified tax professional when needed.
Current limitations
- Records are stored locally in the browser; there is no built-in
  cloud sync or multi-user collaboration.
- The application does not send invoices or quotations by email
  automatically.
- A saved UPI QR is displayed as an image. The application does not
  verify payments, connect to a bank, or automatically confirm a UPI
  transaction.
- Tax calculations depend on the information entered by the user and
  should be reviewed before issuing documents.
- The layout is usable on phone, tablet and desktop. On smaller screens,
  use the menu button to open navigation, and tables are shown as stacked
  cards so important details and actions stay available without scrolling
  the page sideways.
Contributing
Suggestions, bug reports and improvements are welcome.

When reporting an issue, include: - What you were trying to do. - The
steps needed to reproduce the issue. - What you expected to happen. -
What actually happened. - Your browser and operating system, if
relevant.

If you submit a code change, keep the application lightweight and
preserve its no-mandatory-login, browser-based approach unless the
project maintainers explicitly decide otherwise.
Project status
Open Invoice Studio is an evolving project. Features and behaviour may
change as development continues. Please test important workflows with
sample data before relying on the application for day-to-day business
records
