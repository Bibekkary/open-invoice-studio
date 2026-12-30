# Open Invoice Studio

A free, browser-based invoicing app for customers, GST-style invoices and quotations, payments, expenses, and simple business reports.

**Live app:** [https://bibekkary.github.io/open-invoice-studio/](https://bibekkary.github.io/open-invoice-studio/)

Open Invoice Studio runs in a modern web browser. It does not require an account or a subscription. Records stay in the browser on the device you use, and you can export a JSON backup when you want a separate copy.

![Dashboard with sample invoices for Northwind Paper Co.](docs/screenshots/dashboard.png)

The screenshots in this README use fictional sample data.

## Features

- **Dashboard.** Shows total invoiced, amount received, outstanding balance, customer count, and recent invoices.
- **Customers.** Add, edit, search, and delete customer records, including contact details, GSTIN, and billing address. A GSTIN already used by another customer is blocked, and a matching name or phone number shows a warning.
- **Products and services.** Keep a reusable catalogue with rate, GST rate, HSN/SAC, SKU, and active or inactive status. Active items can be selected on invoices.
- **Invoices.** Create, edit, search, filter by payment status, review, print, and delete GST-style invoices. Payment status is unpaid, partially paid, or paid.
- **GST calculations.** Line-item tax uses the seller and customer states selected on the document. Matching states show CGST and SGST. Different states show IGST. Amounts are rounded to paise so the tax split and grand total add up. If Tax Settings mark the business as not registered or on the composition scheme, new invoices and quotations do not add GST.
- **Quotations.** Create, edit, search, print, and delete quotations. An accepted quotation can be converted into an invoice. The original quotation stays saved and can no longer be edited.
- **Payments and receipts.** Record payments against invoices and print payment receipts.
- **Expenses.** Record business expenses and delete them when needed.
- **Reports.** Review sales, collections, outstanding balances, and expenses for a date range. Older invoices with a received amount but no payment date are grouped by the invoice date. Export the filtered rows as CSV, or print the report.
- **Business settings.** Save business contact details, upload a logo, and add bank and UPI payment information. A saved UPI QR image can appear on printed invoices.
- **Tax settings.** Record GST registration details, which decide whether new documents add GST, set a default GST rate, and choose whether HSN/SAC codes are required on invoice and quotation lines.
- **Help and backup.** Read in-app help articles, export a JSON backup, and restore records from a backup file.
- **Phone and tablet layout.** On smaller screens, a menu button opens navigation and tables are shown as stacked cards.
- **Light, dark, and system theme.** Choose a colour theme from the top bar. The choice is saved in this browser. Printed invoices, quotations, receipts, and reports stay on a light page.

## Screenshots

![Invoice list with fictional sample customers](docs/screenshots/invoices.png)

## Getting started

### Use the hosted app

Open the published application in a modern browser:

[https://bibekkary.github.io/open-invoice-studio/](https://bibekkary.github.io/open-invoice-studio/)

### Run locally

1. Clone this repository:

```bash
git clone https://github.com/Bibekkary/open-invoice-studio.git
cd open-invoice-studio
```

2. Keep `index.html`, `style.css`, and `app.js` together in the project folder.
3. Open `index.html` in a modern web browser.

You can also serve the folder with a local static server:

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000/](http://localhost:8000/).

If you use GitHub Desktop:

1. Open the repository in GitHub Desktop.
2. Select **Repository → Show in Explorer** to open the project folder.
3. Open `index.html` in your browser.

No backend server, database, or login is required.

A practical first run is: save your business name and state in Business Settings, add a customer, create an invoice, then export a backup from Help & Support.

## Technology

The current application is built with:

- HTML
- CSS
- Vanilla JavaScript
- Browser `localStorage` for local data persistence and the selected colour theme
- Browser print windows for invoices, quotations, and receipts
- CSV download for report exports
- JSON download and upload for local backups

## Run the tests

Automated tests check GST calculations, rounding, GSTIN checks, payment status, document numbering, and storage. They use the built-in Node.js test runner, so there are no packages to install. With Node.js 22 or newer, run this from the project folder:

```bash
node --test
```

GitHub Actions runs the same tests on every pull request and on pushes to `main`. Node.js is needed only for the tests. The app itself still runs directly in the browser.

## Project structure

```text
open-invoice-studio/
├── index.html          Application page and customer screen
├── style.css           Layout and visual styles
├── app.js              Application logic, storage, printing, and backups
├── tests/              Automated tests for the calculation logic
├── .github/workflows/  Runs the tests on GitHub
├── assets/             Existing project images
├── docs/screenshots/   README screenshots
├── CHANGELOG.md        Version history
├── CONTRIBUTING.md     Contribution notes
├── LICENSE             MIT licence
└── README.md           This file
```

## Data storage and backups

Open Invoice Studio stores application data in the browser's local storage on the device and browser profile you are using.

This has important implications:

- Data is not automatically synchronised between devices or browsers.
- Clearing browser data, using a private browsing session, or changing browser profiles may make locally stored records unavailable.
- The application does not provide cloud backup or account-based recovery.
- Anyone with access to the same browser profile may be able to open the locally stored business records.

The app does provide a **manual local backup**. Open **Help & Support** and use **Data Backup & Restore**:

- **Export Backup** downloads a JSON file named like `open-invoice-studio-backup-YYYY-MM-DD.json`.
- **Restore from Backup** imports that JSON file into the same app.

A backup includes invoices, customers, products, expenses, quotations, business settings, and tax settings. Saved logo and UPI QR images are included when they were stored in Business Settings. The backup file can contain confidential business and customer information, so keep it somewhere safe and separate from the device.

Restoring a backup replaces the records currently stored in that browser. Export a backup of the current data first if you may need it.

Back up important business records independently as well. Print or save important invoices and receipts, and retain any other records you need in a secure location. Do not rely on this application as the only copy of your business data.

## GST and accounting disclaimer

The GST features provide document calculations based on the rates and states selected by the user. They are intended as practical record-keeping assistance, not as tax, legal, or accounting advice.

The application's state-based CGST/SGST and IGST split is a simplified calculation. It does not independently determine place of supply, registration eligibility, exemptions, reverse charge, exports, special schemes, or other statutory exceptions. GSTIN checks look at structure, state code, and check digit, and can flag a mismatch with the selected state. They do not confirm registration with the GST portal or confirm compliance.

Users are responsible for checking customer and business details, HSN/SAC codes, applicable tax rates, and statutory obligations before issuing documents. Consult a qualified tax professional when needed.

## Current limitations

- Records are stored locally in the browser. There is no built-in cloud sync or multi-user collaboration.
- The application does not send invoices or quotations by email automatically.
- A saved UPI QR is displayed as an image. The application does not verify payments, connect to a bank, or automatically confirm a UPI transaction.
- Tax calculations depend on the information entered by the user and should be reviewed before issuing documents.
- Changing GST registration status in Tax Settings applies to new documents. Saved documents keep the tax amounts already recorded.
- Amounts are shown in Indian rupees.

## Contributing

Suggestions, bug reports, and improvements are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the full notes.

When reporting an issue, include:

- What you were trying to do
- The steps needed to reproduce the issue
- What you expected to happen
- What actually happened
- Your browser and operating system, if relevant

Do not include real customer information, passwords, bank details, or other confidential data.

If you submit a code change, keep the application lightweight and preserve its no-mandatory-login, browser-based approach unless the project maintainers explicitly decide otherwise.

## Licence

This project is released under the [MIT License](LICENSE).
