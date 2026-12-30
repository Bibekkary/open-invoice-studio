
# Changelog

All notable changes to Open Invoice Studio are documented here.

This project follows a simple version-based changelog format.

## [Unreleased]

### Added
- Automated tests for GST calculations, GSTIN checks, payments, numbering, and storage, run by GitHub Actions.
- Light, Dark, and System colour themes, with a top-bar control, saved browser preference, and live System updates.
- Dark theme coverage for the workspace screens, forms, tables, and dialogs. Printed invoices, quotations, receipts, and reports stay light.

## [1.2.0] - 2026-12-29

### Fixed
- Rounded GST amounts to paise so taxable value, CGST, SGST and the grand total add up.
- Stopped fully paid invoices from remaining Partially Paid because of leftover fractional amounts.
- Prevented invoice edits that would reduce the total below payments already received.
- Fixed Create Invoice staying in edit mode, and invoice edits after a customer was deleted.
- Allowed expired quotations to be saved without changing an old validity date.
- Kept logo and UPI QR changes pending until Business Settings is saved, and rejected unsafe image values.
- Refreshed Products & Services summary cards after catalogue changes.
- Stopped receipt numbers from being reused after an invoice with payments is deleted.
- Corrected Help search and outdated Help articles.

### Added
- Compact mobile navigation that closes after a page is chosen.
- Stacked card layouts for tables and line-item editors on smaller screens.
- Due-date validation, GSTIN structure checks, and duplicate-customer checks.
- A lock on quotations that have already been converted to invoices.
- Friendlier backup import errors that leave current data unchanged if import fails.
- GST is not added on new invoices or quotations when the business is unregistered or on the composition scheme.
- Phone line-item fields use the full card width, Remove is a labelled button, stacked tables keep even actions and compact status pills, and the phone dashboard uses a compact two-column layout without cutting off rupee amounts.
- Help articles describe GSTIN checks and the no-GST rule for unregistered or composition businesses.
- Business Settings stays within a 320px screen. Desktop Remove buttons show the full label, and desktop invoice Delete is visually distinct from View and Edit.
- Phone invoice and quotation previews show every line-item column without sideways scrolling, while the printed page keeps its A4 layout. Quotation previews put the business phone and email on separate lines.

### Notes
- Saved documents keep the tax amounts already recorded.
- Older invoices with a received amount but no payment date are included in report collections and grouped by the invoice date.
- Existing browser data and backup files continue to load.

## [1.1.0] - 2026-12-11

### Added
- Business settings for company information and branding.
- GST invoice creation and management.
- Quotation creation, editing, printing and invoice conversion.
- Customer and product management.
- Payment recording and payment receipts.
- Expense tracking and business reports.
- GST settings for default rates and HSN/SAC requirements.
- Backup export and restore functionality.
- Help and support articles.

### Improved
- Updated application layout and navigation.
- Improved invoice and quotation printing.
- Improved form validation and user experience.
- Improved local data management.

### Notes
- Application data is stored locally in the user's browser.
- No mandatory account or subscription is required.
- Users should export backups regularly to protect their records.

## [1.0.0] - Initial Release

### Added
- Initial browser-based invoicing application.
- Customer and invoice management.
- Basic business dashboard.
