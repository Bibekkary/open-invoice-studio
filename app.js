/* ==========================================
   OPEN INVOICE STUDIO
   Application Foundation + Customers + GST Invoices
   ========================================== */

"use strict";

const APP_CONFIG = {
  name: "Open Invoice Studio",
  version: "1.1.0",
  defaultCurrency: "INR",
  storagePrefix: "openInvoiceStudio_"
};

const AppState = {
  currency: APP_CONFIG.defaultCurrency,
  invoices: [],
  customers: [],
  products: [],
  expenses: [],
  quotations: [],
  editingQuotationId: null,
  editingInvoiceId: null,
  business: { name: "", gstin: "", phone: "", email: "", address: "", state: "", logo: "", bankAccountName: "", bankName: "", accountNumber: "", ifsc: "", upiId: "" },
  editingCustomerId: null,
  taxSettings: { gstRegistered: true, registrationType: "Regular", defaultGstRate: 18, requireHsn: false }
};

const StorageManager = {
  save(key, data) {
    try {
      localStorage.setItem(APP_CONFIG.storagePrefix + key, JSON.stringify(data));
      return true;
    } catch (error) {
      console.error("Unable to save data:", error);
      alert("Your browser could not save the data. Check available storage space and browser settings.");
      return false;
    }
  },
  load(key, fallback = null) {
    try {
      const savedData = localStorage.getItem(APP_CONFIG.storagePrefix + key);
      return savedData ? JSON.parse(savedData) : fallback;
    } catch (error) {
      console.error("Unable to load data:", error);
      return fallback;
    }
  },
  remove(key) {
    localStorage.removeItem(APP_CONFIG.storagePrefix + key);
  }
};

const CurrencyManager = {
  format(amount, currency = AppState.currency) {
    return new Intl.NumberFormat("en-IN", {
      style: "currency", currency,
      minimumFractionDigits: 2, maximumFractionDigits: 2
    }).format(Number(amount) || 0);
  }
};

function makeId() {
  return (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : "id-" + Date.now() + "-" + Math.random().toString(16).slice(2);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[character]));
}

function moneyMarkup(amount) {
  return escapeHTML(CurrencyManager.format(amount)).replace(/,/g, ",<wbr>");
}

function setMoneyText(element, amount) {
  if (element) element.innerHTML = moneyMarkup(amount);
}

function roundMoney(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function todayISO() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function safeImageSrc(value) {
  const src = String(value || "").trim();
  return /^data:image\/(png|jpeg|jpg|webp);base64,[a-z0-9+/=\s]+$/i.test(src) ? src : "";
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asObject(value, fallback) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : fallback;
}

function normalizeLineAmounts(line = {}) {
  const quantity = Math.max(0, Number(line.quantity) || 0);
  const rate = Math.max(0, Number(line.rate) || 0);
  const gstRate = Math.max(0, Number(line.gstRate) || 0);
  const taxable = roundMoney(quantity * rate);
  const tax = roundMoney(taxable * gstRate / 100);
  return {
    ...line,
    quantity,
    rate: roundMoney(rate),
    gstRate,
    taxable,
    tax,
    total: roundMoney(taxable + tax)
  };
}

function getDocumentMoney(doc) {
  if (doc && Array.isArray(doc.lines) && doc.lines.length) {
    return calculateInvoiceTotals(doc.lines, doc.sellerState, doc.buyerState);
  }
  const taxable = roundMoney(doc?.taxable);
  const tax = roundMoney(doc?.tax);
  const intraState = Boolean(doc?.intraState);
  const cgst = intraState ? roundMoney(tax / 2) : 0;
  const sgst = intraState ? roundMoney(tax - cgst) : 0;
  return {
    taxable,
    tax,
    cgst,
    sgst,
    igst: intraState ? 0 : tax,
    total: roundMoney(taxable + tax),
    intraState,
    gstTypeKnown: true
  };
}

function invoicePaymentStatus(invoice) {
  const due = getInvoiceDue(invoice);
  const paid = roundMoney(invoice?.paid);
  if (due <= 0) return "Paid";
  if (paid > 0) return "Partially Paid";
  return "Unpaid";
}

function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return `"${text.replace(/"/g, '""')}"`;
}

const GSTIN_STATE_CODES = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka",
  "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh"
};

function gstinCheckDigit(gstin14) {
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let factor = 1;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const codePoint = chars.indexOf(gstin14[i]);
    if (codePoint < 0) return "";
    let digit = factor * codePoint;
    factor = factor === 1 ? 2 : 1;
    digit = Math.floor(digit / 36) + (digit % 36);
    sum += digit;
  }
  return chars[(36 - (sum % 36)) % 36];
}

function validateGstin(value) {
  const gstin = String(value || "").trim().toUpperCase();
  if (!gstin) return { ok: true, gstin: "", state: "" };
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
    return { ok: false, gstin, message: "Enter a valid 15-character GSTIN: 2-digit state code, PAN, entity code, Z, and check digit." };
  }
  const state = GSTIN_STATE_CODES[gstin.slice(0, 2)];
  if (!state) return { ok: false, gstin, message: "This GSTIN starts with an unknown state code." };
  if (gstinCheckDigit(gstin.slice(0, 14)) !== gstin[14]) {
    return { ok: false, gstin, message: "This GSTIN check digit is not valid. Check the number and try again." };
  }
  return { ok: true, gstin, state };
}

function gstinStateMismatch(gstin, selectedState) {
  const result = validateGstin(gstin);
  if (!result.ok || !result.state || !selectedState) return "";
  return result.state === selectedState ? "" : `This GSTIN belongs to ${result.state}, but the selected state is ${selectedState}.`;
}

function gstCollectionEnabled() {
  const settings = AppState.taxSettings || {};
  return settings.gstRegistered !== false && settings.registrationType !== "Composition";
}

function documentHasGst(doc) {
  if (!doc) return false;
  if (roundMoney(doc.tax) > 0) return true;
  return (doc.lines || []).some(line => Number(line.gstRate) > 0);
}

function convertedInvoiceForQuote(quote) {
  if (!quote) return null;
  return AppState.invoices.find(invoice => invoice.sourceQuotationId === quote.id)
    || (quote.convertedInvoiceNumber ? AppState.invoices.find(invoice => invoice.number === quote.convertedInvoiceNumber) : null);
}

function reportCollections() {
  const rows = [];
  AppState.invoices.forEach(invoice => {
    const payments = Array.isArray(invoice.payments) ? invoice.payments : [];
    payments.forEach(payment => {
      rows.push({
        ...payment,
        invoiceNumber: invoice.number,
        customerName: invoice.customerName,
        dateKnown: Boolean(payment.date)
      });
    });
    const recorded = roundMoney(payments.reduce((sum, payment) => sum + roundMoney(payment.amount), 0));
    const gap = roundMoney(roundMoney(invoice.paid) - recorded);
    if (gap > 0.001) {
      rows.push({
        id: `legacy-paid-${invoice.id}`,
        amount: gap,
        date: invoice.date || "",
        method: "Received amount without payment details",
        invoiceNumber: invoice.number,
        customerName: invoice.customerName,
        dateKnown: false,
        legacyPaid: true
      });
    }
  });
  return rows;
}

function friendlyBackupError(error) {
  const raw = String(error && error.message || "");
  if (error instanceof SyntaxError || /JSON|Unexpected token|Unexpected end/i.test(raw)) {
    return "This file is not a readable backup. Choose an Open Invoice Studio backup file and try again. Your current data was not changed.";
  }
  if (/valid Open Invoice Studio backup/i.test(raw)) {
    return "This does not appear to be an Open Invoice Studio backup file. Your current data was not changed.";
  }
  if (/could not store this backup/i.test(raw)) return raw;
  return "The selected file could not be restored. Your current data was not changed.";
}

function customerSelectOptions(selectedId = "", fallbackName = "") {
  const options = AppState.customers.map(customer =>
    `<option value="${escapeHTML(customer.id)}" ${customer.id === selectedId ? "selected" : ""}>${escapeHTML(customer.name)}${customer.taxId ? " — " + escapeHTML(customer.taxId) : ""}</option>`
  );
  if (selectedId && !AppState.customers.some(customer => customer.id === selectedId)) {
    options.unshift(`<option value="${escapeHTML(selectedId)}" selected>${escapeHTML(fallbackName || "Saved customer")} (removed from directory)</option>`);
  }
  return options.join("");
}

function startNewInvoice() {
  AppState.editingInvoiceId = null;
  if (!AppState.customers.length) {
    alert("Please add a customer before creating an invoice.");
    showPage("Customers");
    openCustomerForm();
    return;
  }
  showPage("Create Invoice");
}

function loadApplicationData() {
  AppState.currency = StorageManager.load("currency", APP_CONFIG.defaultCurrency);
  AppState.invoices = asArray(StorageManager.load("invoices", []));
  AppState.customers = asArray(StorageManager.load("customers", []));
  AppState.products = asArray(StorageManager.load("products", []));
  AppState.expenses = asArray(StorageManager.load("expenses", []));
  AppState.quotations = asArray(StorageManager.load("quotations", []));
  AppState.business = { ...AppState.business, ...asObject(StorageManager.load("business", AppState.business), AppState.business) };
  AppState.taxSettings = { ...AppState.taxSettings, ...asObject(StorageManager.load("taxSettings", {}), {}) };
}

function saveApplicationData() {
  StorageManager.save("currency", AppState.currency);
  StorageManager.save("invoices", AppState.invoices);
  StorageManager.save("customers", AppState.customers);
  StorageManager.save("products", AppState.products);
  StorageManager.save("expenses", AppState.expenses);
  StorageManager.save("quotations", AppState.quotations);
  StorageManager.save("business", AppState.business);
  StorageManager.save("taxSettings", AppState.taxSettings);
}

function updateDashboard() {
  const total = AppState.invoices.reduce((sum, item) => sum + getDocumentMoney(item).total, 0);
  const received = AppState.invoices.reduce((sum, item) => sum + roundMoney(item.paid), 0);
  const outstanding = AppState.invoices.reduce((sum, item) => sum + getInvoiceDue(item), 0);

  const totalEl = document.getElementById("totalInvoiced");
  const receivedEl = document.getElementById("amountReceived");
  const outstandingEl = document.getElementById("outstandingAmount");
  const customersEl = document.getElementById("totalCustomers");

  setMoneyText(totalEl, total);
  setMoneyText(receivedEl, received);
  setMoneyText(outstandingEl, outstanding);
  if (customersEl) customersEl.textContent = AppState.customers.length;
  renderRecentInvoices();
  addTableScrollHints();
}

function getNavLabel(link) {
  return Array.from(link.childNodes)
    .filter(node => node.nodeType === Node.TEXT_NODE)
    .map(node => node.textContent)
    .join("").trim();
}

function showPage(pageName, title = pageName) {
  const main = document.querySelector(".main-content");
  if (!main) return;

  const dashboardSections = Array.from(main.children).filter(element =>
    element.matches(".welcome-section, .stats-grid, .content-section")
  );
  const customerPage = document.getElementById("customerPage");
  const pageView = document.getElementById("pageView");

  const isDashboard = pageName === "Dashboard";
  const isCustomers = pageName === "Customers";

  dashboardSections.forEach(section => { section.hidden = !isDashboard; });
  if (customerPage) customerPage.hidden = !isCustomers;
  if (pageView) pageView.hidden = isDashboard || isCustomers;

  const heading = document.querySelector(".topbar h1");
  const breadcrumb = document.querySelector(".breadcrumb");
  if (heading) heading.textContent = title;
  if (breadcrumb) breadcrumb.textContent = "Workspace / " + title;

  document.querySelectorAll(".nav-link").forEach(link => {
    link.classList.toggle("active", getNavLabel(link) === pageName);
  });

  if (!isDashboard && !isCustomers && pageView) {
    pageView.innerHTML = "";
    if (pageName === "Create Invoice") renderInvoiceForm(pageView);
    else if (pageName === "Invoices") renderInvoicesPage(pageView);
    else if (pageName === "Quotations") renderQuotationsPage(pageView);
    else if (pageName === "Products & Services") renderProductsPage(pageView);
    else if (pageName === "Payments") renderPaymentsPage(pageView);
    else if (pageName === "Expenses") renderExpensesPage(pageView);
    else if (pageName === "Reports") renderReportsPage(pageView);
    else if (pageName === "Business Settings") renderBusinessSettings(pageView);
    else if (pageName === "Tax Settings") renderTaxSettingsPage(pageView);
    else if (pageName === "Help & Support") renderHelpSupportPage(pageView);
    else {
      const h2 = document.createElement("h2");
      h2.textContent = title;
      const p = document.createElement("p");
      p.textContent = "This section will be added in a later development step.";
      pageView.append(h2, p);
    }
  }

  addTableScrollHints();
  setMobileNavOpen(false);
}

function addTableScrollHints(root = document) {
  root.querySelectorAll(".table-container").forEach(container => {
    if (container.previousElementSibling?.classList.contains("table-scroll-hint")) return;
    const hint = document.createElement("p");
    hint.className = "table-scroll-hint";
    hint.textContent = "Swipe sideways to see more columns.";
    container.parentNode?.insertBefore(hint, container);
  });
  enhanceResponsiveTables(root);
  applyMobileInputHints(root);
}

function enhanceResponsiveTables(root = document) {
  const tables = [];
  if (root && root.matches && root.matches("table")) tables.push(root);
  if (root && root.querySelectorAll) root.querySelectorAll("table").forEach(table => tables.push(table));
  tables.forEach(table => {
    const headers = Array.from(table.querySelectorAll("thead th")).map(th => th.textContent.trim());
    table.classList.add("responsive-table");
    if (table.querySelector(".item-description, .quote-line-description")) {
      table.classList.add("line-item-table");
    }
    table.querySelectorAll("tbody tr").forEach(row => {
      Array.from(row.children).forEach((cell, index) => {
        if (cell.tagName !== "TD") return;
        const header = headers[index] || "";
        const isRemove = Boolean(cell.querySelector("[data-remove-item], .quote-remove-item"));
        cell.setAttribute("data-label", header || (isRemove ? "Remove" : ""));
        if (cell.querySelector("button")) cell.classList.add("card-actions");
        const removeButton = cell.querySelector("[data-remove-item], .quote-remove-item");
        if (removeButton && removeButton.textContent.trim() === "×") {
          removeButton.textContent = "Remove";
        }
      });
    });
  });
}

function applyMobileInputHints(root = document) {
  root.querySelectorAll("input, select, textarea").forEach(field => {
    if (field.matches("input[type=number], .item-quantity, .item-rate, .quote-line-quantity, .quote-line-rate, #paymentAmount, #expenseAmount, #productRate")) {
      field.setAttribute("inputmode", "decimal");
    }
    if (field.matches("input[type=tel], #customerPhone, #businessPhone")) {
      field.setAttribute("inputmode", "tel");
    }
    if (field.matches("input[type=email], #customerEmail, #businessEmail")) {
      field.setAttribute("inputmode", "email");
    }
  });
}

function setMobileNavOpen(open) {
  const sidebar = document.getElementById("appSidebar");
  const overlay = document.getElementById("navOverlay");
  const toggle = document.getElementById("menuToggle");
  document.body.classList.toggle("nav-open", open);
  if (sidebar) sidebar.classList.toggle("is-open", open);
  if (overlay) overlay.hidden = !open;
  if (toggle) {
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }
}

function initialiseSidebarNavigation() {
  const main = document.querySelector(".main-content");
  if (!main) return;

  let pageView = document.getElementById("pageView");
  if (!pageView) {
    pageView = document.createElement("section");
    pageView.className = "content-section";
    pageView.id = "pageView";
    pageView.hidden = true;
    main.insertBefore(pageView, main.querySelector(".main-footer"));
  }

  document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", event => {
      event.preventDefault();
      const label = getNavLabel(link);
      if (label === "Create Invoice") startNewInvoice();
      else showPage(label, label);
      setMobileNavOpen(false);
    });
  });

  document.getElementById("menuToggle")?.addEventListener("click", () => {
    setMobileNavOpen(!document.body.classList.contains("nav-open"));
  });
  document.getElementById("navOverlay")?.addEventListener("click", () => setMobileNavOpen(false));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") setMobileNavOpen(false);
  });

  document.getElementById("createInvoiceBtn")?.addEventListener("click", () => startNewInvoice());
  document.querySelector(".profile-button")?.addEventListener("click", () => showPage("Business Settings"));

  document.querySelectorAll(".quick-actions-grid .action-card").forEach(button => {
    const text = button.textContent.toLowerCase();
    button.addEventListener("click", () => {
      if (text.includes("invoice")) startNewInvoice();
      else if (text.includes("customer")) {
        showPage("Customers");
        openCustomerForm();
      }
      else if (text.includes("quotation")) showPage("Quotations");
      else if (text.includes("payment")) showPage("Payments");
    });
  });

  document.querySelector(".section-heading-row .text-button")?.addEventListener("click", () => showPage("Invoices"));
}

/* CUSTOMER MANAGEMENT */

function initialiseCustomerManagement() {
  document.getElementById("addCustomerBtn")?.addEventListener("click", () => openCustomerForm());
  document.getElementById("cancelCustomerBtn")?.addEventListener("click", closeCustomerForm);
  document.getElementById("customerForm")?.addEventListener("submit", event => {
    event.preventDefault();
    saveCustomerFromForm();
  });
  document.getElementById("customerSearch")?.addEventListener("input", renderCustomers);

  document.getElementById("customerTableBody")?.addEventListener("click", event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const customer = AppState.customers.find(item => item.id === button.dataset.id);
    if (!customer) return;

    if (button.dataset.action === "edit") openCustomerForm(customer);
    if (button.dataset.action === "delete" && confirm("Delete this customer? Existing invoices will not be deleted.")) {
      AppState.customers = AppState.customers.filter(item => item.id !== customer.id);
      saveApplicationData();
      renderCustomers();
      updateDashboard();
    }
  });

  renderCustomers();
}

function openCustomerForm(customer = null) {
  const section = document.getElementById("customerFormSection");
  const form = document.getElementById("customerForm");
  if (!section || !form) return;

  form.reset();
  AppState.editingCustomerId = customer ? customer.id : null;
  document.getElementById("customerFormTitle").textContent = customer ? "Edit Customer" : "Add New Customer";
  document.getElementById("customerName").value = customer?.name || "";
  document.getElementById("customerType").value = customer?.type || "individual";
  document.getElementById("customerPhone").value = customer?.phone || "";
  document.getElementById("customerEmail").value = customer?.email || "";
  document.getElementById("customerTaxId").value = customer?.taxId || "";
  document.getElementById("customerAddress").value = customer?.address || "";
  document.getElementById("customerNotes").value = customer?.notes || "";
  section.hidden = false;
  section.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeCustomerForm() {
  const section = document.getElementById("customerFormSection");
  const form = document.getElementById("customerForm");
  if (section) section.hidden = true;
  if (form) form.reset();
  AppState.editingCustomerId = null;
}

function saveCustomerFromForm() {
  const customer = {
    id: AppState.editingCustomerId || makeId(),
    name: document.getElementById("customerName").value.trim(),
    type: document.getElementById("customerType").value,
    phone: document.getElementById("customerPhone").value.trim(),
    email: document.getElementById("customerEmail").value.trim(),
    taxId: document.getElementById("customerTaxId").value.trim().toUpperCase(),
    address: document.getElementById("customerAddress").value.trim(),
    notes: document.getElementById("customerNotes").value.trim()
  };
  if (!customer.name) return alert("Please enter the customer name.");
  if (customer.taxId) {
    const gstinCheck = validateGstin(customer.taxId);
    const previous = AppState.customers.find(item => item.id === customer.id);
    const gstinUnchanged = previous && String(previous.taxId || "").toUpperCase() === customer.taxId;
    if (!gstinCheck.ok && !gstinUnchanged) return alert(gstinCheck.message);
    if (gstinCheck.ok) customer.taxId = gstinCheck.gstin;
    const duplicateGstin = AppState.customers.find(item =>
      item.id !== customer.id && String(item.taxId || "").toUpperCase() === customer.taxId
    );
    if (duplicateGstin) return alert(`Another customer already uses GSTIN ${customer.taxId}.`);
  }
  const sameName = AppState.customers.find(item =>
    item.id !== customer.id && String(item.name || "").trim().toLowerCase() === customer.name.toLowerCase()
  );
  const samePhone = customer.phone && AppState.customers.find(item =>
    item.id !== customer.id && String(item.phone || "").trim() === customer.phone
  );
  if (sameName || samePhone) {
    const reason = sameName && samePhone ? "name and phone number" : sameName ? "name" : "phone number";
    if (!confirm(`Another customer already has this ${reason}. Save this customer anyway?`)) return;
  }

  const index = AppState.customers.findIndex(item => item.id === customer.id);
  if (index >= 0) AppState.customers[index] = customer;
  else AppState.customers.push(customer);

  saveApplicationData();
  closeCustomerForm();
  renderCustomers();
  updateDashboard();
}

function renderCustomers() {
  const tbody = document.getElementById("customerTableBody");
  if (!tbody) return;

  const term = (document.getElementById("customerSearch")?.value || "").toLowerCase();
  const matches = AppState.customers.filter(customer =>
    [customer.name, customer.phone, customer.email, customer.taxId]
      .some(value => String(value || "").toLowerCase().includes(term))
  );

  tbody.innerHTML = matches.length ? matches.map(customer => `
    <tr>
      <td>${escapeHTML(customer.name)}</td>
      <td>${escapeHTML(customer.type)}</td>
      <td>${escapeHTML(customer.phone || "—")}</td>
      <td>${escapeHTML(customer.email || "—")}</td>
      <td>${escapeHTML(customer.taxId || "—")}</td>
      <td>
        <button type="button" data-action="edit" data-id="${escapeHTML(customer.id)}">Edit</button>
        <button type="button" data-action="delete" data-id="${escapeHTML(customer.id)}">Delete</button>
      </td>
    </tr>`).join("") :
    `<tr><td colspan="6" class="empty-state">${AppState.customers.length ? "No matching customers." : "No customers found. Add your first customer."}</td></tr>`;

  const businesses = AppState.customers.filter(item => item.type === "business").length;
  const individuals = AppState.customers.filter(item => item.type === "individual").length;
  const countEl = document.getElementById("customerCount");
  const businessEl = document.getElementById("businessCount");
  const individualEl = document.getElementById("individualCount");
  if (countEl) countEl.textContent = AppState.customers.length;
  if (businessEl) businessEl.textContent = businesses;
  if (individualEl) individualEl.textContent = individuals;
  addTableScrollHints(document.getElementById("customerPage") || document);
}


/* PRODUCTS & SERVICES CATALOGUE */

function renderProductsPage(container) {
  const activeProducts = AppState.products.filter(product => product.active !== false);
  const totalValue = AppState.products.reduce((sum, product) =>
    sum + (Number(product.rate) || 0), 0
  );

  container.innerHTML = `
    <div class="section-heading products-heading">
      <div>
        <h2>Products & Services</h2>
        <p>Build a reusable catalogue and add saved items directly to your invoices.</p>
      </div>
      <button type="button" class="primary-button" id="addProductBtn">+ Add Product / Service</button>
    </div>

    <div class="products-summary-grid">
      <article class="products-summary-card">
        <span>Total Catalogue Items</span>
        <strong>${AppState.products.length}</strong>
        <small>Products and services saved</small>
      </article>
      <article class="products-summary-card">
        <span>Active Items</span>
        <strong>${activeProducts.length}</strong>
        <small>Available when creating invoices</small>
      </article>
      <article class="products-summary-card">
        <span>Inactive Items</span>
        <strong>${AppState.products.length - activeProducts.length}</strong>
        <small>Hidden from invoice item selection</small>
      </article>
    </div>

    <section class="products-panel" id="productFormPanel" hidden>
      <div class="products-panel-heading">
        <div>
          <h3 id="productFormTitle">Add Product / Service</h3>
          <p>Save the standard details you use when preparing invoices.</p>
        </div>
        <button type="button" class="products-close-button" id="closeProductForm" aria-label="Close form">×</button>
      </div>
      <form id="productForm">
        <input type="hidden" id="productId">
        <div class="products-form-grid">
          <label>Product / Service Name *
            <input id="productName" type="text" maxlength="120" placeholder="e.g. Laptop, Web Design" required>
          </label>
          <label>SKU / Item Code
            <input id="productSku" type="text" maxlength="50" placeholder="Optional internal code">
          </label>
          <label>Category
            <input id="productCategory" type="text" maxlength="60" placeholder="e.g. Electronics, Consulting">
          </label>
          <label>HSN / SAC Code
            <input id="productHsn" type="text" maxlength="20" placeholder="Applicable code">
          </label>
          <label>Unit
            <input id="productUnit" type="text" maxlength="20" placeholder="e.g. pcs, hour, kg">
          </label>
          <label>Rate (₹) *
            <input id="productRate" type="number" min="0" step="0.01" placeholder="0.00" required>
          </label>
          <label>GST Rate *
            <select id="productGstRate" required>
              <option value="0">0%</option>
              <option value="5">5%</option>
              <option value="12">12%</option>
              <option value="18" selected>18%</option>
              <option value="28">28%</option>
            </select>
          </label>
          <label class="products-status-field">
            <span>Catalogue Status</span>
            <span class="products-checkbox-wrap">
              <input id="productActive" type="checkbox" checked>
              <span>Active — available on invoices</span>
            </span>
          </label>
          <label class="products-description-field">Description
            <textarea id="productDescription" rows="3" maxlength="500" placeholder="Optional details about this product or service"></textarea>
          </label>
        </div>
        <div class="products-form-actions">
          <button type="submit" class="primary-button" id="saveProductBtn">Save Product</button>
          <button type="button" id="cancelProductForm">Cancel</button>
        </div>
      </form>
    </section>

    <section class="products-panel">
      <div class="products-panel-heading">
        <div>
          <h3>Your Catalogue</h3>
          <p>Search, edit, activate or remove saved products and services.</p>
        </div>
        <span class="products-count" id="productsCount">${AppState.products.length} items</span>
      </div>
      <div class="products-toolbar">
        <input type="search" id="productsSearch" placeholder="Name, SKU, category or HSN" aria-label="Search products and services">
        <select id="productsStatusFilter" aria-label="Filter catalogue status">
          <option value="All">All items</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
        </select>
      </div>
      <div class="table-container">
        <table class="products-table">
          <thead>
            <tr>
              <th>Product / Service</th>
              <th>SKU</th>
              <th>HSN / SAC</th>
              <th>Rate</th>
              <th>GST</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="productsTableBody"></tbody>
        </table>
      </div>
      <div class="products-empty-state" id="productsEmptyState" hidden>
        <div class="products-empty-icon">📦</div>
        <strong id="productsEmptyTitle">Your catalogue is empty</strong>
        <p id="productsEmptyText">Add your first product or service to reuse it on invoices.</p>
        <button type="button" class="primary-button" id="emptyAddProductBtn">Add your first item</button>
      </div>
    </section>
    <p class="products-footnote">Product details are stored locally in this browser. Updating or deleting a catalogue item does not rewrite previously saved invoices.</p>
  `;

  const formPanel = document.getElementById("productFormPanel");
  const form = document.getElementById("productForm");
  const tableBody = document.getElementById("productsTableBody");
  const searchInput = document.getElementById("productsSearch");
  const statusFilter = document.getElementById("productsStatusFilter");

  function closeForm() {
    form.reset();
    document.getElementById("productId").value = "";
    document.getElementById("productGstRate").value = "18";
    document.getElementById("productActive").checked = true;
    document.getElementById("productFormTitle").textContent = "Add Product / Service";
    document.getElementById("saveProductBtn").textContent = "Save Product";
    formPanel.hidden = true;
  }

  function openForm(product = null) {
    form.reset();
    document.getElementById("productId").value = product?.id || "";
    document.getElementById("productName").value = product?.name || "";
    document.getElementById("productSku").value = product?.sku || "";
    document.getElementById("productCategory").value = product?.category || "";
    document.getElementById("productHsn").value = product?.hsn || "";
    document.getElementById("productUnit").value = product?.unit || "";
    document.getElementById("productRate").value = product ? Number(product.rate || 0) : "";
    document.getElementById("productGstRate").value = String(product?.gstRate ?? 18);
    document.getElementById("productActive").checked = product ? product.active !== false : true;
    document.getElementById("productDescription").value = product?.description || "";
    document.getElementById("productFormTitle").textContent = product ? "Edit Product / Service" : "Add Product / Service";
    document.getElementById("saveProductBtn").textContent = product ? "Update Product" : "Save Product";
    formPanel.hidden = false;
    formPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    document.getElementById("productName").focus();
  }

  function renderRows() {
    const term = searchInput.value.trim().toLocaleLowerCase();
    const selectedStatus = statusFilter.value;
    const filtered = AppState.products.filter(product => {
      const active = product.active !== false;
      const matchesStatus = selectedStatus === "All" ||
        (selectedStatus === "Active" && active) ||
        (selectedStatus === "Inactive" && !active);
      const searchable = [
        product.name, product.sku, product.category, product.hsn,
        product.description, product.unit
      ].join(" ").toLocaleLowerCase();
      return matchesStatus && searchable.includes(term);
    });

    document.getElementById("productsCount").textContent =
      `${filtered.length} of ${AppState.products.length} item${AppState.products.length === 1 ? "" : "s"}`;

    if (!filtered.length) {
      tableBody.innerHTML = "";
      document.getElementById("productsEmptyState").hidden = false;
      const hasCatalogue = AppState.products.length > 0;
      document.getElementById("productsEmptyTitle").textContent =
        hasCatalogue ? "No matching items found" : "Your catalogue is empty";
      document.getElementById("productsEmptyText").textContent =
        hasCatalogue ? "Try another search term or change the status filter." :
        "Add your first product or service to reuse it on invoices.";
      document.getElementById("emptyAddProductBtn").hidden = hasCatalogue;
      enhanceResponsiveTables(tableBody.closest("table") || document);
      return;
    }

    document.getElementById("productsEmptyState").hidden = true;
    tableBody.innerHTML = filtered.map(product => {
      const active = product.active !== false;
      return `<tr>
        <td>
          <div class="products-item-name">${escapeHTML(product.name)}</div>
          <small class="products-item-meta">${escapeHTML(product.category || product.unit || "—")}</small>
        </td>
        <td>${escapeHTML(product.sku || "—")}</td>
        <td>${escapeHTML(product.hsn || "—")}</td>
        <td class="products-rate">${CurrencyManager.format(product.rate)}</td>
        <td>${Number(product.gstRate) || 0}%</td>
        <td><span class="products-status ${active ? "is-active" : "is-inactive"}">${active ? "Active" : "Inactive"}</span></td>
        <td>
          <div class="products-row-actions">
            <button type="button" data-edit-product="${escapeHTML(product.id)}">Edit</button>
            <button type="button" data-toggle-product="${escapeHTML(product.id)}">${active ? "Deactivate" : "Activate"}</button>
            <button type="button" class="products-delete-button" data-delete-product="${escapeHTML(product.id)}">Delete</button>
          </div>
        </td>
      </tr>`;
    }).join("");
    enhanceResponsiveTables(tableBody.closest("table") || document);
  }

  document.getElementById("addProductBtn").addEventListener("click", () => openForm());
  document.getElementById("emptyAddProductBtn").addEventListener("click", () => openForm());
  document.getElementById("closeProductForm").addEventListener("click", closeForm);
  document.getElementById("cancelProductForm").addEventListener("click", closeForm);
  searchInput.addEventListener("input", renderRows);
  statusFilter.addEventListener("change", renderRows);

  form.addEventListener("submit", event => {
    event.preventDefault();
    const id = document.getElementById("productId").value;
    const name = document.getElementById("productName").value.trim();
    const sku = document.getElementById("productSku").value.trim();
    const rate = Number(document.getElementById("productRate").value);
    const gstRate = Number(document.getElementById("productGstRate").value);

    if (!name) return alert("Enter a product or service name.");
    if (!Number.isFinite(rate) || rate < 0) return alert("Enter a valid rate of zero or more.");
    if (rate > 999999999.99) return alert("Enter a rate of 999,999,999.99 or less.");
    if (![0, 5, 12, 18, 28].includes(gstRate)) return alert("Select a valid GST rate.");

    const duplicateSku = sku && AppState.products.some(product =>
      product.id !== id && String(product.sku || "").trim().toLowerCase() === sku.toLowerCase()
    );
    if (duplicateSku && !confirm("Another catalogue item uses this SKU / item code. Save it anyway?")) return;

    const existing = AppState.products.find(product => product.id === id);
    const product = {
      id: id || makeId(),
      name,
      sku,
      category: document.getElementById("productCategory").value.trim(),
      hsn: document.getElementById("productHsn").value.trim(),
      unit: document.getElementById("productUnit").value.trim(),
      rate: Math.round(rate * 100) / 100,
      gstRate,
      active: document.getElementById("productActive").checked,
      description: document.getElementById("productDescription").value.trim(),
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    if (existing) {
      AppState.products = AppState.products.map(item => item.id === id ? product : item);
    } else {
      AppState.products.unshift(product);
    }

    saveApplicationData();
    alert(existing ? "Product / service updated successfully." : "Product / service saved successfully.");
    renderProductsPage(container);
  });

  tableBody.addEventListener("click", event => {
    const editButton = event.target.closest("[data-edit-product]");
    const toggleButton = event.target.closest("[data-toggle-product]");
    const deleteButton = event.target.closest("[data-delete-product]");

    if (editButton) {
      const product = AppState.products.find(item => item.id === editButton.dataset.editProduct);
      if (product) openForm(product);
      return;
    }

    if (toggleButton) {
      const product = AppState.products.find(item => item.id === toggleButton.dataset.toggleProduct);
      if (!product) return;
      product.active = product.active === false;
      product.updatedAt = new Date().toISOString();
      saveApplicationData();
      renderProductsPage(container);
      return;
    }

    if (deleteButton) {
      const product = AppState.products.find(item => item.id === deleteButton.dataset.deleteProduct);
      if (!product) return;
      if (!confirm(`Delete "${product.name}" from your catalogue? Previously saved invoices will not be changed.`)) return;
      AppState.products = AppState.products.filter(item => item.id !== product.id);
      saveApplicationData();
      renderProductsPage(container);
    }
  });

  renderRows();
  addTableScrollHints(container);
}

/* GST INVOICE CREATION */

const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland",
  "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal", "Delhi", "Jammu and Kashmir",
  "Ladakh", "Puducherry", "Chandigarh", "Andaman and Nicobar Islands",
  "Dadra and Nagar Haveli and Daman and Diu", "Lakshadweep"
];

function nextInvoiceNumber() {
  const year = new Date().getFullYear();
  const prefix = `OIS-${year}-`;
  const usedNumbers = new Set(
    AppState.invoices
      .map(invoice => String(invoice.number || "").trim().toLowerCase())
      .filter(Boolean)
  );

  let highestSequence = 0;
  const pattern = new RegExp(`^OIS-${year}-(\\d+)$`, "i");

  AppState.invoices.forEach(invoice => {
    const match = String(invoice.number || "").trim().match(pattern);
    if (match) highestSequence = Math.max(highestSequence, Number(match[1]) || 0);
  });

  let sequence = highestSequence + 1;
  let candidate = `${prefix}${String(sequence).padStart(4, "0")}`;

  // Also guard against duplicates if older records contain unusual numbering.
  while (usedNumbers.has(candidate.toLowerCase())) {
    sequence += 1;
    candidate = `${prefix}${String(sequence).padStart(4, "0")}`;
  }

  return candidate;
}

function renderInvoiceForm(container) {
  const today = todayISO();
  const states = INDIAN_STATES.map(state => `<option value="${escapeHTML(state)}">${escapeHTML(state)}</option>`).join("");
  const editingInvoice = AppState.editingInvoiceId
    ? AppState.invoices.find(item => item.id === AppState.editingInvoiceId)
    : null;
  const customers = customerSelectOptions(editingInvoice?.customerId || "", editingInvoice?.customerName || "");

  const keepExistingGst = Boolean(editingInvoice && documentHasGst(editingInvoice));
  const collectGst = gstCollectionEnabled() || keepExistingGst;
  const gstNotice = !gstCollectionEnabled()
    ? `<div class="tax-inline-warning" role="status">${keepExistingGst ? "This saved invoice already includes GST, so editing keeps the tax amounts already recorded. New invoices will not add GST while the business is unregistered or on the composition scheme." : "This business is marked unregistered or on the composition scheme, so new invoices do not add GST."}</div>`
    : "";

  container.innerHTML = `
    <div class="section-heading"><h2>${AppState.editingInvoiceId ? "Edit GST Invoice" : "Create GST Invoice"}</h2><p>Enter invoice details and items. GST is calculated from the selected states.</p></div>
    ${gstNotice}
    <form id="invoiceForm">
      <div class="invoice-form-grid">
        <div><label for="invoiceNumber">Invoice Number</label><input id="invoiceNumber" value="${escapeHTML(nextInvoiceNumber())}" required></div>
        <div><label for="invoiceDate">Invoice Date</label><input id="invoiceDate" type="date" value="${today}" required></div>
        <div><label for="invoiceDueDate">Due Date</label><input id="invoiceDueDate" type="date"></div>
        <div><label for="invoiceCustomer">Customer *</label><select id="invoiceCustomer" required><option value="">Select customer</option>${customers}</select></div>
        <div><label for="sellerState">Your Business State *</label><select id="sellerState" required><option value="">Select state</option>${states}</select></div>
        <div><label for="buyerState">Customer State *</label><select id="buyerState" required><option value="">Select state</option>${states}</select></div>
      </div>
      <div class="content-section">
        <h3>Items / Services</h3>
        <div class="table-container"><table>
          <thead><tr><th>Description</th><th>HSN/SAC</th><th>Qty</th><th>Rate (₹)</th><th>GST %</th><th>Taxable Value</th><th></th></tr></thead>
          <tbody id="invoiceItemsBody"></tbody>
        </table></div>
        <button type="button" id="addInvoiceItemBtn">+ Add Item</button>
      </div>
      <div class="invoice-totals" id="invoiceTotals" aria-live="polite"></div>
      <div class="content-section"><label for="invoiceNotes">Notes</label><textarea id="invoiceNotes" rows="3" maxlength="2000" placeholder="Payment terms or additional notes"></textarea></div>
      <div class="invoice-actions"><button type="submit" class="primary-button">${AppState.editingInvoiceId ? "Update Invoice" : "Save Invoice"}</button><button type="button" id="cancelInvoiceBtn">Cancel</button></div>
    </form>`;

  addInvoiceItemRow();
  document.getElementById("addInvoiceItemBtn").addEventListener("click", addInvoiceItemRow);
  document.getElementById("invoiceItemsBody").addEventListener("input", event => {
    if (event.target.matches(".item-description, .item-hsn, .item-rate, .item-gst")) {
      event.target.closest("tr").dataset.productId = "";
    }
    updateInvoiceTotals();
  });
  document.getElementById("invoiceItemsBody").addEventListener("change", event => {
    if (event.target.matches(".item-product-select")) {
      const row = event.target.closest("tr");
      const product = AppState.products.find(item => item.id === event.target.value && item.active !== false);
      row.dataset.productId = product ? product.id : "";
      if (product) {
        row.querySelector(".item-description").value = product.name;
        row.querySelector(".item-hsn").value = product.hsn || "";
        row.querySelector(".item-rate").value = Number(product.rate || 0).toFixed(2);
        if (!row.querySelector(".item-gst").disabled) {
          row.querySelector(".item-gst").value = String(product.gstRate ?? 18);
        }
      }
      updateInvoiceTotals();
    } else {
      updateInvoiceTotals();
    }
  });
  document.getElementById("invoiceItemsBody").addEventListener("click", event => {
    const remove = event.target.closest("[data-remove-item]");
    if (remove) {
      remove.closest("tr").remove();
      if (!document.querySelector("#invoiceItemsBody tr")) addInvoiceItemRow();
      updateInvoiceTotals();
    }
  });
  if (AppState.business.state) document.getElementById("sellerState").value = AppState.business.state;
  document.getElementById("sellerState").addEventListener("change", updateInvoiceTotals);
  document.getElementById("buyerState").addEventListener("change", updateInvoiceTotals);
  document.getElementById("invoiceForm").addEventListener("submit", saveInvoiceFromForm);
  document.getElementById("cancelInvoiceBtn").addEventListener("click", () => {
    AppState.editingInvoiceId = null;
    showPage("Invoices");
  });

  if (AppState.editingInvoiceId) {
    const existing = AppState.invoices.find(item => item.id === AppState.editingInvoiceId);
    if (existing) {
      document.getElementById("invoiceNumber").value = existing.number || "";
      document.getElementById("invoiceDate").value = existing.date || today;
      document.getElementById("invoiceDueDate").value = existing.dueDate || "";
      document.getElementById("invoiceCustomer").value = existing.customerId || "";
      document.getElementById("sellerState").value = existing.sellerState || AppState.business.state || "";
      document.getElementById("buyerState").value = existing.buyerState || "";
      document.getElementById("invoiceNotes").value = existing.notes || "";
      const body = document.getElementById("invoiceItemsBody");
      body.innerHTML = "";
      (existing.lines || []).forEach(line => {
        addInvoiceItemRow();
        const row = body.lastElementChild;
        row.dataset.productId = line.productId || "";
        row.querySelector(".item-description").value = line.description || "";
        row.querySelector(".item-hsn").value = line.hsn || "";
        row.querySelector(".item-quantity").value = Number(line.quantity ?? 1);
        row.querySelector(".item-rate").value = roundMoney(line.rate ?? 0).toFixed(2);
        row.querySelector(".item-gst").value = String(line.gstRate ?? 18);
        row.querySelector(".item-gst").disabled = !(gstCollectionEnabled() || documentHasGst(existing));
        if (row.querySelector(".item-product-select")) {
          row.querySelector(".item-product-select").value = line.productId || "";
        }
      });
      if (!existing.lines || !existing.lines.length) addInvoiceItemRow();
    }
  }
  updateInvoiceTotals();
}

function addInvoiceItemRow() {
  const tbody = document.getElementById("invoiceItemsBody");
  if (!tbody) return;
  const row = document.createElement("tr");
  const selectableProducts = AppState.products
    .filter(product => product.active !== false)
    .map(product => `<option value="${escapeHTML(product.id)}">${escapeHTML(product.name)}${product.sku ? " · " + escapeHTML(product.sku) : ""}</option>`)
    .join("");
  row.innerHTML = `
    <td>
      <select class="item-product-select" aria-label="Choose saved product or service">
        <option value="">Saved item (optional)</option>
        ${selectableProducts}
      </select>
      <input type="text" class="item-description" placeholder="Item / service" required>
    </td>
    <td><input type="text" class="item-hsn" placeholder="HSN/SAC" maxlength="20"></td>
    <td><input type="number" class="item-quantity" min="0.01" step="0.01" value="1" required></td>
    <td><input type="number" class="item-rate" min="0" step="0.01" value="0" required></td>
    <td><select class="item-gst"><option value="0">0%</option><option value="5">5%</option><option value="12">12%</option><option value="18" selected>18%</option><option value="28">28%</option></select></td>
    <td class="item-taxable">₹0.00</td>
    <td><button type="button" data-remove-item aria-label="Remove item">Remove</button></td>`;
  const editingInvoice = AppState.editingInvoiceId
    ? AppState.invoices.find(item => item.id === AppState.editingInvoiceId)
    : null;
  const collectGst = gstCollectionEnabled() || documentHasGst(editingInvoice);
  row.querySelector(".item-gst").value = collectGst ? String(AppState.taxSettings?.defaultGstRate ?? 18) : "0";
  row.querySelector(".item-gst").disabled = !collectGst;
  tbody.appendChild(row);
  enhanceResponsiveTables(tbody.closest("table") || document);
  updateInvoiceTotals();
}

function getInvoiceLines() {
  return Array.from(document.querySelectorAll("#invoiceItemsBody tr")).map(row => normalizeLineAmounts({
    description: row.querySelector(".item-description").value.trim(),
    hsn: row.querySelector(".item-hsn").value.trim(),
    productId: row.dataset.productId || "",
    quantity: row.querySelector(".item-quantity").value,
    rate: row.querySelector(".item-rate").value,
    gstRate: (() => {
      const editingInvoice = AppState.editingInvoiceId
        ? AppState.invoices.find(item => item.id === AppState.editingInvoiceId)
        : null;
      if (!gstCollectionEnabled() && !documentHasGst(editingInvoice)) return 0;
      return row.querySelector(".item-gst").value;
    })()
  }));
}

function calculateInvoiceTotals(lines, sellerState, buyerState) {
  const normalized = (lines || []).map(normalizeLineAmounts);
  const taxable = roundMoney(normalized.reduce((sum, line) => sum + line.taxable, 0));
  const tax = roundMoney(normalized.reduce((sum, line) => sum + line.tax, 0));
  const gstTypeKnown = Boolean(sellerState && buyerState);
  const intraState = Boolean(gstTypeKnown && sellerState === buyerState);
  const cgst = intraState ? roundMoney(tax / 2) : 0;
  const sgst = intraState ? roundMoney(tax - cgst) : 0;
  return {
    taxable, tax,
    cgst,
    sgst,
    igst: gstTypeKnown && !intraState ? tax : 0,
    total: roundMoney(taxable + tax),
    intraState,
    gstTypeKnown
  };
}

function updateInvoiceTotals() {
  const lines = getInvoiceLines();
  const seller = document.getElementById("sellerState")?.value || "";
  const buyer = document.getElementById("buyerState")?.value || "";
  const totals = calculateInvoiceTotals(lines, seller, buyer);

  document.querySelectorAll("#invoiceItemsBody tr").forEach((row, index) => {
    const cell = row.querySelector(".item-taxable");
    if (cell) cell.textContent = CurrencyManager.format(lines[index]?.taxable || 0);
  });

  const box = document.getElementById("invoiceTotals");
  if (!box) return;
  const taxRows = !totals.gstTypeKnown
    ? `<div><span>GST</span><strong>${CurrencyManager.format(totals.tax)}</strong></div>`
    : totals.intraState
      ? `<div><span>CGST</span><strong>${CurrencyManager.format(totals.cgst)}</strong></div><div><span>SGST</span><strong>${CurrencyManager.format(totals.sgst)}</strong></div>`
      : `<div><span>IGST</span><strong>${CurrencyManager.format(totals.igst)}</strong></div>`;
  box.innerHTML = `
    <div><span>Taxable Amount</span><strong>${CurrencyManager.format(totals.taxable)}</strong></div>
    ${taxRows}
    <div class="invoice-grand-total"><span>Grand Total</span><strong>${CurrencyManager.format(totals.total)}</strong></div>
    <small>${seller && buyer ? (totals.intraState ? "Intra-state: CGST + SGST" : "Inter-state: IGST") : "Select both states to determine the GST type."}</small>`;
}

function saveInvoiceFromForm(event) {
  event.preventDefault();
  if (!AppState.customers.length && !AppState.editingInvoiceId) {
    alert("Please add a customer before creating an invoice.");
    showPage("Customers");
    openCustomerForm();
    return;
  }

  const customerId = document.getElementById("invoiceCustomer").value;
  const existingForCustomer = AppState.editingInvoiceId
    ? AppState.invoices.find(item => item.id === AppState.editingInvoiceId)
    : null;
  const customer = AppState.customers.find(item => item.id === customerId) || (
    existingForCustomer && existingForCustomer.customerId === customerId
      ? {
          id: existingForCustomer.customerId,
          name: existingForCustomer.customerName,
          taxId: existingForCustomer.customerGSTIN || "",
          address: existingForCustomer.customerAddress || ""
        }
      : null
  );
  const sellerState = document.getElementById("sellerState").value;
  const buyerState = document.getElementById("buyerState").value;
  const lines = getInvoiceLines();

  if (!customer) return alert("Please select a customer.");
  if (!sellerState || !buyerState) return alert("Please select both business and customer states.");
  const invoiceDate = document.getElementById("invoiceDate").value;
  const dueDate = document.getElementById("invoiceDueDate").value;
  if (dueDate && invoiceDate && dueDate < invoiceDate) {
    return alert("The due date cannot be earlier than the invoice date.");
  }
  const sellerGstinWarning = gstinStateMismatch(AppState.business?.gstin, sellerState);
  const buyerGstinWarning = gstinStateMismatch(customer.taxId, buyerState);
  if (sellerGstinWarning || buyerGstinWarning) {
    const proceed = confirm(`${[sellerGstinWarning, buyerGstinWarning].filter(Boolean).join("\n")}\n\nSave this invoice anyway?`);
    if (!proceed) return;
  }
  if (!lines.length || lines.some(line => !line.description || line.quantity <= 0)) {
    return alert("Enter a description and valid quantity for every item.");
  }
  if (lines.some(line => line.rate > 999999999.99 || line.quantity > 999999999.99)) {
    return alert("Enter a quantity and rate of 999,999,999.99 or less.");
  }
  if (AppState.taxSettings?.requireHsn && lines.some(line => !line.hsn)) {
    return alert("HSN/SAC is required by your Tax Settings. Enter it for every invoice item.");
  }

  const totals = calculateInvoiceTotals(lines, sellerState, buyerState);
  const editingId = AppState.editingInvoiceId;
  const existingInvoice = editingId
    ? AppState.invoices.find(item => item.id === editingId)
    : null;
  if (existingInvoice && roundMoney(existingInvoice.paid) - totals.total > 0.001) {
    return alert(`This invoice already has payments of ${CurrencyManager.format(existingInvoice.paid)}, which is more than the new total of ${CurrencyManager.format(totals.total)}. Keep the total at least as high as the amount already received.`);
  }

  const invoice = {
    ...(existingInvoice || {}),
    id: existingInvoice ? existingInvoice.id : makeId(),
    number: document.getElementById("invoiceNumber").value.trim(),
    date: document.getElementById("invoiceDate").value,
    dueDate: document.getElementById("invoiceDueDate").value,
    customerId,
    customerName: customer.name,
    customerGSTIN: customer.taxId || "",
    customerAddress: customer.address || "",
    sellerBusiness: existingInvoice?.sellerBusiness || { ...AppState.business },
    sellerState, buyerState, lines,
    taxable: totals.taxable, tax: totals.tax, cgst: totals.cgst, sgst: totals.sgst, igst: totals.igst,
    total: totals.total, intraState: totals.intraState,
    paid: roundMoney(existingInvoice?.paid || 0),
    notes: document.getElementById("invoiceNotes").value.trim(),
    createdAt: existingInvoice?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  if (!invoice.number) return alert("Please enter an invoice number.");
  if (AppState.invoices.some(item =>
    item.id !== editingId &&
    String(item.number || "").toLowerCase() === invoice.number.toLowerCase()
  )) {
    return alert("That invoice number already exists. Choose a different number.");
  }

  if (existingInvoice) {
    const index = AppState.invoices.findIndex(item => item.id === editingId);
    AppState.invoices[index] = invoice;
  } else {
    AppState.invoices.unshift(invoice);
  }

  AppState.editingInvoiceId = null;
  saveApplicationData();
  updateDashboard();
  alert(existingInvoice ? "Invoice updated successfully." : "Invoice saved successfully.");
  showPage("Invoices");
}

function renderInvoicesPage(container) {
  
container.innerHTML = `
    <div class="section-heading section-heading-row">
        <div>
            <h2>Invoices</h2>
            <p>View and manage your saved invoices.</p>
        </div>
        <button type="button" class="primary-button" id="newInvoiceFromList">+ Create Invoice</button>
    </div>

    <div class="invoice-toolbar">
        <input
            type="search"
            id="invoiceSearch"
            placeholder="Invoice number or customer"
            aria-label="Search invoices"
        >
        <select id="invoiceStatusFilter" aria-label="Filter invoices by payment status">
            <option value="All">All Statuses</option>
            <option value="Paid">Paid</option>
            <option value="Unpaid">Unpaid</option>
            <option value="Partially Paid">Partially Paid</option>
        </select>
    </div>

    <div class="table-container">
        <table>
            <thead>
                <tr>
                    <th>Invoice Number</th>
                    <th>Customer</th>
                    <th>Date</th>
                    <th>Amount</th>
                    <th>Payment</th>
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody id="invoiceListBody"></tbody>
        </table>
    </div>`;


  document.getElementById("newInvoiceFromList").addEventListener("click", () => startNewInvoice());
  const tbody = document.getElementById("invoiceListBody");

 
const renderInvoiceRows = () => {
    const searchTerm = document.getElementById("invoiceSearch").value.trim().toLowerCase();
    const selectedStatus = document.getElementById("invoiceStatusFilter").value;

    const filteredInvoices = AppState.invoices.filter(invoice => {
        const status = invoicePaymentStatus(invoice);

        const matchesSearch =
            String(invoice.number || "").toLowerCase().includes(searchTerm) ||
            String(invoice.customerName || "").toLowerCase().includes(searchTerm);

        const matchesStatus = selectedStatus === "All" || status === selectedStatus;

        return matchesSearch && matchesStatus;
    });

    if (!AppState.invoices.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No invoices yet. Create your first invoice.</td></tr>';
    } else if (!filteredInvoices.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No matching invoices found.</td></tr>';
    } else {
        tbody.innerHTML = filteredInvoices.map(invoice => {
            const status = invoicePaymentStatus(invoice);

            return `<tr>
                <td>${escapeHTML(invoice.number)}</td>
                <td>${escapeHTML(invoice.customerName)}</td>
                <td>${escapeHTML(invoice.date)}</td>
                <td>${CurrencyManager.format(getDocumentMoney(invoice).total)}</td>
                <td><span class="invoice-status-badge ${status === "Paid" ? "status-paid" : status === "Partially Paid" ? "status-partial" : "status-unpaid"}">${status}</span></td>
                <td class="invoice-actions">
  <button type="button" data-view-invoice="${escapeHTML(invoice.id)}">View / Print</button>
  <button type="button" data-edit-invoice="${escapeHTML(invoice.id)}">Edit</button>
  <button type="button" data-delete-invoice="${escapeHTML(invoice.id)}">Delete</button>
</td>
            </tr>`;
        }).join("");
    }
    enhanceResponsiveTables(tbody.closest("table") || document);
};

document.getElementById("invoiceSearch").addEventListener("input", renderInvoiceRows);
document.getElementById("invoiceStatusFilter").addEventListener("change", renderInvoiceRows);

renderInvoiceRows();


  tbody.addEventListener("click", event => {
    const viewButton = event.target.closest("[data-view-invoice]");
    if (viewButton) {
      printInvoice(viewButton.dataset.viewInvoice);
      return;
    }

    const editButton = event.target.closest("[data-edit-invoice]");
    if (editButton) {
      const invoice = AppState.invoices.find(item => item.id === editButton.dataset.editInvoice);
      if (!invoice) return alert("This invoice could not be found.");
      AppState.editingInvoiceId = invoice.id;
      showPage("Create Invoice");
      return;
    }

    const deleteButton = event.target.closest("[data-delete-invoice]");
    if (deleteButton) {
      const invoice = AppState.invoices.find(item => item.id === deleteButton.dataset.deleteInvoice);
      if (!invoice) return alert("This invoice could not be found.");

      const paymentNote = roundMoney(invoice.paid) > 0
        ? " This invoice has recorded payments, and those payment records will also be removed."
        : "";
      const confirmed = window.confirm(
        `Delete invoice ${invoice.number || ""}? This action cannot be undone.${paymentNote}`
      );
      if (!confirmed) return;

      AppState.invoices = AppState.invoices.filter(item => item.id !== invoice.id);
      saveApplicationData();
      updateDashboard();
      renderInvoicesPage(container);
    }
  });
  addTableScrollHints(container);
}


/* QUOTATION MANAGEMENT */

function nextQuotationNumber() {
  const year = new Date().getFullYear();
  const highest = AppState.quotations.reduce((max, quote) => {
    const match = String(quote.number || "").match(new RegExp(`^OIS-Q-${year}-(\\d+)$`));
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `OIS-Q-${year}-${String(highest + 1).padStart(4, "0")}`;
}

function quotationStatus(quote) {
  if (quote.status === "Accepted" || quote.status === "Rejected") return quote.status;
  if (quote.validUntil && quote.validUntil < todayISO()) return "Expired";
  return quote.status || "Draft";
}

function renderQuotationsPage(container) {
  const today = todayISO();
  const statusCounts = { Draft: 0, Sent: 0, Accepted: 0, Rejected: 0, Expired: 0 };
  AppState.quotations.forEach(quote => {
    const status = quotationStatus(quote);
    statusCounts[status] = (statusCounts[status] || 0) + 1;
  });
  const totalValue = AppState.quotations.reduce((sum, quote) => sum + getDocumentMoney(quote).total, 0);
  const acceptedValue = AppState.quotations
    .filter(quote => quotationStatus(quote) === "Accepted")
    .reduce((sum, quote) => sum + getDocumentMoney(quote).total, 0);
  const customerOptions = customerSelectOptions();
  const stateOptions = INDIAN_STATES.map(state => `<option value="${escapeHTML(state)}">${escapeHTML(state)}</option>`).join("");

  container.innerHTML = `
    <div class="section-heading quotation-heading">
      <div><h2>Quotations</h2><p>Create professional estimates, share them with customers and convert accepted quotations into invoices.</p></div>
      <button type="button" class="primary-button" id="newQuotationBtn">+ Create Quotation</button>
    </div>
    <div class="quotation-summary-grid">
      <article class="quotation-summary-card"><span>Total Quotations</span><strong>${AppState.quotations.length}</strong><small>All quotations saved</small></article>
      <article class="quotation-summary-card"><span>Draft</span><strong>${statusCounts.Draft}</strong><small>Not yet shared</small></article>
      <article class="quotation-summary-card"><span>Sent</span><strong>${statusCounts.Sent}</strong><small>Awaiting customer response</small></article>
      <article class="quotation-summary-card"><span>Accepted</span><strong>${statusCounts.Accepted}</strong><small>${moneyMarkup(acceptedValue)} accepted value</small></article>
      <article class="quotation-summary-card"><span>Rejected / Expired</span><strong>${statusCounts.Rejected + statusCounts.Expired}</strong><small>${statusCounts.Rejected} rejected · ${statusCounts.Expired} expired</small></article>
      <article class="quotation-summary-card quotation-summary-value"><span>Total Quotation Value</span><strong>${moneyMarkup(totalValue)}</strong><small>Combined value of all quotations</small></article>
    </div>

    <section class="quotation-panel" id="quotationFormPanel" hidden>
      <div class="quotation-panel-heading"><div><h3 id="quotationFormTitle">Create New Quotation</h3><p>Enter the customer, validity period and items for this estimate.</p></div><button type="button" class="quotation-close-button" id="closeQuotationForm" aria-label="Close quotation form">×</button></div>
      <div id="quotationLockNotice" class="tax-inline-warning" hidden></div>
      <form id="quotationForm">
        <input type="hidden" id="quotationId">
        <div class="quotation-form-grid">
          <label>Quotation Number *<input id="quotationNumber" maxlength="50" required></label>
          <label>Quotation Date *<input id="quotationDate" type="date" value="${today}" required></label>
          <label>Valid Until<input id="quotationValidUntil" type="date" min="${today}"></label>
          <label>Customer *<select id="quotationCustomer" required><option value="">Select customer</option>${customerOptions}</select></label>
          <label>Your Business State *<select id="quotationSellerState" required><option value="">Select state</option>${stateOptions}</select></label>
          <label>Customer State *<select id="quotationBuyerState" required><option value="">Select state</option>${stateOptions}</select></label>
          <label>Quotation Status<select id="quotationStatus"><option>Draft</option><option>Sent</option><option>Accepted</option><option>Rejected</option></select></label>
        </div>
        <div class="quotation-items-section">
          <div class="quotation-subheading"><h4>Items / Services</h4><button type="button" class="primary-button quotation-add-item-button" id="addQuotationItemBtn">+ Add Item</button></div>
          <div class="table-container"><table class="quotation-items-table"><thead><tr><th>Description</th><th>HSN/SAC</th><th>Qty</th><th>Rate (₹)</th><th>GST %</th><th>Taxable</th><th></th></tr></thead><tbody id="quotationItemsBody"></tbody></table></div>
        </div>
        <div class="quotation-summary-layout"><div class="quotation-summary-help"><strong>Quotation estimate</strong><p>Taxes are calculated using the selected business and customer states. The final invoice can be reviewed before issue.</p></div><div class="quotation-total-box" id="quotationTotals" aria-live="polite"></div></div>
        <label class="quotation-notes-label">Terms, scope or additional notes<textarea id="quotationNotes" rows="3" maxlength="2000" placeholder="Describe the scope, delivery terms, exclusions or payment conditions..."></textarea></label>
        <div class="quotation-form-actions"><button type="submit" class="primary-button" id="saveQuotationBtn">Save Quotation</button><button type="button" class="secondary-button" id="cancelQuotationBtn">Cancel</button></div>
      </form>
    </section>

    <section class="quotation-panel">
      <div class="quotation-panel-heading"><div><h3>Quotation Register</h3><p>Search, review, update and convert accepted quotations.</p></div><span class="quotation-count" id="quotationRecordCount">${AppState.quotations.length} record(s)</span></div>
      <div class="quotation-toolbar"><input type="search" id="quotationSearch" placeholder="Quotation or customer" aria-label="Search quotations"><select id="quotationFilter" aria-label="Filter quotations"><option value="All">All statuses</option><option>Draft</option><option>Sent</option><option>Accepted</option><option>Rejected</option><option>Expired</option></select></div>
      <div class="table-container"><table class="quotations-table"><thead><tr><th>Quotation No.</th><th>Customer</th><th>Date</th><th>Valid Until</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead><tbody id="quotationsTableBody"></tbody></table></div>
      <p class="quotation-footnote">Quotations are saved locally in this browser. Converting an accepted quotation creates a separate invoice; the original quotation remains saved.</p>
    </section>`;

  const form = document.getElementById("quotationForm");
  const panel = document.getElementById("quotationFormPanel");
  const itemsBody = document.getElementById("quotationItemsBody");

  function addRow(line = {}) {
    const row = document.createElement("tr");
    row.innerHTML = `<td><input class="quote-line-description" type="text" maxlength="160" placeholder="Item / service" required value="${escapeHTML(line.description || "")}"></td><td><input class="quote-line-hsn" type="text" maxlength="20" placeholder="HSN/SAC" value="${escapeHTML(line.hsn || "")}"></td><td><input class="quote-line-quantity" type="number" min="0.01" step="0.01" value="${Number(line.quantity ?? 1)}" required></td><td><input class="quote-line-rate" type="number" min="0" step="0.01" value="${Number(line.rate ?? 0)}" required></td><td><select class="quote-line-gst"><option value="0">0%</option><option value="5">5%</option><option value="12">12%</option><option value="18">18%</option><option value="28">28%</option></select></td><td class="quote-line-taxable">${CurrencyManager.format(0)}</td><td><button type="button" class="quote-remove-item" aria-label="Remove item" title="Remove item">Remove</button></td>`;
    const editingQuote = AppState.editingQuotationId
      ? AppState.quotations.find(item => item.id === AppState.editingQuotationId)
      : null;
    const collectGst = gstCollectionEnabled() || documentHasGst(editingQuote);
    row.querySelector(".quote-line-gst").value = collectGst
      ? String(line.gstRate ?? AppState.taxSettings?.defaultGstRate ?? 18)
      : "0";
    row.querySelector(".quote-line-gst").disabled = !collectGst;
    itemsBody.appendChild(row);
    enhanceResponsiveTables(itemsBody.closest("table") || document);
    updateTotals();
  }

  function getLines() {
    return Array.from(itemsBody.querySelectorAll("tr")).map(row => {
      return normalizeLineAmounts({
        description: row.querySelector(".quote-line-description").value.trim(),
        hsn: row.querySelector(".quote-line-hsn").value.trim(),
        quantity: row.querySelector(".quote-line-quantity").value,
        rate: row.querySelector(".quote-line-rate").value,
        gstRate: (() => {
          const editingQuote = AppState.editingQuotationId
            ? AppState.quotations.find(item => item.id === AppState.editingQuotationId)
            : null;
          if (!gstCollectionEnabled() && !documentHasGst(editingQuote)) return 0;
          return row.querySelector(".quote-line-gst").value;
        })()
      });
    });
  }

  function updateTotals() {
    const lines = getLines();
    const seller = document.getElementById("quotationSellerState").value;
    const buyer = document.getElementById("quotationBuyerState").value;
    const totals = calculateInvoiceTotals(lines, seller, buyer);
    itemsBody.querySelectorAll("tr").forEach((row, index) => {
      row.querySelector(".quote-line-taxable").textContent = CurrencyManager.format(lines[index]?.taxable || 0);
    });
    const taxMarkup = !totals.gstTypeKnown
      ? `<div><span>GST</span><strong>${CurrencyManager.format(totals.tax)}</strong></div>`
      : totals.intraState
        ? `<div><span>CGST</span><strong>${CurrencyManager.format(totals.cgst)}</strong></div><div><span>SGST</span><strong>${CurrencyManager.format(totals.sgst)}</strong></div>`
        : `<div><span>IGST</span><strong>${CurrencyManager.format(totals.igst)}</strong></div>`;
    document.getElementById("quotationTotals").innerHTML = `<div><span>Taxable Amount</span><strong>${CurrencyManager.format(totals.taxable)}</strong></div>${taxMarkup}<div class="quotation-grand-total"><span>Estimated Total</span><strong>${CurrencyManager.format(totals.total)}</strong></div><small>${seller && buyer ? (totals.intraState ? "Intra-state estimate: CGST + SGST" : "Inter-state estimate: IGST") : "Select both states to determine the GST breakdown."}</small>`;
  }

  function resetForm() {
    form.hidden = false;
    form.reset();
    document.getElementById("quotationId").value = "";
    document.getElementById("quotationNumber").value = nextQuotationNumber();
    document.getElementById("quotationDate").value = today;
    document.getElementById("quotationValidUntil").min = today;
    document.getElementById("quotationStatus").value = "Draft";
    if (AppState.business.state) document.getElementById("quotationSellerState").value = AppState.business.state;
    itemsBody.innerHTML = "";
    addRow();
    AppState.editingQuotationId = null;
    document.getElementById("quotationFormTitle").textContent = "Create New Quotation";
    document.getElementById("saveQuotationBtn").textContent = "Save Quotation";
  }

  function openForm(quote = null) {
    resetForm();
    const lockNotice = document.getElementById("quotationLockNotice");
    if (lockNotice) {
      lockNotice.hidden = true;
      lockNotice.innerHTML = "";
    }
    if (!gstCollectionEnabled() && lockNotice && !(quote && documentHasGst(quote))) {
      lockNotice.hidden = false;
      lockNotice.textContent = quote && documentHasGst(quote)
        ? ""
        : "This business is marked unregistered or on the composition scheme, so new quotations do not add GST.";
    } else if (quote && !gstCollectionEnabled() && documentHasGst(quote) && lockNotice) {
      lockNotice.hidden = false;
      lockNotice.textContent = "This saved quotation already includes GST, so editing keeps the tax amounts already recorded. New quotations will not add GST while the business is unregistered or on the composition scheme.";
    }
    if (quote) {
      const convertedInvoice = convertedInvoiceForQuote(quote);
      if (convertedInvoice) {
        panel.hidden = false;
        if (lockNotice) {
          lockNotice.hidden = false;
          lockNotice.innerHTML = `This quotation was converted to invoice ${escapeHTML(convertedInvoice.number)}. It can no longer be edited, so it stays the same as that invoice. <button type="button" class="text-button" id="openConvertedInvoiceBtn">Open invoice</button>`;
          document.getElementById("openConvertedInvoiceBtn")?.addEventListener("click", () => {
            AppState.editingInvoiceId = convertedInvoice.id;
            showPage("Create Invoice");
          });
        }
        form.hidden = true;
        panel.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      form.hidden = false;
      AppState.editingQuotationId = quote.id;
      document.getElementById("quotationId").value = quote.id;
      document.getElementById("quotationNumber").value = quote.number || "";
      document.getElementById("quotationDate").value = quote.date || today;
      document.getElementById("quotationValidUntil").min = quote.date || "";
      document.getElementById("quotationValidUntil").value = quote.validUntil || "";
      document.getElementById("quotationCustomer").innerHTML = `<option value="">Select customer</option>${customerSelectOptions(quote.customerId || "", quote.customerName || "")}`;
      document.getElementById("quotationCustomer").value = quote.customerId || "";
      document.getElementById("quotationSellerState").value = quote.sellerState || "";
      document.getElementById("quotationBuyerState").value = quote.buyerState || "";
      document.getElementById("quotationStatus").value = ["Draft", "Sent", "Accepted", "Rejected"].includes(quote.status) ? quote.status : "Draft";
      document.getElementById("quotationNotes").value = quote.notes || "";
      itemsBody.innerHTML = "";
      (quote.lines || []).forEach(addRow);
      if (!quote.lines?.length) addRow();
      document.getElementById("quotationFormTitle").textContent = "Edit Quotation";
      document.getElementById("saveQuotationBtn").textContent = "Update Quotation";
    }
    panel.hidden = false;
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
    updateTotals();
  }

  function closeForm() {
    panel.hidden = true;
    form.reset();
    itemsBody.innerHTML = "";
    AppState.editingQuotationId = null;
  }

  function renderRows() {
    const term = document.getElementById("quotationSearch").value.trim().toLowerCase();
    const filter = document.getElementById("quotationFilter").value;
    const rows = AppState.quotations.filter(quote => {
      const status = quotationStatus(quote);
      const matches = `${quote.number || ""} ${quote.customerName || ""}`.toLowerCase().includes(term);
      return matches && (filter === "All" || filter === status);
    });
    document.getElementById("quotationRecordCount").textContent = `${rows.length} of ${AppState.quotations.length} record(s)`;
    const tbody = document.getElementById("quotationsTableBody");
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-state">${AppState.quotations.length ? "No matching quotations." : "No quotations yet. Create your first quotation."}</td></tr>`;
      enhanceResponsiveTables(tbody.closest("table") || document);
      return;
    }
    tbody.innerHTML = rows.map(quote => {
      const status = quotationStatus(quote);
      const converted = AppState.invoices.some(invoice => invoice.sourceQuotationId === quote.id);
      const canConvert = status === "Accepted";
      return `<tr><td><strong>${escapeHTML(quote.number)}</strong></td><td>${escapeHTML(quote.customerName || "—")}</td><td>${escapeHTML(quote.date || "—")}</td><td>${escapeHTML(quote.validUntil || "—")}</td><td><strong>${CurrencyManager.format(getDocumentMoney(quote).total)}</strong></td><td><span class="quotation-status quotation-status-${status.toLowerCase().replace(/\s+/g, "-")}">${status}</span></td><td class="quotation-actions"><button type="button" data-quote-action="print" data-id="${escapeHTML(quote.id)}">Print</button><button type="button" data-quote-action="edit" data-id="${escapeHTML(quote.id)}">Edit</button><button type="button" data-quote-action="convert" data-id="${escapeHTML(quote.id)}" ${converted || !canConvert ? "disabled" : ""} title="${converted ? "Already converted" : canConvert ? "Convert to invoice" : "Mark this quotation as Accepted before converting"}">${converted ? "Invoiced" : "Convert"}</button><button type="button" data-quote-action="delete" data-id="${escapeHTML(quote.id)}">Delete</button></td></tr>`;
    }).join("");
    enhanceResponsiveTables(tbody.closest("table") || document);
  }

  document.getElementById("newQuotationBtn").addEventListener("click", () => {
    if (!AppState.customers.length) {
      alert("Please add a customer before creating a quotation.");
      showPage("Customers");
      openCustomerForm();
      return;
    }
    openForm();
  });
  document.getElementById("closeQuotationForm").addEventListener("click", closeForm);
  document.getElementById("cancelQuotationBtn").addEventListener("click", closeForm);
  document.getElementById("addQuotationItemBtn").addEventListener("click", () => addRow());
  itemsBody.addEventListener("input", updateTotals);
  itemsBody.addEventListener("change", updateTotals);
  itemsBody.addEventListener("click", event => {
    if (event.target.closest(".quote-remove-item")) {
      event.target.closest("tr").remove();
      if (!itemsBody.querySelector("tr")) addRow();
      updateTotals();
    }
  });
  document.getElementById("quotationSellerState").addEventListener("change", updateTotals);
  document.getElementById("quotationBuyerState").addEventListener("change", updateTotals);
  document.getElementById("quotationDate").addEventListener("change", event => {
    document.getElementById("quotationValidUntil").min = event.target.value || today;
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const selectedCustomerId = document.getElementById("quotationCustomer").value;
    const existingQuote = AppState.editingQuotationId
      ? AppState.quotations.find(item => item.id === AppState.editingQuotationId)
      : null;
    const customer = AppState.customers.find(item => item.id === selectedCustomerId) || (
      existingQuote && existingQuote.customerId === selectedCustomerId
        ? {
            id: existingQuote.customerId,
            name: existingQuote.customerName,
            taxId: existingQuote.customerGSTIN || "",
            address: existingQuote.customerAddress || ""
          }
        : null
    );
    const lines = getLines();
    const sellerState = document.getElementById("quotationSellerState").value;
    const buyerState = document.getElementById("quotationBuyerState").value;
    const number = document.getElementById("quotationNumber").value.trim();
    const date = document.getElementById("quotationDate").value;
    const validUntil = document.getElementById("quotationValidUntil").value;
    if (!customer) return alert("Please select a customer.");
    if (!sellerState || !buyerState) return alert("Please select both business and customer states.");
    if (existingQuote && convertedInvoiceForQuote(existingQuote)) {
      return alert("This quotation has already been converted to an invoice, so it can no longer be edited.");
    }
    const sellerGstinWarning = gstinStateMismatch(AppState.business?.gstin, sellerState);
    const buyerGstinWarning = gstinStateMismatch(customer.taxId, buyerState);
    if (sellerGstinWarning || buyerGstinWarning) {
      const proceed = confirm(`${[sellerGstinWarning, buyerGstinWarning].filter(Boolean).join("\n")}\n\nSave this quotation anyway?`);
      if (!proceed) return;
    }
    if (AppState.taxSettings?.requireHsn && lines.some(line => !line.hsn)) return alert("HSN/SAC is required by your Tax Settings. Enter it for every quotation item.");
    if (!lines.length || lines.some(line => !line.description || !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.rate) || line.rate < 0)) return alert("Enter a description, positive quantity and valid rate for every item.");
    if (lines.some(line => line.rate > 999999999.99 || line.quantity > 999999999.99)) return alert("Enter a quantity and rate of 999,999,999.99 or less.");
    if (!number) return alert("Please enter a quotation number.");
    if (!date) return alert("Please select the quotation date.");
    if (validUntil && validUntil < date) return alert("The validity date cannot be earlier than the quotation date.");
    if (AppState.quotations.some(item => String(item.number).toLowerCase() === number.toLowerCase() && item.id !== AppState.editingQuotationId)) return alert("That quotation number already exists.");
    const totals = calculateInvoiceTotals(lines, sellerState, buyerState);
    const quote = {
      id: AppState.editingQuotationId || makeId(), number, date, validUntil,
      customerId: customer.id, customerName: customer.name,
      customerGSTIN: customer.taxId || "", customerAddress: customer.address || "",
      sellerBusiness: existingQuote?.sellerBusiness || { ...AppState.business }, sellerState, buyerState, lines,
      taxable: totals.taxable, tax: totals.tax, cgst: totals.cgst, sgst: totals.sgst, igst: totals.igst,
      total: totals.total, intraState: totals.intraState,
      status: document.getElementById("quotationStatus").value,
      notes: document.getElementById("quotationNotes").value.trim(),
      updatedAt: new Date().toISOString()
    };
    const index = AppState.quotations.findIndex(item => item.id === quote.id);
    if (index >= 0) AppState.quotations[index] = quote;
    else AppState.quotations.unshift(quote);
    saveApplicationData();
    alert(index >= 0 ? "Quotation updated successfully." : "Quotation saved successfully.");
    showPage("Quotations");
  });
  document.getElementById("quotationSearch").addEventListener("input", renderRows);
  document.getElementById("quotationFilter").addEventListener("change", renderRows);
  document.getElementById("quotationsTableBody").addEventListener("click", event => {
    const button = event.target.closest("button[data-quote-action]");
    if (!button || button.disabled) return;
    const quote = AppState.quotations.find(item => item.id === button.dataset.id);
    if (!quote) return;
    const action = button.dataset.quoteAction;
    if (action === "print") printQuotation(quote.id);
    if (action === "edit") openForm(quote);
    if (action === "delete") {
      if (!confirm(`Delete quotation ${quote.number}? This cannot be undone.`)) return;
      AppState.quotations = AppState.quotations.filter(item => item.id !== quote.id);
      saveApplicationData(); renderQuotationsPage(container);
    }
    if (action === "convert") convertQuotationToInvoice(quote.id);
  });
  renderRows();
  addTableScrollHints(container);
}

function printQuotation(quotationId) {
  const quote = AppState.quotations.find(item => item.id === quotationId);
  if (!quote) return;
  const business = quote.sellerBusiness || AppState.business;
  const money = getDocumentMoney(quote);
  const rows = (quote.lines || []).map(line => {
    const normalized = normalizeLineAmounts(line);
    return `<tr><td data-label="Description">${escapeHTML(line.description)}</td><td data-label="HSN/SAC">${escapeHTML(line.hsn || "—")}</td><td data-label="Qty">${Number(normalized.quantity || 0)}</td><td data-label="Rate">${CurrencyManager.format(normalized.rate)}</td><td data-label="GST">${Number(normalized.gstRate || 0)}%</td><td data-label="Taxable">${CurrencyManager.format(normalized.taxable)}</td><td data-label="Total">${CurrencyManager.format(normalized.total)}</td></tr>`;
  }).join("");
  const taxRows = money.intraState
    ? `<tr><td>CGST</td><td>${CurrencyManager.format(money.cgst)}</td></tr><tr><td>SGST</td><td>${CurrencyManager.format(money.sgst)}</td></tr>`
    : `<tr><td>IGST</td><td>${CurrencyManager.format(money.igst)}</td></tr>`;
  const logoSrc = safeImageSrc(business.logo);
  const logo = logoSrc ? `<img class="business-logo" src="${escapeHTML(logoSrc)}" alt="Business logo">` : "";
  const bankDetails = [business.bankAccountName, business.bankName, business.accountNumber ? `A/C: ${business.accountNumber}` : "", business.ifsc ? `IFSC: ${business.ifsc}` : "", business.upiId ? `UPI: ${business.upiId}` : ""].filter(Boolean).join(" · ");
  const win = window.open("", "_blank");
  if (!win) return alert("Your browser blocked the quotation print window. Allow pop-ups and try again.");
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHTML(quote.number)}</title><style>
    *{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#202b36;max-width:980px;margin:28px auto;padding:24px;line-height:1.45}h1{margin:0;color:#167653;font-size:27px;letter-spacing:.5px}.muted{color:#667085}.header{display:flex;align-items:center;gap:16px;border-bottom:2px solid #167653;padding-bottom:18px}.business-logo{max-width:105px;max-height:75px;object-fit:contain}.business-info{flex:1;min-width:0}.business-info h2{margin:0 0 5px;font-size:20px}.business-info p{overflow-wrap:anywhere}.meta{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:22px 0}.meta-box{border:1px solid #dfe5e9;border-radius:8px;padding:14px;min-width:0}.meta-box h3{margin:0 0 8px;font-size:13px;color:#167653;text-transform:uppercase}.meta-box p{margin:3px 0;font-size:12px;overflow-wrap:anywhere}.table-scroll{overflow-x:auto;max-width:100%}table{width:100%;border-collapse:collapse;margin-top:18px}th,td{border:1px solid #dfe5e9;padding:9px;text-align:left;font-size:11px}th{background:#f3f6f5}.totals{width:340px;margin:18px 0 0 auto}.totals td{border:0;border-bottom:1px solid #e5e7eb}.grand{font-size:16px;font-weight:bold}.notes{margin-top:22px;padding:14px;background:#f8faf9;border-radius:8px;font-size:12px}.bank{margin-top:16px;font-size:11px}.signature{margin:55px 0 0 auto;width:220px;text-align:center;border-top:1px solid #667085;padding-top:8px;font-size:11px}.print{padding:10px 16px;margin-bottom:18px;border:0;border-radius:6px;background:#167653;color:#fff;cursor:pointer}@media screen and (max-width:700px){html,body{max-width:100%;overflow-x:hidden}body{margin:0;padding:12px}h1{font-size:22px}.header{display:block}.header h1{margin-top:12px}.meta{grid-template-columns:1fr;gap:12px}.table-scroll{overflow:visible}.table-scroll table{min-width:0;width:100%}.table-scroll thead{display:none}.table-scroll table,.table-scroll tbody,.table-scroll tr,.table-scroll td{display:block;width:100%}.table-scroll tr{margin:10px 0;border:1px solid #dfe5e9;border-radius:8px;overflow:hidden}.table-scroll td{display:flex;justify-content:space-between;gap:12px;border:0;border-bottom:1px solid #eef2f0;padding:8px 10px;text-align:right}.table-scroll td:last-child{border-bottom:0}.table-scroll td::before{content:attr(data-label);color:#167653;font-weight:700;text-align:left}.totals{width:100%}.signature{margin-left:auto}}@media print{.print{display:none}body{margin:0;padding:8px;max-width:none}.meta-box,.notes{break-inside:avoid}.table-scroll{overflow:visible}.table-scroll table{display:table;min-width:0;width:100%}.table-scroll thead{display:table-header-group}.table-scroll tbody{display:table-row-group}.table-scroll tr{display:table-row;margin:0;border:0}.table-scroll th,.table-scroll td{display:table-cell;width:auto;border:1px solid #dfe5e9;text-align:left}.table-scroll td::before{content:none}}
    </style></head><body><button class="print" onclick="window.print()">Print / Save as PDF</button>
    <header class="header">${logo}<div class="business-info"><h2>${escapeHTML(business.name || APP_CONFIG.name)}</h2><p class="muted">${escapeHTML(business.address || "").replace(/\n/g,"<br>")}${business.phone ? `<br>${escapeHTML(business.phone)}` : ""}${business.email ? `<br>${escapeHTML(business.email)}` : ""}<br>GSTIN: ${escapeHTML(business.gstin || "—")}</p></div><h1>QUOTATION</h1></header>
    <section class="meta"><div class="meta-box"><h3>Quotation Details</h3><p><strong>Quotation No:</strong> ${escapeHTML(quote.number)}</p><p><strong>Date:</strong> ${escapeHTML(quote.date)}</p><p><strong>Valid Until:</strong> ${escapeHTML(quote.validUntil || "Not specified")}</p><p><strong>Status:</strong> ${escapeHTML(quotationStatus(quote))}</p></div><div class="meta-box"><h3>Prepared For</h3><p><strong>${escapeHTML(quote.customerName)}</strong></p><p>${escapeHTML(quote.customerAddress || "").replace(/\n/g,"<br>")}</p><p>GSTIN: ${escapeHTML(quote.customerGSTIN || "—")}</p><p>Place of supply: ${escapeHTML(quote.buyerState || "—")}</p></div></section>
    <div class="table-scroll"><table class="items"><thead><tr><th>Description</th><th>HSN/SAC</th><th>Qty</th><th>Rate</th><th>GST</th><th>Taxable</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table></div>
    <table class="totals"><tr><td>Taxable Amount</td><td>${CurrencyManager.format(money.taxable)}</td></tr>${taxRows}<tr class="grand"><td>Estimated Total</td><td>${CurrencyManager.format(money.total)}</td></tr></table>
    <div class="notes"><strong>Terms, Scope & Notes</strong><br>${escapeHTML(quote.notes || "No additional terms specified.").replace(/\n/g,"<br>")}</div>${bankDetails ? `<p class="bank"><strong>Payment Details:</strong> ${escapeHTML(bankDetails)}</p>` : ""}<div class="signature">Authorized Signature</div><p class="muted" style="font-size:10px;margin-top:24px">This is a quotation/estimate, not a tax invoice. Final tax treatment and applicable rates should be verified before invoicing.</p></body></html>`);
  win.document.close();
}

function convertQuotationToInvoice(quotationId) {
  const quote = AppState.quotations.find(item => item.id === quotationId);
  if (!quote) return;
  if (AppState.invoices.some(invoice => invoice.sourceQuotationId === quote.id)) return alert("This quotation has already been converted into an invoice.");
  if (!confirm(`Convert ${quote.number} into a new invoice for ${quote.customerName}? The quotation will remain saved.`)) return;
  const money = getDocumentMoney(quote);
  const invoice = {
    id: makeId(), number: nextInvoiceNumber(), date: todayISO(), dueDate: "",
    customerId: quote.customerId, customerName: quote.customerName,
    customerGSTIN: quote.customerGSTIN || "", customerAddress: quote.customerAddress || "",
    sellerBusiness: quote.sellerBusiness || { ...AppState.business },
    sellerState: quote.sellerState, buyerState: quote.buyerState,
    lines: (quote.lines || []).map(line => normalizeLineAmounts(line)),
    taxable: money.taxable, tax: money.tax,
    cgst: money.cgst, sgst: money.sgst, igst: money.igst,
    total: money.total, intraState: Boolean(money.intraState), paid: 0,
    notes: quote.notes || `Created from quotation ${quote.number}`,
    sourceQuotationId: quote.id, createdAt: new Date().toISOString()
  };
  AppState.invoices.unshift(invoice);
  quote.status = "Accepted";
  quote.convertedInvoiceNumber = invoice.number;
  saveApplicationData();
  updateDashboard();
  alert(`Quotation converted. New invoice number: ${invoice.number}`);
  showPage("Invoices");
}


/* EXPENSE MANAGEMENT */
function renderExpensesPage(container) {
  const totalExpenses = AppState.expenses.reduce((sum, item) => sum + roundMoney(item.amount), 0);
  const thisMonth = todayISO().slice(0, 7);
  const monthlyExpenses = AppState.expenses
    .filter(item => String(item.date || "").slice(0, 7) === thisMonth)
    .reduce((sum, item) => sum + roundMoney(item.amount), 0);
  const today = todayISO();
  const sortedExpenses = [...AppState.expenses].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  container.innerHTML = `
    <div class="section-heading expenses-heading">
      <div><h2>Expenses</h2><p>Record and track your business spending.</p></div>
    </div>
    <div class="expenses-summary-grid">
      <div class="expenses-summary-card"><span>Total Expenses</span><strong>${moneyMarkup(totalExpenses)}</strong></div>
      <div class="expenses-summary-card"><span>This Month</span><strong>${moneyMarkup(monthlyExpenses)}</strong></div>
      <div class="expenses-summary-card"><span>Recorded Expenses</span><strong>${AppState.expenses.length}</strong></div>
    </div>
    <section class="expense-panel">
      <div class="expense-panel-heading"><h3>Record an Expense</h3><p>Enter money spent by your business.</p></div>
      <form id="expenseForm" class="expense-form">
        <div class="expense-form-grid">
          <label>Date<input id="expenseDate" type="date" value="${today}" required></label>
          <label>Category<select id="expenseCategory" required><option value="">Select category</option><option>Office Supplies</option><option>Rent</option><option>Utilities</option><option>Travel</option><option>Food & Refreshments</option><option>Marketing</option><option>Salary & Wages</option><option>Transport</option><option>Repairs & Maintenance</option><option>Professional Fees</option><option>Taxes & Fees</option><option>Other</option></select></label>
          <label>Vendor / Paid To<input id="expenseVendor" type="text" maxlength="100" placeholder="Vendor or recipient"></label>
          <label>Amount (₹)<input id="expenseAmount" type="number" min="0.01" step="0.01" placeholder="Enter amount" required></label>
          <label>Payment Method<select id="expenseMethod" required><option value="">Select method</option><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Card</option><option>Cheque</option><option>Other</option></select></label>
          <label>Reference ID <span>(optional)</span><input id="expenseReference" type="text" maxlength="100" placeholder="Transaction or bill number"></label>
          <label class="expense-description-field">Description / Notes<textarea id="expenseDescription" rows="2" maxlength="300" placeholder="What was this expense for?"></textarea></label>
        </div>
        <div class="expense-form-actions"><button class="primary-button" type="submit">Save Expense</button></div>
      </form>
    </section>
    <section class="expense-panel">
      <div class="expense-panel-heading"><h3>Expense History</h3><p>All expenses recorded in this browser.</p></div>
      <div class="table-container"><table class="expenses-table"><thead><tr><th>Date</th><th>Category</th><th>Vendor / Paid To</th><th>Description</th><th>Method</th><th>Amount</th><th>Action</th></tr></thead><tbody>
      ${sortedExpenses.length ? sortedExpenses.map(item => `<tr><td>${escapeHTML(item.date || "—")}</td><td>${escapeHTML(item.category || "—")}</td><td>${escapeHTML(item.vendor || "—")}</td><td>${escapeHTML(item.description || "—")}</td><td>${escapeHTML(item.method || "—")}</td><td>${CurrencyManager.format(item.amount)}</td><td><button type="button" class="expense-delete-button" data-delete-expense="${escapeHTML(item.id)}">Delete</button></td></tr>`).join("") : `<tr><td colspan="7" class="empty-state">No expenses recorded yet.</td></tr>`}
      </tbody></table></div>
    </section>`;

  document.getElementById("expenseForm")?.addEventListener("submit", event => {
    event.preventDefault();
    const amount = Number(document.getElementById("expenseAmount").value);
    if (!Number.isFinite(amount) || amount <= 0) return alert("Enter an expense amount greater than zero.");
    if (amount > 999999999.99) return alert("Enter an expense amount of 999,999,999.99 or less.");
    const expense = {
      id: makeId(),
      date: document.getElementById("expenseDate").value,
      category: document.getElementById("expenseCategory").value,
      vendor: document.getElementById("expenseVendor").value.trim(),
      amount: Math.round(amount * 100) / 100,
      method: document.getElementById("expenseMethod").value,
      reference: document.getElementById("expenseReference").value.trim(),
      description: document.getElementById("expenseDescription").value.trim(),
      createdAt: new Date().toISOString()
    };
    if (!expense.date || !expense.category || !expense.method) return alert("Please complete the date, category and payment method.");
    AppState.expenses.push(expense);
    saveApplicationData();
    alert(`Expense of ${CurrencyManager.format(expense.amount)} saved successfully.`);
    showPage("Expenses");
  });

  container.querySelectorAll("[data-delete-expense]").forEach(button => {
    button.addEventListener("click", () => {
      const expense = AppState.expenses.find(item => item.id === button.dataset.deleteExpense);
      if (!expense) return;
      if (!confirm(`Delete this expense of ${CurrencyManager.format(expense.amount)}? This cannot be undone.`)) return;
      AppState.expenses = AppState.expenses.filter(item => item.id !== expense.id);
      saveApplicationData();
      showPage("Expenses");
    });
  });
  addTableScrollHints(container);
}

/* BUSINESS REPORTS */
function renderReportsPage(container) {
  const allDates = [
    ...AppState.invoices.map(item => item.date),
    ...AppState.expenses.map(item => item.date),
    ...AppState.invoices.flatMap(invoice => (Array.isArray(invoice.payments) ? invoice.payments : []).map(payment => payment.date))
  ].filter(Boolean).sort();
  const earliest = allDates[0] || todayISO();
  const today = todayISO();

  container.innerHTML = `
    <div class="section-heading reports-heading">
      <div><h2>Business Reports</h2><p>Review sales, collections, outstanding balances and business expenses.</p></div>
      <div class="reports-actions"><button type="button" class="primary-button" id="exportReportsBtn">Export CSV</button><button type="button" id="printReportsBtn">Print Report</button></div>
    </div>
    <section class="reports-filter-panel">
      <div class="reports-filter-fields">
        <label for="reportStartDate">From date</label><input id="reportStartDate" type="date" value="${escapeHTML(earliest)}">
        <label for="reportEndDate">To date</label><input id="reportEndDate" type="date" value="${today}">
        <button type="button" class="primary-button" id="applyReportFilterBtn">Apply Filter</button>
        <button type="button" id="resetReportFilterBtn">All Dates</button>
      </div>
      <p class="reports-filter-note">Reports use invoice dates for sales, actual payment dates for collections, and expense dates for spending. If an older invoice has a received amount but no payment date, that amount is included in collections and grouped by the invoice date.</p>
    </section>
    <div id="reportsContent" aria-live="polite"></div>`;

  const content = document.getElementById("reportsContent");
  const startInput = document.getElementById("reportStartDate");
  const endInput = document.getElementById("reportEndDate");

  function renderFilteredReports() {
    const start = startInput.value;
    const end = endInput.value;
    if (start && end && start > end) {
      alert("The From date cannot be later than the To date.");
      return;
    }
    const inRange = date => Boolean(date) && (!start || date >= start) && (!end || date <= end);
    const invoices = AppState.invoices.filter(invoice => inRange(invoice.date));
    const expenses = AppState.expenses.filter(expense => inRange(expense.date));
    const payments = reportCollections().filter(payment => inRange(payment.date));
    const undatedLegacy = payments.some(payment => payment.legacyPaid);

    const sales = invoices.reduce((sum, invoice) => sum + getDocumentMoney(invoice).total, 0);
    const collections = payments.reduce((sum, payment) => sum + roundMoney(payment.amount), 0);
    const spending = expenses.reduce((sum, expense) => sum + roundMoney(expense.amount), 0);
    const outstanding = invoices.reduce((sum, invoice) => sum + getInvoiceDue(invoice), 0);
    const netCash = collections - spending;

    const categoryTotals = {};
    expenses.forEach(expense => {
      const category = expense.category || "Uncategorised";
      categoryTotals[category] = roundMoney((categoryTotals[category] || 0) + roundMoney(expense.amount));
    });
    const categoryRows = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);

    const monthMap = {};
    invoices.forEach(invoice => {
      const month = String(invoice.date || "").slice(0, 7);
      if (!month) return;
      monthMap[month] ||= { sales: 0, received: 0, expenses: 0 };
      monthMap[month].sales += getDocumentMoney(invoice).total;
    });
    payments.forEach(payment => {
      const month = String(payment.date || "").slice(0, 7);
      if (!month) return;
      monthMap[month] ||= { sales: 0, received: 0, expenses: 0 };
      monthMap[month].received += roundMoney(payment.amount);
    });
    expenses.forEach(expense => {
      const month = String(expense.date || "").slice(0, 7);
      if (!month) return;
      monthMap[month] ||= { sales: 0, received: 0, expenses: 0 };
      monthMap[month].expenses += roundMoney(expense.amount);
    });
    const monthlyRows = Object.entries(monthMap).sort((a, b) => b[0].localeCompare(a[0]));
    const dateLabel = start || end ? `${start || "Beginning"} to ${end || "Today"}` : "All recorded dates";

    content.innerHTML = `
      <div class="reports-summary-grid">
        <article class="reports-summary-card"><span>Sales Invoiced</span><strong>${moneyMarkup(sales)}</strong><small>${invoices.length} invoice(s)</small></article>
        <article class="reports-summary-card"><span>Payments Received</span><strong>${moneyMarkup(collections)}</strong><small>${payments.length} transaction(s)</small></article>
        <article class="reports-summary-card"><span>Outstanding on Selected Invoices</span><strong>${moneyMarkup(outstanding)}</strong><small>Current unpaid balance</small></article>
        <article class="reports-summary-card"><span>Expenses Recorded</span><strong>${moneyMarkup(spending)}</strong><small>${expenses.length} expense(s)</small></article>
        <article class="reports-summary-card"><span>Net Cash Flow</span><strong>${moneyMarkup(netCash)}</strong><small>Received minus expenses</small></article>
      </div>
      <div class="reports-period-label">Showing: ${escapeHTML(dateLabel)}</div>
      ${undatedLegacy ? `<p class="reports-filter-note">Some older invoices have a received amount but no payment date. Those amounts are included here and grouped by the invoice date.</p>` : ""}
      <section class="reports-panel"><div class="reports-panel-heading"><h3>Monthly Summary</h3><p>Sales are grouped by invoice date; receipts and expenses by transaction date.</p></div>
        <div class="table-container"><table><thead><tr><th>Month</th><th>Sales Invoiced</th><th>Payments Received</th><th>Expenses</th><th>Net Cash Flow</th></tr></thead><tbody>
        ${monthlyRows.length ? monthlyRows.map(([month, values]) => `<tr><td>${escapeHTML(month)}</td><td>${CurrencyManager.format(values.sales)}</td><td>${CurrencyManager.format(values.received)}</td><td>${CurrencyManager.format(values.expenses)}</td><td>${CurrencyManager.format(values.received - values.expenses)}</td></tr>`).join("") : `<tr><td colspan="5" class="empty-state">No transactions in this date range.</td></tr>`}
        </tbody></table></div>
      </section>
      <section class="reports-panel"><div class="reports-panel-heading"><h3>Expenses by Category</h3><p>Where the recorded business spending went.</p></div>
        <div class="table-container"><table><thead><tr><th>Category</th><th>Number of Expenses</th><th>Total Amount</th><th>Share of Expenses</th></tr></thead><tbody>
        ${categoryRows.length ? categoryRows.map(([category, amount]) => {
          const count = expenses.filter(expense => (expense.category || "Uncategorised") === category).length;
          const share = spending > 0 ? amount / spending * 100 : 0;
          return `<tr><td>${escapeHTML(category)}</td><td>${count}</td><td>${CurrencyManager.format(amount)}</td><td>${share.toFixed(1)}%</td></tr>`;
        }).join("") : `<tr><td colspan="4" class="empty-state">No expenses in this date range.</td></tr>`}
        </tbody></table></div>
      </section>
      <section class="reports-panel"><div class="reports-panel-heading"><h3>Invoice Status</h3><p>Current payment status of invoices issued in the selected period.</p></div>
        <div class="table-container"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Invoice Total</th><th>Received</th><th>Balance Due</th><th>Status</th></tr></thead><tbody>
        ${invoices.length ? invoices.slice().sort((a,b) => String(b.date || "").localeCompare(String(a.date || ""))).map(invoice => {
          const paid = roundMoney(invoice.paid);
          const due = getInvoiceDue(invoice);
          const status = invoicePaymentStatus(invoice);
          return `<tr><td>${escapeHTML(invoice.number)}</td><td>${escapeHTML(invoice.customerName)}</td><td>${escapeHTML(invoice.date || "—")}</td><td>${CurrencyManager.format(getDocumentMoney(invoice).total)}</td><td>${CurrencyManager.format(paid)}</td><td>${CurrencyManager.format(due)}</td><td>${status}</td></tr>`;
        }).join("") : `<tr><td colspan="7" class="empty-state">No invoices in this date range.</td></tr>`}
        </tbody></table></div>
      </section>`;
    addTableScrollHints(content);

    const exportButton = document.getElementById("exportReportsBtn");
    exportButton.onclick = () => {
      const rows = [
        ["Report", "Date", "Reference", "Customer / Vendor", "Category / Method", "Amount"],
        ...invoices.map(invoice => ["Invoice", invoice.date, invoice.number, invoice.customerName, "Sales", getDocumentMoney(invoice).total.toFixed(2)]),
        ...payments.map(payment => ["Payment", payment.date, payment.invoiceNumber, payment.customerName, payment.method || "", roundMoney(payment.amount).toFixed(2)]),
        ...expenses.map(expense => ["Expense", expense.date, expense.reference || "", expense.vendor || "", expense.category || "", roundMoney(expense.amount).toFixed(2)])
      ];
      const csv = rows.map(row => row.map(csvCell).join(",")).join("\r\n");
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `open-invoice-studio-report-${start || "all"}-to-${end || "all"}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
  }

  document.getElementById("applyReportFilterBtn").addEventListener("click", renderFilteredReports);
  document.getElementById("resetReportFilterBtn").addEventListener("click", () => {
    startInput.value = "";
    endInput.value = "";
    renderFilteredReports();
  });
  document.getElementById("printReportsBtn").addEventListener("click", () => window.print());
  renderFilteredReports();
  addTableScrollHints(container);
}

/* PAYMENT MANAGEMENT */
function getInvoiceDue(invoice) {
  return Math.max(0, roundMoney(getDocumentMoney(invoice).total - roundMoney(invoice?.paid)));
}

function renderPaymentsPage(container) {
  const outstandingInvoices = AppState.invoices.filter(invoice => getInvoiceDue(invoice) > 0);
  const allPayments = AppState.invoices.flatMap(invoice =>
    (Array.isArray(invoice.payments) ? invoice.payments : []).map(payment => ({
      ...payment,
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
      customerName: invoice.customerName
    }))
  ).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const totalReceived = AppState.invoices.reduce((sum, invoice) => sum + roundMoney(invoice.paid), 0);
  const totalOutstanding = AppState.invoices.reduce((sum, invoice) => sum + getInvoiceDue(invoice), 0);
  const today = todayISO();

  container.innerHTML = `
    <div class="section-heading payments-heading"><div><h2>Payments</h2><p>Record customer payments and track outstanding invoice balances.</p></div></div>
    <div class="payments-summary-grid">
      <div class="payments-summary-card"><span>Total Received</span><strong>${moneyMarkup(totalReceived)}</strong></div>
      <div class="payments-summary-card"><span>Outstanding Balance</span><strong>${moneyMarkup(totalOutstanding)}</strong></div>
      <div class="payments-summary-card"><span>Recorded Transactions</span><strong>${allPayments.length}</strong></div>
    </div>
    <section class="payment-panel">
      <div class="payment-panel-heading"><h3>Record a Payment</h3><p>Record money actually received from a customer.</p></div>
      ${outstandingInvoices.length ? `
      <form id="recordPaymentForm" class="payment-form">
        <div class="payment-form-grid">
          <label>Invoice<select id="paymentInvoice" required>
            <option value="">Choose an invoice</option>
            ${outstandingInvoices.map(invoice => `<option value="${escapeHTML(invoice.id)}">${escapeHTML(invoice.number)} — ${escapeHTML(invoice.customerName)} (Due: ${CurrencyManager.format(getInvoiceDue(invoice))})</option>`).join("")}
          </select></label>
          <label>Payment Amount (₹)<input id="paymentAmount" type="number" min="0.01" step="0.01" placeholder="Enter amount" required></label>
          <label>Payment Date<input id="paymentDate" type="date" value="${today}" required></label>
          <label>Payment Method<select id="paymentMethod" required><option value="">Select method</option><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Card</option><option>Cheque</option><option>Other</option></select></label>
          <label class="payment-reference-field">Transaction / Reference ID <span>(optional)</span><input id="paymentReference" type="text" maxlength="100" placeholder="e.g. UPI transaction ID"></label>
          <label class="payment-reference-field">Notes <span>(optional)</span><input id="paymentNotes" type="text" maxlength="250" placeholder="Additional payment details"></label>
        </div>
        <div id="paymentDueHint" class="payment-due-hint">Select an invoice to see its outstanding balance.</div>
        <div class="payment-form-actions"><button class="primary-button" type="submit">Save Payment</button></div>
      </form>` : `<div class="payment-empty-state">${AppState.invoices.length ? "There are no outstanding invoices. All invoices are fully paid." : "No invoices found. Create an invoice before recording a payment."}</div>`}
    </section>
    <section class="payment-panel">
      <div class="payment-panel-heading"><h3>Outstanding Invoices</h3><p>Invoices that still have a balance due.</p></div>
      <div class="table-container"><table class="payments-table"><thead><tr><th>Invoice</th><th>Customer</th><th>Invoice Amount</th><th>Received</th><th>Balance Due</th><th>Status</th></tr></thead><tbody>
      ${outstandingInvoices.length ? outstandingInvoices.map(invoice => {
        const paid = roundMoney(invoice.paid);
        const due = getInvoiceDue(invoice);
        const status = invoicePaymentStatus(invoice);
        return `<tr><td>${escapeHTML(invoice.number)}</td><td>${escapeHTML(invoice.customerName)}</td><td>${CurrencyManager.format(getDocumentMoney(invoice).total)}</td><td>${CurrencyManager.format(paid)}</td><td>${CurrencyManager.format(due)}</td><td><span class="payment-status-pill ${paid > 0 ? "partial" : "unpaid"}">${status}</span></td></tr>`;
      }).join("") : `<tr><td colspan="6" class="empty-state">No outstanding invoices.</td></tr>`}
      </tbody></table></div>
    </section>
    <section class="payment-panel">
      <div class="payment-panel-heading"><h3>Payment History</h3><p>Payments recorded through this section.</p></div>
      <div class="table-container"><table class="payments-table"><thead><tr><th>Date</th><th>Invoice</th><th>Customer</th><th>Method</th><th>Reference</th><th>Amount</th><th>Receipt</th></tr></thead><tbody>
      ${allPayments.length ? allPayments.map(payment => `<tr><td>${escapeHTML(payment.date || "—")}</td><td>${escapeHTML(payment.invoiceNumber)}</td><td>${escapeHTML(payment.customerName)}</td><td>${escapeHTML(payment.method || "—")}</td><td>${escapeHTML(payment.reference || "—")}</td><td>${CurrencyManager.format(payment.amount)}</td><td><button type="button" class="payment-receipt-button" data-print-receipt-invoice="${escapeHTML(payment.invoiceId || "")}" data-print-receipt-payment="${escapeHTML(payment.id || "")}">View / Print</button></td></tr>`).join("") : `<tr><td colspan="7" class="empty-state">No payment transactions recorded yet.</td></tr>`}
      </tbody></table></div>
    </section>`;

  const invoiceSelect = document.getElementById("paymentInvoice");
  const amountInput = document.getElementById("paymentAmount");
  const dueHint = document.getElementById("paymentDueHint");
  invoiceSelect?.addEventListener("change", () => {
    const invoice = AppState.invoices.find(item => item.id === invoiceSelect.value);
    const due = invoice ? getInvoiceDue(invoice) : 0;
    amountInput.removeAttribute("max");
    dueHint.textContent = invoice ? `Outstanding balance for ${invoice.number}: ${CurrencyManager.format(due)}` : "Select an invoice to see its outstanding balance.";
  });

  document.getElementById("recordPaymentForm")?.addEventListener("submit", event => {
    event.preventDefault();
    const invoice = AppState.invoices.find(item => item.id === invoiceSelect.value);
    if (!invoice) return alert("Please select an invoice.");
    const amount = Number(amountInput.value);
    const due = getInvoiceDue(invoice);
    if (!Number.isFinite(amount) || amount <= 0) return alert("Enter a payment amount greater than zero.");
    if (roundMoney(amount) - due > 0.001) return alert(`Payment cannot exceed the outstanding balance of ${CurrencyManager.format(due)}.`);
    const payment = {
      id: makeId(),
      amount: Math.round(amount * 100) / 100,
      date: document.getElementById("paymentDate").value,
      method: document.getElementById("paymentMethod").value,
      reference: document.getElementById("paymentReference").value.trim(),
      notes: document.getElementById("paymentNotes").value.trim(),
      receiptNumber: generateReceiptNumber(),
      createdAt: new Date().toISOString()
    };
    if (!payment.date || !payment.method) return alert("Please enter the payment date and method.");
    invoice.payments = Array.isArray(invoice.payments) ? invoice.payments : [];
    invoice.payments.push(payment);
    invoice.paid = roundMoney(roundMoney(invoice.paid) + payment.amount);
    saveApplicationData();
    updateDashboard();
    alert(`Payment of ${CurrencyManager.format(payment.amount)} recorded successfully.`);
    showPage("Payments");
  });

  container.querySelectorAll("[data-print-receipt-payment]").forEach(button => {
    button.addEventListener("click", () => printPaymentReceipt(button.dataset.printReceiptInvoice, button.dataset.printReceiptPayment));
  });
  addTableScrollHints(container);
}

function syncReceiptSequence() {
  const year = new Date().getFullYear();
  const pattern = new RegExp(`^OIS-RCP-${year}-(\\d+)$`, "i");
  let highest = Number(StorageManager.load("receiptSequence", 0)) || 0;
  AppState.invoices.forEach(invoice => {
    (Array.isArray(invoice.payments) ? invoice.payments : []).forEach(payment => {
      const match = String(payment.receiptNumber || "").trim().match(pattern);
      if (match) highest = Math.max(highest, Number(match[1]) || 0);
    });
  });
  StorageManager.save("receiptSequence", highest);
}

function generateReceiptNumber() {
  const year = new Date().getFullYear();
  const pattern = new RegExp(`^OIS-RCP-${year}-(\\d+)$`, "i");
  const used = new Set();
  let highest = Number(StorageManager.load("receiptSequence", 0)) || 0;

  AppState.invoices.forEach(invoice => {
    (Array.isArray(invoice.payments) ? invoice.payments : []).forEach(payment => {
      const number = String(payment.receiptNumber || "").trim();
      if (!number) return;
      used.add(number.toLowerCase());
      const match = number.match(pattern);
      if (match) highest = Math.max(highest, Number(match[1]) || 0);
    });
  });

  let sequence = highest + 1;
  let candidate = `OIS-RCP-${year}-${String(sequence).padStart(4, "0")}`;
  while (used.has(candidate.toLowerCase())) {
    sequence += 1;
    candidate = `OIS-RCP-${year}-${String(sequence).padStart(4, "0")}`;
  }
  StorageManager.save("receiptSequence", sequence);
  return candidate;
}

function printPaymentReceipt(invoiceId, paymentId) {
  const invoice = AppState.invoices.find(item => item.id === invoiceId);
  if (!invoice) return alert("The invoice for this payment could not be found.");
  invoice.payments = Array.isArray(invoice.payments) ? invoice.payments : [];
  const paymentIndex = invoice.payments.findIndex(item => item.id === paymentId);
  if (paymentIndex < 0) return alert("The selected payment could not be found.");
  const payment = invoice.payments[paymentIndex];
  if (!payment.receiptNumber) payment.receiptNumber = generateReceiptNumber();
  saveApplicationData();

  const seller = invoice.sellerBusiness || AppState.business || {};
  const cumulativeReceived = roundMoney(invoice.payments.slice(0, paymentIndex + 1).reduce((sum, item) => sum + roundMoney(item.amount), 0));
  const balanceAfterPayment = Math.max(0, roundMoney(getDocumentMoney(invoice).total - cumulativeReceived));
  const printWindow = window.open("", "_blank");
  if (!printWindow) return alert("Your browser blocked the receipt window. Allow pop-ups for this site and try again.");

  printWindow.document.write(`<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHTML(payment.receiptNumber)} - Payment Receipt</title>
<style>
*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#17211d;margin:0;padding:28px;background:#fff;font-size:15px}.toolbar{max-width:760px;margin:0 auto 16px;text-align:right}.toolbar button{background:#176b50;color:#fff;border:0;border-radius:6px;padding:11px 18px;font-size:14px;cursor:pointer}.receipt{max-width:760px;margin:0 auto;border:1px solid #dce4df;padding:32px}.header{display:flex;justify-content:space-between;gap:20px;border-bottom:3px solid #176b50;padding-bottom:18px}.business h2{margin:0 0 8px;color:#176b50;font-size:24px}.business p{margin:4px 0;line-height:1.45}.title{text-align:right}.title h1{margin:0 0 8px;font-size:27px}.title span{color:#66736d;font-size:13px}.receipt-meta{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:22px 0}.panel{border:1px solid #dce4df;border-radius:6px;padding:14px}.panel h3{margin:0 0 10px;color:#176b50;font-size:12px;text-transform:uppercase}.panel p{margin:6px 0;line-height:1.45}.amount{margin:22px 0;padding:20px;background:#edf4f0;border-radius:7px;text-align:center}.amount span{display:block;color:#52645a;font-size:13px}.amount strong{display:block;margin-top:7px;color:#14563f;font-size:30px}.details{width:100%;border-collapse:collapse;margin-top:18px}.details td{padding:11px;border-bottom:1px solid #e2e8e4}.details td:last-child{text-align:right;font-weight:600}.balance{margin-top:20px;padding:14px;border:1px solid #dce4df;border-radius:6px}.footer{margin-top:45px;display:flex;justify-content:space-between;gap:20px;color:#66736d;font-size:13px}.signature{width:190px;border-top:1px solid #66736d;text-align:center;padding-top:8px;color:#17211d}@media(max-width:600px){body{padding:8px}.receipt{padding:16px}.header{display:block}.title{text-align:left;margin-top:18px}.receipt-meta{grid-template-columns:1fr}}@media print{body{padding:0}.toolbar{display:none}.receipt{border:0;padding:0;max-width:none}@page{size:A4;margin:18mm}}
</style></head><body>
<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button></div>
<main class="receipt"><header class="header"><section class="business"><h2>${escapeHTML(seller.name || "Your Business Name")}</h2>${seller.address ? `<p>${escapeHTML(seller.address).replace(/\n/g,"<br>")}</p>` : ""}${seller.phone ? `<p><strong>Phone:</strong> ${escapeHTML(seller.phone)}</p>` : ""}${seller.email ? `<p><strong>Email:</strong> ${escapeHTML(seller.email)}</p>` : ""}${seller.gstin ? `<p><strong>GSTIN:</strong> ${escapeHTML(seller.gstin)}</p>` : ""}</section><section class="title"><h1>PAYMENT RECEIPT</h1><span>Payment acknowledgement</span></section></header>
<section class="receipt-meta"><div class="panel"><h3>Receipt Details</h3><p><strong>Receipt No:</strong> ${escapeHTML(payment.receiptNumber)}</p><p><strong>Receipt Date:</strong> ${escapeHTML(payment.date || "—")}</p><p><strong>Invoice No:</strong> ${escapeHTML(invoice.number || "—")}</p></div><div class="panel"><h3>Received From</h3><p><strong>${escapeHTML(invoice.customerName || "Customer")}</strong></p>${invoice.customerAddress ? `<p>${escapeHTML(invoice.customerAddress).replace(/\n/g,"<br>")}</p>` : ""}<p><strong>Customer GSTIN:</strong> ${escapeHTML(invoice.customerGSTIN || "—")}</p></div></section>
<div class="amount"><span>Amount Received</span><strong>${CurrencyManager.format(payment.amount)}</strong></div>
<table class="details"><tr><td>Payment Method</td><td>${escapeHTML(payment.method || "—")}</td></tr><tr><td>Transaction / Reference ID</td><td>${escapeHTML(payment.reference || "—")}</td></tr>${payment.notes ? `<tr><td>Notes</td><td>${escapeHTML(payment.notes)}</td></tr>` : ""}<tr><td>Invoice Total</td><td>${CurrencyManager.format(getDocumentMoney(invoice).total)}</td></tr><tr><td>Total Received Against Invoice (including this payment)</td><td>${CurrencyManager.format(cumulativeReceived)}</td></tr></table>
<div class="balance"><strong>Balance Due After This Payment:</strong> ${CurrencyManager.format(balanceAfterPayment)}</div>
<footer class="footer"><span>Thank you for your payment.</span><span class="signature">Authorised Signature</span></footer></main></body></html>`);
  printWindow.document.close();
}

function renderRecentInvoices() {
  const tbody = document.getElementById("recentInvoices");
  if (!tbody) return;

  if (!AppState.invoices.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No invoices yet. Create your first invoice to get started.</td></tr>`;
    return;
  }

  tbody.innerHTML = AppState.invoices.slice(0, 5).map(invoice => {
    const status = invoicePaymentStatus(invoice);
    const statusClass = status === "Paid" ? "paid" : status === "Partially Paid" ? "partial" : "unpaid";

    return `<tr>
      <td>${escapeHTML(invoice.number)}</td>
      <td>${escapeHTML(invoice.customerName)}</td>
      <td>${escapeHTML(invoice.date)}</td>
      <td>${CurrencyManager.format(getDocumentMoney(invoice).total)}</td>
      <td><span class="payment-status-pill ${statusClass}">${status}</span></td>
    </tr>`;
  }).join("");
}


function printInvoice(invoiceId) {
  const invoice = AppState.invoices.find(item => item.id === invoiceId);
  if (!invoice) return;

  // Use the business details saved with this invoice.
  // Older invoices fall back to the current Business Settings.
  const seller = invoice.sellerBusiness || AppState.business || {};
  const sellerName = seller.name || "Your Business Name";
  const sellerAddress = seller.address || "";
  const sellerGSTIN = seller.gstin || "";
  const sellerPhone = seller.phone || "";
  const sellerEmail = seller.email || "";

  const money = getDocumentMoney(invoice);
  const rows = (invoice.lines || []).map(line => {
    const normalized = normalizeLineAmounts(line);
    return `<tr>
    <td data-label="Description">${escapeHTML(line.description)}</td>
    <td data-label="HSN/SAC">${escapeHTML(line.hsn || "—")}</td>
    <td class="number" data-label="Qty">${normalized.quantity}</td>
    <td class="number" data-label="Rate">${CurrencyManager.format(normalized.rate)}</td>
    <td class="number" data-label="GST">${normalized.gstRate}%</td>
    <td class="number" data-label="Taxable">${CurrencyManager.format(normalized.taxable)}</td>
    <td class="number" data-label="Tax">${CurrencyManager.format(normalized.tax)}</td>
    <td class="number" data-label="Total">${CurrencyManager.format(normalized.total)}</td>
  </tr>`;
  }).join("");

  const taxRows = money.intraState
    ? `<tr><td>CGST</td><td>${CurrencyManager.format(money.cgst)}</td></tr>
       <tr><td>SGST</td><td>${CurrencyManager.format(money.sgst)}</td></tr>`
    : `<tr><td>IGST</td><td>${CurrencyManager.format(money.igst)}</td></tr>`;
  const logoSrc = safeImageSrc(seller.logo);
  const qrSrc = safeImageSrc(seller.upiQr);

  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    alert("Your browser blocked the print window. Allow pop-ups for this site and try again.");
    return;
  }

  printWindow.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHTML(invoice.number)} - GST Tax Invoice</title>
<style>
  *{box-sizing:border-box}
  body{font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#17211d;background:#fff;margin:0;padding:28px}
  .invoice{max-width:1050px;margin:0 auto;border:1px solid #dce4df;padding:30px}
  .toolbar{max-width:1050px;margin:0 auto 16px;text-align:right}
  .toolbar button{background:#176b50;color:#fff;border:0;border-radius:6px;padding:11px 18px;font-size:14px;cursor:pointer}
  .topline{display:flex;justify-content:space-between;gap:24px;border-bottom:3px solid #176b50;padding-bottom:20px}
  .business-logo{display:block;max-width:135px;max-height:75px;object-fit:contain;margin:0 0 10px}\n  .seller h2{font-size:25px;margin:0 0 9px;color:#176b50}
  .seller p,.invoice-meta p,.party p{margin:5px 0;line-height:1.5;font-size:15px}
  .invoice-title{text-align:right;min-width:190px}
  .invoice-title h1{font-size:28px;margin:0 0 9px;letter-spacing:.5px}
  .invoice-title span{font-size:13px;color:#66736d}
  .meta-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:20px 0}
  .panel{border:1px solid #dce4df;border-radius:6px;padding:14px}
  .panel h3{font-size:13px;text-transform:uppercase;letter-spacing:.7px;color:#176b50;margin:0 0 10px}
  .panel strong{font-size:16px}
  .items{width:100%;border-collapse:collapse;margin-top:18px}
  .items th{background:#edf4f0;color:#244b3b;font-size:12px;text-transform:uppercase}
  .items th,.items td{border:1px solid #dce4df;padding:11px 9px;text-align:left;font-size:13.5px}
  .items .number{text-align:right;white-space:nowrap}
  .summary-wrap{display:flex;justify-content:flex-end;margin-top:18px}
  .summary{width:340px;border-collapse:collapse}
  .summary td{padding:10px 11px;border-bottom:1px solid #e2e8e4;font-size:15px}
  .summary td:last-child{text-align:right;white-space:nowrap}
  .summary .grand td{background:#edf4f0;color:#14563f;font-weight:bold;font-size:18px;border-top:2px solid #176b50}
  .notes{margin-top:22px;border-top:1px solid #dce4df;padding-top:14px;font-size:15px;line-height:1.6}\n  .payment-details{margin-top:18px;padding:13px 15px;border:1px solid #dce4df;border-radius:6px;font-size:14px;line-height:1.5}\n  .payment-details h3{margin:0 0 8px;color:#176b50;font-size:13px;text-transform:uppercase}\n  .payment-details p{margin:3px 0}
  .payment-qr{display:flex;align-items:center;justify-content:space-between;gap:24px;margin-top:16px;padding:14px 16px;background:#f8fbf9;border:1px solid #dce4df;border-radius:8px;break-inside:avoid}
  .payment-qr-copy{flex:1;min-width:0}
  .payment-qr-copy strong{display:block;font-size:15px;color:#14563f;margin-bottom:5px}
  .payment-qr-copy span{display:block;color:#66736d;font-size:13px}
  .payment-qr img{display:block;width:190px;height:190px;flex:0 0 190px;object-fit:contain;background:#fff;border:1px solid #cbd8d0;border-radius:8px;padding:8px}
  .footer{display:flex;justify-content:space-between;gap:24px;margin-top:55px;font-size:14px}
  .signature{width:220px;text-align:center;border-top:1px solid #64736b;padding-top:8px}
  .muted{color:#66736d}
  .items-scroll{max-width:100%}
  @media screen and (max-width:700px){html,body{max-width:100%;overflow-x:hidden}body{padding:8px}.invoice{padding:14px;max-width:100%}.toolbar{max-width:100%}.topline{display:block}.invoice-title{text-align:left;margin-top:18px;min-width:0}.meta-grid{grid-template-columns:1fr}.items-scroll{overflow:visible}.items{min-width:0;width:100%}.items thead{display:none}.items,.items tbody,.items tr,.items td{display:block;width:100%}.items tr{margin:10px 0;border:1px solid #dce4df;border-radius:8px;overflow:hidden}.items td{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;border:0;border-bottom:1px solid #eef2f0;padding:8px 10px;text-align:right;white-space:normal}.items td:last-child{border-bottom:0}.items td::before{content:attr(data-label);flex:0 0 auto;color:#244b3b;font-weight:700;text-align:left}.summary{width:100%}.payment-qr{flex-direction:column;align-items:flex-start}.payment-qr img{width:160px;height:160px;flex-basis:auto}.footer{flex-direction:column}.signature{width:100%}}
  @media print{body{padding:0}.toolbar{display:none}.invoice{border:0;padding:0;max-width:none}.items-scroll{overflow:visible}.items{display:table;min-width:0;width:100%}.items thead{display:table-header-group}.items tbody{display:table-row-group}.items tr{display:table-row;margin:0;border:0;border-radius:0}.items th,.items td{display:table-cell;width:auto;border:1px solid #dce4df;text-align:left}.items td::before{content:none}.items .number{text-align:right}@page{size:A4;margin:14mm}}
</style>
</head>
<body>
<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button></div>
<main class="invoice">
  <header class="topline">
    <section class="seller">
      ${logoSrc ? `<img class="business-logo" src="${escapeHTML(logoSrc)}" alt="Business logo">` : ""}
      <h2>${escapeHTML(sellerName)}</h2>
      ${sellerAddress ? `<p>${escapeHTML(sellerAddress).replace(/\n/g, "<br>")}</p>` : ""}
      ${sellerGSTIN ? `<p><strong>GSTIN:</strong> ${escapeHTML(sellerGSTIN)}</p>` : ""}
      ${sellerPhone ? `<p><strong>Phone:</strong> ${escapeHTML(sellerPhone)}</p>` : ""}
      ${sellerEmail ? `<p><strong>Email:</strong> ${escapeHTML(sellerEmail)}</p>` : ""}
      <p class="muted">${escapeHTML(invoice.sellerState || seller.state || "")}</p>
    </section>
    <section class="invoice-title">
      <h1>GST TAX INVOICE</h1>
      <span>ORIGINAL FOR RECIPIENT</span>
    </section>
  </header>

  <section class="meta-grid">
    <div class="panel invoice-meta">
      <h3>Invoice Details</h3>
      <p><strong>Invoice No:</strong> ${escapeHTML(invoice.number)}</p>
      <p><strong>Invoice Date:</strong> ${escapeHTML(invoice.date)}</p>
      <p><strong>Due Date:</strong> ${escapeHTML(invoice.dueDate || "—")}</p>
      <p><strong>Place of Supply:</strong> ${escapeHTML(invoice.buyerState || "—")}</p>
    </div>
    <div class="panel party">
      <h3>Bill To</h3>
      <p><strong>${escapeHTML(invoice.customerName)}</strong></p>
      ${invoice.customerAddress ? `<p>${escapeHTML(invoice.customerAddress).replace(/\n/g, "<br>")}</p>` : ""}
      <p><strong>GSTIN:</strong> ${escapeHTML(invoice.customerGSTIN || "—")}</p>
    </div>
  </section>

  <div class="items-scroll"><table class="items">
    <thead><tr><th>Description</th><th>HSN/SAC</th><th>Qty</th><th>Rate</th><th>GST</th><th>Taxable</th><th>Tax</th><th>Total</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>

  <div class="summary-wrap">
    <table class="summary">
      <tr><td>Taxable Amount</td><td>${CurrencyManager.format(money.taxable)}</td></tr>
      ${taxRows}
      <tr class="grand"><td>Grand Total</td><td>${CurrencyManager.format(money.total)}</td></tr>
    </table>
  </div>

  <section class="notes"><strong>Notes / Terms:</strong><br>${escapeHTML(invoice.notes || "—").replace(/\n/g, "<br>")}</section>
  ${(seller.bankAccountName || seller.bankName || seller.accountNumber || seller.ifsc || seller.upiId || qrSrc) ? `
  <section class="payment-details">
    <h3>Bank & Payment Details</h3>
    ${seller.bankAccountName ? `<p><strong>Account Holder:</strong> ${escapeHTML(seller.bankAccountName)}</p>` : ""}
    ${seller.bankName ? `<p><strong>Bank:</strong> ${escapeHTML(seller.bankName)}</p>` : ""}
    ${seller.accountNumber ? `<p><strong>Account Number:</strong> ${escapeHTML(seller.accountNumber)}</p>` : ""}
    ${seller.ifsc ? `<p><strong>IFSC:</strong> ${escapeHTML(seller.ifsc)}</p>` : ""}
    ${seller.upiId ? `<p><strong>UPI ID:</strong> ${escapeHTML(seller.upiId)}</p>` : ""}
    ${qrSrc ? `<div class="payment-qr"><div class="payment-qr-copy"><strong>Scan &amp; Pay</strong><span>Open any supported UPI app and scan this QR code to pay</span>${seller.upiId ? `<span><b>UPI ID:</b> ${escapeHTML(seller.upiId)}</span>` : ""}</div><img src="${escapeHTML(qrSrc)}" alt="Business UPI payment QR code"></div>` : ""}
  </section>` : ""}
  <footer class="footer">
    <div class="muted">Thank you for your business.</div>
    <div class="signature">Authorised Signature</div>
  </footer>
</main>
</body>
</html>`);
  printWindow.document.close();
}


/* TAX SETTINGS */

function renderTaxSettingsPage(container) {
  const settings = {
    gstRegistered: AppState.taxSettings?.gstRegistered !== false,
    registrationType: AppState.taxSettings?.registrationType === "Composition" ? "Composition" : "Regular",
    defaultGstRate: [0, 5, 12, 18, 28].includes(Number(AppState.taxSettings?.defaultGstRate))
      ? Number(AppState.taxSettings.defaultGstRate) : 18,
    requireHsn: AppState.taxSettings?.requireHsn === true
  };
  const business = AppState.business || {};
  const gstRates = [0, 5, 12, 18, 28];
  const rateOptions = gstRates.map(rate =>
    `<option value="${rate}" ${settings.defaultGstRate === rate ? "selected" : ""}>${rate}%</option>`
  ).join("");
  const registrationLabel = settings.gstRegistered ? "Registered" : "Not registered";
  const schemeLabel = settings.gstRegistered ? settings.registrationType : "Not applicable";

  container.innerHTML = `
    <div class="tax-settings-page">
      <div class="section-heading tax-page-title-row">
        <div>
          <span class="tax-settings-eyebrow">PREFERENCES / TAX</span>
          <h2>Tax Settings</h2>
          <p>Manage the GST information and defaults used when preparing new invoices and quotations.</p>
        </div>
        <span class="tax-local-status"><span></span> Stored locally in this browser</span>
      </div>

      <div class="tax-settings-notice" role="note">
        <strong>Important tax information</strong>
        <p>These settings help prefill documents and apply basic calculations. They do not verify GST registration, determine the legally correct rate or HSN/SAC, or check place-of-supply and filing obligations. Confirm the treatment of each transaction with a qualified tax professional. Changes apply to new documents and do not rewrite saved invoices or quotations.</p>
      </div>

      <div class="tax-overview-grid" aria-label="Current tax profile">
        <article class="tax-overview-card">
          <span>GST registration</span>
          <strong>${escapeHTML(registrationLabel)}</strong>
          <small>${settings.gstRegistered ? `Scheme: ${escapeHTML(schemeLabel)}` : "Registration status recorded in this app"}</small>
        </article>
        <article class="tax-overview-card">
          <span>Default GST rate</span>
          <strong>${settings.defaultGstRate}%</strong>
          <small>Prefilled on newly added invoice and quotation items</small>
        </article>
        <article class="tax-overview-card">
          <span>HSN / SAC codes</span>
          <strong>${settings.requireHsn ? "Required" : "Optional"}</strong>
          <small>${settings.requireHsn ? "Every line needs a code before saving" : "Can be entered when applicable"}</small>
        </article>
      </div>

      <form id="taxSettingsForm" class="tax-settings-form">
        <section class="tax-settings-card">
          <div class="tax-card-heading">
            <span class="tax-card-icon">₹</span>
            <div><h3>GST Registration</h3><p>Record the registration details that apply to your business.</p></div>
          </div>
          <div class="tax-settings-grid">
            <label class="tax-setting-field" for="taxGstRegistered">
              <span>GST registration status</span>
              <select id="taxGstRegistered">
                <option value="true" ${settings.gstRegistered ? "selected" : ""}>Registered</option>
                <option value="false" ${!settings.gstRegistered ? "selected" : ""}>Not registered</option>
              </select>
              <small>This is a record you maintain. The app does not verify your registration.</small>
            </label>
            <label class="tax-setting-field" for="taxRegistrationType">
              <span>Registration scheme</span>
              <select id="taxRegistrationType">
                <option value="Regular" ${settings.registrationType === "Regular" ? "selected" : ""}>Regular</option>
                <option value="Composition" ${settings.registrationType === "Composition" ? "selected" : ""}>Composition</option>
              </select>
              <small>Select the scheme shown on your GST registration, if registered.</small>
            </label>
            <div class="tax-setting-info">
              <span>Business GSTIN</span>
              <strong>${escapeHTML(business.gstin || "Not added")}</strong>
              <small>GSTIN is managed in Business Settings, where it is checked for structure, state code and check digit.</small>
            </div>
            <div class="tax-setting-info">
              <span>Business state</span>
              <strong>${escapeHTML(business.state || "Not selected")}</strong>
              <small>The business state is maintained in Business Settings and selected on each document.</small>
            </div>
          </div>
          <div class="tax-inline-warning" id="taxRegistrationWarning" role="status" hidden></div>
          <div class="tax-card-inline-actions">
            <button type="button" class="secondary-button" id="openBusinessSettings">Update business details</button>
          </div>
        </section>

        <section class="tax-settings-card">
          <div class="tax-card-heading">
            <span class="tax-card-icon">%</span>
            <div><h3>GST Defaults</h3><p>Choose the starting values for new invoice and quotation line items.</p></div>
          </div>
          <div class="tax-settings-grid">
            <label class="tax-setting-field" for="taxDefaultGstRate">
              <span>Default GST rate</span>
              <select id="taxDefaultGstRate">${rateOptions}</select>
              <small>This is only a starting value. Review and change the rate for each item when required.</small>
            </label>
            <label class="tax-setting-field" for="taxRequireHsn">
              <span>HSN / SAC requirement</span>
              <select id="taxRequireHsn">
                <option value="false" ${!settings.requireHsn ? "selected" : ""}>Optional</option>
                <option value="true" ${settings.requireHsn ? "selected" : ""}>Required on every line</option>
              </select>
              <small>When required, the app prevents saving an invoice or quotation if any item line has no HSN/SAC code.</small>
            </label>
          </div>
          <div class="tax-rate-reference">
            <h4>GST rates available in this app</h4>
            <div class="tax-rate-chips">${gstRates.map(rate => `<span class="${settings.defaultGstRate === rate ? "is-default" : ""}">${rate}%${settings.defaultGstRate === rate ? " · Default" : ""}</span>`).join("")}</div>
            <p>The available choices in this app are 0%, 5%, 12%, 18% and 28%. This is not a complete legal rate schedule. Applicable rates and conditions depend on the specific goods or services and current rules.</p>
          </div>
        </section>

        <section class="tax-settings-card">
          <div class="tax-card-heading">
            <span class="tax-card-icon">⇄</span>
            <div><h3>How the app displays GST</h3><p>Basic state-based split used in the invoice and quotation calculations.</p></div>
          </div>
          <div class="tax-calculation-grid">
            <article>
              <span class="tax-calc-tag">Same selected state</span>
              <h4>CGST + SGST</h4>
              <p>The calculated line-item GST is split equally into Central GST and State GST.</p>
              <div class="tax-example">Example: 18% GST → 9% CGST + 9% SGST</div>
            </article>
            <article>
              <span class="tax-calc-tag">Different selected states</span>
              <h4>IGST</h4>
              <p>The calculated line-item GST is displayed as Integrated GST.</p>
              <div class="tax-example">Example: 18% GST → 18% IGST</div>
            </article>
          </div>
          <p class="tax-settings-footnote">The app compares the seller and customer states selected on the document. This is a simplified calculation and does not determine place of supply, exemptions, exports, reverse charge, special schemes or other exceptions.</p>
        </section>

        <section class="tax-settings-card tax-settings-guidance">
          <div class="tax-card-heading">
            <span class="tax-card-icon">✓</span>
            <div><h3>Before issuing a document</h3><p>A quick review helps reduce avoidable errors.</p></div>
          </div>
          <ul class="tax-checklist">
            <li>Confirm the business GSTIN and registration details in Business Settings.</li>
            <li>Check the customer's details and the correct customer state.</li>
            <li>Verify the HSN/SAC code and applicable GST rate for every item.</li>
            <li>Review the tax split, taxable value and final total before saving or printing.</li>
          </ul>
        </section>

        <div class="tax-settings-actions">
          <button type="submit" class="primary-button">Save Tax Settings</button>
          <button type="button" class="secondary-button" id="resetTaxSettings">Reset Defaults</button>
          <span class="tax-save-hint">Your settings are saved only in this browser.</span>
        </div>
      </form>
    </div>`;

  const registered = document.getElementById("taxGstRegistered");
  const scheme = document.getElementById("taxRegistrationType");
  const warning = document.getElementById("taxRegistrationWarning");

  function updateRegistrationNotice() {
    const isRegistered = registered.value === "true";
    const isComposition = isRegistered && scheme.value === "Composition";
    scheme.disabled = !isRegistered;
    warning.hidden = !isComposition && isRegistered;
    if (!isRegistered) {
      warning.hidden = false;
      warning.textContent = "You have marked this business as not registered. New invoices and quotations will not add GST. Saved documents keep the tax amounts already recorded.";
      warning.classList.add("tax-warning-neutral");
    } else if (isComposition) {
      warning.hidden = false;
      warning.textContent = "Composition taxpayers generally cannot collect GST on invoices. New invoices and quotations will not add GST. Saved documents keep the tax amounts already recorded. Verify your obligations before using this for a transaction.";
      warning.classList.remove("tax-warning-neutral");
    } else {
      warning.hidden = true;
      warning.textContent = "";
      warning.classList.remove("tax-warning-neutral");
    }
  }

  registered.addEventListener("change", updateRegistrationNotice);
  scheme.addEventListener("change", updateRegistrationNotice);
  updateRegistrationNotice();

  document.getElementById("openBusinessSettings").addEventListener("click", () => showPage("Business Settings"));

  document.getElementById("taxSettingsForm").addEventListener("submit", event => {
    event.preventDefault();
    const defaultGstRate = Number(document.getElementById("taxDefaultGstRate").value);
    if (![0, 5, 12, 18, 28].includes(defaultGstRate)) {
      alert("Please select one of the available GST rates.");
      return;
    }
    AppState.taxSettings = {
      gstRegistered: registered.value === "true",
      registrationType: registered.value === "true" ? scheme.value : "Regular",
      defaultGstRate,
      requireHsn: document.getElementById("taxRequireHsn").value === "true"
    };
    saveApplicationData();
    alert("Tax settings saved. The default rate and HSN/SAC requirement will apply to new invoices and quotations. Existing documents are unchanged.");
    renderTaxSettingsPage(container);
  });

  document.getElementById("resetTaxSettings").addEventListener("click", () => {
    if (!confirm("Reset Tax Settings to the defaults: Registered, Regular scheme, 18% default GST and optional HSN/SAC? Existing invoices and quotations will not be changed.")) return;
    AppState.taxSettings = { gstRegistered: true, registrationType: "Regular", defaultGstRate: 18, requireHsn: false };
    saveApplicationData();
    renderTaxSettingsPage(container);
    alert("Tax settings have been reset to the defaults.");
  });
}
/* BUSINESS SETTINGS */

let pendingBusinessLogo = null;
let pendingUpiQr = null;

function currentLogoValue() {
  return pendingBusinessLogo === null ? (AppState.business.logo || "") : pendingBusinessLogo;
}

function currentQrValue() {
  return pendingUpiQr === null ? (AppState.business.upiQr || "") : pendingUpiQr;
}

function renderBusinessSettings(container) {
  pendingBusinessLogo = null;
  pendingUpiQr = null;
  const business = AppState.business || {};
  const logoSrc = safeImageSrc(business.logo);
  const qrSrc = safeImageSrc(business.upiQr);
  const states = INDIAN_STATES.map(state =>
    `<option value="${escapeHTML(state)}" ${business.state === state ? "selected" : ""}>${escapeHTML(state)}</option>`
  ).join("");

  container.innerHTML = `
    <div class="business-settings-page">
      <div class="section-heading business-settings-heading">
        <div>
          <h2>Business Settings</h2>
          <p>Set up the business information, branding and payment details shown on your invoices.</p>
        </div>
        <span class="settings-local-note">🔒 Saved in this browser</span>
      </div>

      <form id="businessSettingsForm" class="business-settings-form">
        <section class="settings-card">
          <div class="settings-card-heading">
            <span class="settings-step">01</span>
            <div><h3>Business Information</h3><p>Your official business details and contact information</p></div>
          </div>
          <div class="settings-fields-grid">
            <div class="settings-field"><label for="businessName">Business / Legal Name <span class="required-mark">*</span></label><input id="businessName" maxlength="120" required value="${escapeHTML(business.name || "")}" placeholder="Your business name"></div>
            <div class="settings-field"><label for="businessGSTIN">GSTIN</label><input id="businessGSTIN" maxlength="15" value="${escapeHTML(business.gstin || "")}" placeholder="15-character GSTIN"></div>
            <div class="settings-field"><label for="businessPhone">Phone</label><input id="businessPhone" maxlength="20" value="${escapeHTML(business.phone || "")}" placeholder="Business phone"></div>
            <div class="settings-field"><label for="businessEmail">Email</label><input id="businessEmail" type="email" maxlength="120" value="${escapeHTML(business.email || "")}" placeholder="Business email"></div>
            <div class="settings-field"><label for="businessState">Business State <span class="required-mark">*</span></label><select id="businessState" required><option value="">Select state</option>${states}</select></div>
            <div class="settings-field settings-field-wide"><label for="businessAddress">Business Address</label><textarea id="businessAddress" rows="3" maxlength="500" placeholder="Enter your complete business address">${escapeHTML(business.address || "")}</textarea></div>
          </div>
        </section>

        <section class="settings-card">
          <div class="settings-card-heading">
            <span class="settings-step">02</span>
            <div><h3>Business Branding</h3><p>Add your logo to give every invoice a consistent identity</p></div>
          </div>
          <div class="settings-upload-layout">
            <div class="settings-upload-copy">
              <label for="businessLogo">Business Logo</label>
              <p>Upload a PNG, JPG or WebP image. Maximum file size: 300 KB.</p>
              <input id="businessLogo" class="settings-file-input" type="file" accept="image/png,image/jpeg,image/webp">
            </div>
            <div class="settings-preview-panel" id="businessLogoPreview">
              ${logoSrc ? `<img src="${escapeHTML(logoSrc)}" alt="Business logo preview" class="business-logo-preview">` : `<span class="settings-empty-preview">No logo uploaded yet</span>`}
            </div>
          </div>
          <button type="button" id="removeBusinessLogoBtn" class="settings-remove-button">Remove logo</button>
        </section>

        <section class="settings-card">
          <div class="settings-card-heading">
            <span class="settings-step">03</span>
            <div><h3>Bank &amp; Payment Details</h3><p>Help customers identify where and how to make payments</p></div>
          </div>
          <div class="settings-fields-grid">
            <div class="settings-field"><label for="bankAccountName">Account Holder Name</label><input id="bankAccountName" maxlength="120" value="${escapeHTML(business.bankAccountName || "")}" placeholder="Name on bank account"></div>
            <div class="settings-field"><label for="bankName">Bank Name</label><input id="bankName" maxlength="120" value="${escapeHTML(business.bankName || "")}" placeholder="Bank name"></div>
            <div class="settings-field"><label for="accountNumber">Account Number</label><input id="accountNumber" maxlength="40" value="${escapeHTML(business.accountNumber || "")}" placeholder="Bank account number"></div>
            <div class="settings-field"><label for="ifsc">IFSC Code</label><input id="ifsc" maxlength="11" value="${escapeHTML(business.ifsc || "")}" placeholder="11-character IFSC"></div>
            <div class="settings-field settings-field-wide"><label for="upiId">UPI ID</label><input id="upiId" maxlength="100" value="${escapeHTML(business.upiId || "")}" placeholder="name@bank"></div>
          </div>

          <div class="settings-qr-upload">
            <div class="settings-upload-copy">
              <label for="upiQrImage">UPI Payment QR Code</label>
              <p>Upload the QR image provided by your bank or UPI app (PNG, JPG or WebP; maximum 300 KB).</p>
              <input id="upiQrImage" class="settings-file-input" type="file" accept="image/png,image/jpeg,image/webp">
            </div>
            <div class="settings-preview-panel settings-qr-preview-panel" id="upiQrPreview">
              ${qrSrc ? `<img src="${escapeHTML(qrSrc)}" alt="UPI payment QR preview" class="business-qr-preview">` : `<span class="settings-empty-preview">No payment QR uploaded yet</span>`}
            </div>
          </div>
          <button type="button" id="removeUpiQrBtn" class="settings-remove-button">Remove UPI QR</button>
        </section>

        <div class="settings-save-bar">
          <p>Your changes are stored locally in this browser.</p>
          <button type="submit" class="primary-button">Save Business Details</button>
        </div>
      </form>
    </div>`;

  const logoInput = document.getElementById("businessLogo");
  const logoPreview = document.getElementById("businessLogoPreview");

  logoInput.addEventListener("change", () => {
    const file = logoInput.files && logoInput.files[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      alert("Please choose a PNG, JPG or WebP image.");
      logoInput.value = "";
      return;
    }
    if (file.size > 300 * 1024) {
      alert("Please choose a logo smaller than 300 KB.");
      logoInput.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      pendingBusinessLogo = String(reader.result || "");
      const previewSrc = safeImageSrc(pendingBusinessLogo);
      logoPreview.innerHTML = previewSrc
        ? `<img src="${escapeHTML(previewSrc)}" alt="Business logo preview" class="business-logo-preview">`
        : `<span class="settings-empty-preview">No logo uploaded yet</span>`;
    };
    reader.onerror = () => alert("The logo could not be read. Please try another image.");
    reader.readAsDataURL(file);
  });

  document.getElementById("removeBusinessLogoBtn").addEventListener("click", () => {
    pendingBusinessLogo = "";
    logoInput.value = "";
    logoPreview.innerHTML = `<span class="settings-empty-preview">No logo uploaded yet</span>`;
  });

  const qrInput = document.getElementById("upiQrImage");
  const qrPreview = document.getElementById("upiQrPreview");
  qrInput.addEventListener("change", () => {
    const file = qrInput.files && qrInput.files[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      alert("Please choose a PNG, JPG or WebP QR image.");
      qrInput.value = "";
      return;
    }
    if (file.size > 300 * 1024) {
      alert("Please choose a QR image smaller than 300 KB.");
      qrInput.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      pendingUpiQr = String(reader.result || "");
      const previewSrc = safeImageSrc(pendingUpiQr);
      qrPreview.innerHTML = previewSrc
        ? `<img src="${escapeHTML(previewSrc)}" alt="UPI payment QR preview" class="business-qr-preview">`
        : `<span class="settings-empty-preview">No payment QR uploaded yet</span>`;
    };
    reader.onerror = () => alert("The QR image could not be read. Please try another image.");
    reader.readAsDataURL(file);
  });

  document.getElementById("removeUpiQrBtn").addEventListener("click", () => {
    pendingUpiQr = "";
    qrInput.value = "";
    qrPreview.innerHTML = `<span class="settings-empty-preview">No payment QR uploaded yet</span>`;
  });

  document.getElementById("businessSettingsForm").addEventListener("submit", event => {
    event.preventDefault();
    const gstin = document.getElementById("businessGSTIN").value.trim().toUpperCase();
    const businessState = document.getElementById("businessState").value;
    if (gstin) {
      const gstinCheck = validateGstin(gstin);
      const gstinUnchanged = String(AppState.business.gstin || "").toUpperCase() === gstin;
      if (!gstinCheck.ok && !gstinUnchanged) {
        alert(gstinCheck.message);
        return;
      }
      const mismatch = gstinStateMismatch(gstin, businessState);
      if (mismatch && !confirm(`${mismatch}\n\nSave these business details anyway?`)) return;
    }
    AppState.business = {
      ...AppState.business,
      name: document.getElementById("businessName").value.trim(),
      gstin,
      phone: document.getElementById("businessPhone").value.trim(),
      email: document.getElementById("businessEmail").value.trim(),
      state: document.getElementById("businessState").value,
      address: document.getElementById("businessAddress").value.trim(),
      logo: currentLogoValue(),
      upiQr: currentQrValue(),
      bankAccountName: document.getElementById("bankAccountName").value.trim(),
      bankName: document.getElementById("bankName").value.trim(),
      accountNumber: document.getElementById("accountNumber").value.trim(),
      ifsc: document.getElementById("ifsc").value.trim().toUpperCase(),
      upiId: document.getElementById("upiId").value.trim()
    };
    saveApplicationData();
    pendingBusinessLogo = null;
    pendingUpiQr = null;
    alert("Business, logo and payment details saved in this browser.");
  });
}

/* HELP & SUPPORT CENTRE */

function renderHelpSupportPage(container) {
  const helpTopics = [
    {
        "category": "Getting started",
        "icon": "🚀",
        "title": "What should I set up first?",
        "answer": "Open Business Settings and enter your business name and state. Add contact details and any branding or payment details you want to show on invoices. Next, add your customers, then create an invoice. Check the saved invoice and its print preview before using it for a real transaction."
    },
    {
        "category": "Getting started",
        "icon": "🏢",
        "title": "Where do I enter my business information?",
        "answer": "Open Business Settings from the sidebar. Enter your business or legal name and select your business state. You can also add your GSTIN, phone number, email address and business address. A GSTIN is checked for structure, state code and check digit, and the app warns if its state code does not match the selected business state. Select Save Business Details when you are finished."
    },
    {
        "category": "Getting started",
        "icon": "🧭",
        "title": "What is the recommended workflow?",
        "answer": "A simple workflow is: set up your business details, add customers, create and save invoices, record payments as they arrive, record business expenses, and review Reports. Keep your original bills and other supporting documents separately."
    },
    {
        "category": "Getting started",
        "icon": "💾",
        "title": "Does the app need an account or subscription?",
        "answer": "Open Invoice Studio is designed to work in your browser without a mandatory account or subscription. Your records are saved locally in the browser on the device you use."
    },
    {
        "category": "Getting started",
        "icon": "◐",
        "title": "How do I switch between light and dark mode?",
        "answer": "Use the Light, Dark or System control in the top bar. System follows your device setting. Your choice is saved in this browser and does not change invoices, quotations, receipts or printed reports, which stay on a light page."
    },
    {
        "category": "Invoices",
        "icon": "🧾",
        "title": "How do I create an invoice?",
        "answer": "Choose Create Invoice in the sidebar. Enter the invoice number and dates, select a saved customer, choose your business state and the customer's state, add the items or services, review the totals, then select Save Invoice. If Tax Settings mark the business as not registered or on the composition scheme, a new invoice does not add GST."
    },
    {
        "category": "Invoices",
        "icon": "👥",
        "title": "Why must I add a customer before creating an invoice?",
        "answer": "The invoice form uses your saved customer list. If you have not added a customer yet, open Customers, add and save the customer, then return to Create Invoice and select them."
    },
    {
        "category": "Invoices",
        "icon": "➕",
        "title": "How do I add more than one item to an invoice?",
        "answer": "In the Items / Services table, select + Add Item for each additional line. Enter a description, optional HSN/SAC, quantity, rate and GST rate for each line. Use the remove control on a line if you need to remove it. Review the totals before saving."
    },
    {
        "category": "Invoices",
        "icon": "🔢",
        "title": "Can I change the invoice number?",
        "answer": "The form fills an invoice number automatically, but the number field can be reviewed and edited before saving. Each saved invoice number must be unique; the app will reject a number that already exists."
    },
    {
        "category": "Invoices",
        "icon": "📅",
        "title": "What are the invoice date and due date for?",
        "answer": "Invoice Date records the date of the invoice. Due Date is optional and cannot be earlier than the invoice date. Invoice dates are also used in the Reports date filter."
    },
    {
        "category": "Invoices",
        "icon": "🔎",
        "title": "How do I find an existing invoice?",
        "answer": "Open Invoices. Use the search box to search by invoice number or customer name. Use the status filter to show all invoices, paid invoices, unpaid invoices or partially paid invoices."
    },
    {
        "category": "Invoices",
        "icon": "🖨️",
        "title": "How do I print an invoice or save it as a PDF?",
        "answer": "Open Invoices and choose View / Print for the required invoice. In the browser print window, choose your printer or Save as PDF. Review the preview, page layout and business/customer details before printing or sharing."
    },
    {
        "category": "Invoices",
        "icon": "✏️",
        "title": "Can I edit or delete an invoice?",
        "answer": "Open Invoices and use Edit to change a saved invoice, or Delete to remove it after confirmation. If payments have already been recorded, the invoice total cannot be reduced below the amount received. Keep a separate record of issued invoices."
    },
    {
        "category": "GST & tax",
        "icon": "🧮",
        "title": "Which GST rates can I select on an invoice?",
        "answer": "The current invoice form offers 0%, 5%, 12%, 18% and 28% for each item. Select the rate that applies to the specific goods or services after checking the correct tax classification."
    },
    {
        "category": "GST & tax",
        "icon": "🏷️",
        "title": "What is HSN/SAC?",
        "answer": "HSN/SAC is the classification code field shown for each invoice line. You can enter the applicable code for the item or service. The field is optional in the current form; confirm the correct code and any legal requirements before issuing an invoice."
    },
    {
        "category": "GST & tax",
        "icon": "➗",
        "title": "How does the app split GST?",
        "answer": "The calculation compares the seller state and buyer state selected on the invoice. If the two selected states match, tax is shown as CGST and SGST. If they differ, tax is shown as IGST. Amounts are rounded to paise so the tax split and grand total add up. If Tax Settings mark the business as not registered or on the composition scheme, new invoices and quotations do not add GST. Saved documents keep the tax amounts already recorded."
    },
    {
        "category": "GST & tax",
        "icon": "⚠️",
        "title": "Why is the GST type not showing yet?",
        "answer": "Select both Your Business State and Customer State in the invoice form. The app needs both selections to determine whether to display the tax as CGST plus SGST or as IGST."
    },
    {
        "category": "GST & tax",
        "icon": "🪪",
        "title": "How does the app check a GSTIN?",
        "answer": "When you save a customer or business GSTIN, the app checks that it has 15 characters, a known state code, a PAN-style pattern and a valid check digit. It also warns if the GSTIN state does not match the state selected on the document or in Business Settings. This is not a GST portal verification. Older saved GSTINs still load, and an unchanged older value is not blocked when you edit other details."
    },
    {
        "category": "GST & tax",
        "icon": "🧾",
        "title": "Why should I verify the GST before issuing an invoice?",
        "answer": "The app calculates amounts using the values entered, but it cannot determine every legal tax treatment or place-of-supply rule for your transaction. Check the customer details, state selections, item classification and applicable rate before issuing the invoice."
    },
    {
        "category": "Customers",
        "icon": "👤",
        "title": "How do I add a customer?",
        "answer": "Open Customers and select Add Customer. Enter the customer's details in the form and save. If you enter a GSTIN, the app checks its structure, state code and check digit. A GSTIN already used by another customer is not allowed. A matching name or phone shows a warning, and you can still save."
    },
    {
        "category": "Customers",
        "icon": "✏️",
        "title": "How do I update a customer's details?",
        "answer": "Find the customer in Customers and select Edit in that row. Update the required fields and save the form. Check the list afterwards to confirm the changes."
    },
    {
        "category": "Customers",
        "icon": "🔍",
        "title": "How do I search for a customer?",
        "answer": "Use the search field on the Customers page. The current search checks customer name, phone, email and tax ID. Clear the search text to see the full list again."
    },
    {
        "category": "Customers",
        "icon": "🗑️",
        "title": "What happens if I delete a customer?",
        "answer": "The app asks you to confirm before deleting a customer. Deleting the customer record does not delete invoices that were already created for that customer. Keep your customer information accurate before creating new invoices."
    },
    {
        "category": "Customers",
        "icon": "🧾",
        "title": "What is the difference between an individual and a business customer?",
        "answer": "The customer form includes a customer type. Choose the type that accurately describes the customer and enter the available contact and tax details. Review the saved details before selecting the customer on an invoice."
    },
    {
        "category": "Payments",
        "icon": "💳",
        "title": "How do I record a payment?",
        "answer": "Open Payments. Select the invoice, enter the payment date, amount and payment method, and add a transaction reference or notes if useful. Save the payment. The app updates the amount received and the invoice's remaining balance."
    },
    {
        "category": "Payments",
        "icon": "➗",
        "title": "Can I record a part payment?",
        "answer": "Yes. Enter the amount actually received, even if it is less than the invoice balance. The app adds the payment to the invoice and shows the remaining balance. Record each later instalment as a separate payment."
    },
    {
        "category": "Payments",
        "icon": "⛔",
        "title": "Why won't the app accept my payment amount?",
        "answer": "The payment amount must be greater than zero and cannot exceed the invoice's current outstanding balance. Check that you selected the correct invoice and entered the amount received, not the full invoice total if part has already been paid."
    },
    {
        "category": "Payments",
        "icon": "🧾",
        "title": "How do I print a payment receipt?",
        "answer": "Open Payments and find the transaction in Payment History. Select View / Print in its row. From the browser print window, print the receipt or save it as a PDF."
    },
    {
        "category": "Payments",
        "icon": "🔖",
        "title": "What is the payment reference field for?",
        "answer": "Use the reference field to record a transaction ID or other identifier supplied by your bank or payment provider. It is optional, but it can help you match the app's record with your bank statement."
    },
    {
        "category": "Payments",
        "icon": "📊",
        "title": "How does an invoice become paid or partially paid?",
        "answer": "The app compares the total amount recorded as received against the invoice total. A zero balance is shown as Paid, a positive payment with a remaining balance is Partially Paid, and no payment is Unpaid."
    },
    {
        "category": "Expenses & reports",
        "icon": "💼",
        "title": "How do I record a business expense?",
        "answer": "Open Expenses. Enter the date, category, amount and payment method. You can also add the vendor or recipient, a reference ID and a description. Select Save Expense to add it to the expense history."
    },
    {
        "category": "Expenses & reports",
        "icon": "🗂️",
        "title": "Which expense categories are available?",
        "answer": "The current list includes Office Supplies, Rent, Utilities, Travel, Food & Refreshments, Marketing, Salary & Wages, Transport, Repairs & Maintenance, Professional Fees, Taxes & Fees and Other. Choose the closest category for the expense."
    },
    {
        "category": "Expenses & reports",
        "icon": "🗑️",
        "title": "Can I delete an expense?",
        "answer": "Use the Delete action in the expense history. The app asks for confirmation before removing the selected expense. Deletion cannot be undone from the page, so check the record before confirming."
    },
    {
        "category": "Expenses & reports",
        "icon": "📈",
        "title": "What information is shown in Reports?",
        "answer": "Reports include sales invoiced, payments received, outstanding balances on invoices in the selected period, expenses recorded and net cash flow. They also show monthly summaries, expenses by category and invoice payment status."
    },
    {
        "category": "Expenses & reports",
        "icon": "📅",
        "title": "How do the Reports date filters work?",
        "answer": "Choose a From date and To date, then select Apply Filter. Sales are grouped by invoice date, collections by actual payment date and spending by expense date. If an older invoice has a received amount but no payment date, that amount is included in collections and grouped by the invoice date. Select All Dates to clear the date limits. The From date cannot be later than the To date."
    },
    {
        "category": "Expenses & reports",
        "icon": "⬇️",
        "title": "How do I export my report?",
        "answer": "Open Reports and apply the date range you want. Select Export CSV to download a spreadsheet-compatible CSV file containing invoice, payment and expense rows for that filtered period. You can open the file in spreadsheet software."
    },
    {
        "category": "Expenses & reports",
        "icon": "🖨️",
        "title": "Can I print a business report?",
        "answer": "Open Reports, choose the date range and select Apply Filter. Then select Print Report and use your browser's print options to print or save the report as a PDF."
    },
    {
        "category": "Business settings",
        "icon": "🏷️",
        "title": "What business details appear on invoices?",
        "answer": "Business Settings stores the business name, GSTIN, phone, email, state and address. A GSTIN saved here is checked for structure, state code and check digit. The app uses the saved business details when preparing invoices. Previously saved invoices retain the seller details captured when they were created."
    },
    {
        "category": "Business settings",
        "icon": "🖼️",
        "title": "How do I upload my business logo?",
        "answer": "In Business Settings, use the Business Logo upload control. Choose a PNG, JPG or WebP image smaller than 300 KB. Check the preview, then select Save Business Details. You can remove the logo using Remove logo."
    },
    {
        "category": "Business settings",
        "icon": "🏦",
        "title": "How do I add bank details and a UPI ID?",
        "answer": "Open Business Settings and enter the account holder name, bank name, account number, IFSC and/or UPI ID in Bank & Payment Details. Save Business Details after making changes. Only enter details you intend to show to customers."
    },
    {
        "category": "Business settings",
        "icon": "📱",
        "title": "How do I add my UPI QR code?",
        "answer": "Upload the correct QR image from your bank or UPI app in Business Settings. The accepted formats are PNG, JPG and WebP, with a maximum size of 300 KB. Check the preview and save your business details. The uploaded image is a static QR image; the app does not verify payments."
    },
    {
        "category": "Products & Services",
        "icon": "📦",
        "title": "Can I manage a saved product or service catalogue?",
        "answer": "Open Products & Services and choose Add Product / Service. Enter its name, optional SKU, category, HSN/SAC, unit, rate and GST rate, then save it. Active catalogue items can be selected in the invoice item row to fill in the description, HSN/SAC, rate and GST rate."
    },
    {
        "category": "Quotations",
        "icon": "📄",
        "title": "Can I create and manage quotations?",
        "answer": "Open Quotations and choose Create Quotation. Add the customer, states, items and validity date, then save. If Tax Settings mark the business as not registered or on the composition scheme, a new quotation does not add GST. Mark a quotation as Accepted before converting it into an invoice. After conversion, the quotation can no longer be edited, so it stays the same as the invoice. Use Open invoice on that quotation to review the invoice."
    },
    {
        "category": "Data & privacy",
        "icon": "🔒",
        "title": "Where is my business data stored?",
        "answer": "Open Invoice Studio stores its records in your browser's local storage on the device and browser you use. The app does not require a mandatory account or subscription. Data stored in one browser does not automatically appear on another device or browser."
    },
    {
        "category": "Data & privacy",
        "icon": "⚠️",
        "title": "Will my data remain if I clear browser data or change devices?",
        "answer": "Not necessarily. Clearing site data, using a different browser profile, uninstalling or resetting the browser, or losing the device can remove locally stored records. Do not clear browser data unless you understand the consequences. Keep separate copies of important invoices, receipts and business records."
    },
    {
        "category": "Data & privacy",
        "icon": "🗂️",
        "title": "Does the app automatically back up my records online?",
        "answer": "The app does not back up data to the cloud automatically. You can manually export a full JSON backup from Help & Support → Data Backup & Restore and later import that file in the same app. Keep the backup file somewhere safe, preferably separate from the device. Print or save important invoices and receipts separately as well."
    },
    {
        "category": "Data & privacy",
        "icon": "🖼️",
        "title": "Why is my uploaded logo or UPI QR not appearing?",
        "answer": "Use PNG, JPG or WebP images smaller than 300 KB. After selecting an image, check its preview and save Business Details. If it still does not appear, refresh the page and check that you are using the same browser profile where the data was saved."
    },
    {
        "category": "Troubleshooting",
        "icon": "🔄",
        "title": "I saved something but cannot see the change. What should I do?",
        "answer": "Check whether the save action completed and whether you are using the same device and browser profile. Refresh the page once. If the problem continues, avoid clearing site data because that may erase locally stored business records."
    },
    {
        "category": "Troubleshooting",
        "icon": "🧮",
        "title": "Why does my invoice total look incorrect?",
        "answer": "Review each item's description, quantity, rate and GST rate. Check both state selections and confirm that the correct customer is selected. If the business is marked not registered or composition, new documents do not add GST. Compare the taxable amount and tax split with your own calculation before saving or issuing the invoice."
    },
    {
        "category": "Troubleshooting",
        "icon": "🖨️",
        "title": "Why does the print window not open?",
        "answer": "Your browser may have blocked the new window. Allow pop-ups for your Open Invoice Studio site, then try View / Print again. You can also check the browser's pop-up notification near the address bar."
    },
    {
        "category": "Troubleshooting",
        "icon": "🔎",
        "title": "Why does search show no results?",
        "answer": "Check the spelling and try a shorter search term. In the invoice list, search checks invoice number and customer name. In Customers, search checks name, phone, email and tax ID. In Help & Support, search checks article titles, answers and topic names."
    }
];

  const categories = ["All topics", ...new Set(helpTopics.map(topic => topic.category))];

  container.innerHTML = `
    <section class="help-hero">
      <div class="help-hero-copy">
        <span class="help-eyebrow">OPEN INVOICE STUDIO SUPPORT CENTRE</span>
        <h2>How can we help your business?</h2>
        <p>Find quick answers and practical guidance for managing your invoices, customers and business records.</p>
        <label class="help-search-wrap" for="helpSearchInput">
          <span aria-hidden="true">⌕</span>
          <input id="helpSearchInput" type="search" placeholder="Search help articles" autocomplete="off">
        </label>
      </div>
      <div class="help-hero-art" aria-hidden="true"><span>?</span><i>✦</i><b>✓</b></div>
    </section>

    <section class="help-quick-grid" aria-label="Popular help topics">
      <button type="button" class="help-quick-card" data-help-category="Invoices"><span>🧾</span><strong>Invoices</strong><small>Create, print and manage invoices</small></button>
      <button type="button" class="help-quick-card" data-help-category="Payments"><span>💳</span><strong>Payments</strong><small>Record payments and receipts</small></button>
      <button type="button" class="help-quick-card" data-help-category="GST & tax"><span>🧮</span><strong>GST &amp; Tax</strong><small>Understand tax calculations</small></button>
      <button type="button" class="help-quick-card" data-help-category="Data & privacy"><span>🔒</span><strong>Data &amp; Privacy</strong><small>Understand local data storage</small></button>
    </section>

    <section class="data-backup-panel" aria-labelledby="dataBackupHeading">
      <div class="data-backup-heading">
        <div class="data-backup-icon" aria-hidden="true">↕</div>
        <div>
          <span class="help-eyebrow">DATA PROTECTION</span>
          <h3 id="dataBackupHeading">Data Backup &amp; Restore</h3>
          <p>Save a copy of your business records or restore them from a backup file.</p>
        </div>
      </div>
      <div class="data-backup-warning" role="note">
        <strong>Keep your backup somewhere safe.</strong>
        <span>Backups include customer, invoice, quotation, payment, expense, product, business and tax-setting data. Your logo and UPI QR image are included when saved in Business Settings. The backup file may contain confidential business and customer information.</span>
      </div>
      <div class="data-backup-summary" id="dataBackupSummary" aria-live="polite"></div>
      <div class="data-backup-actions">
        <button type="button" class="primary-button" id="exportDataBackup">↓ Export Backup</button>
        <button type="button" class="secondary-button" id="chooseDataBackup">↑ Restore from Backup</button>
        <input type="file" id="dataBackupFile" accept=".json,application/json" hidden>
      </div>
      <p class="data-backup-footnote">Export regularly, especially before clearing browser data or moving to another device. Restoring replaces the records currently stored in this browser with the contents of the selected backup.</p>
      <div class="data-backup-status" id="dataBackupStatus" role="status" aria-live="polite"></div>
    </section>

    <section class="help-articles-section">
      <div class="help-section-heading">
        <div><h3>Browse help articles</h3><p>Choose a topic or search for an answer.</p></div>
        <span class="help-article-count" id="helpArticleCount">${helpTopics.length} articles</span>
      </div>
      <div class="help-category-list" id="helpCategoryList">
        ${categories.map((category, index) => `<button type="button" class="help-category-chip${index === 0 ? " active" : ""}" data-help-filter="${escapeHTML(category)}">${escapeHTML(category)}</button>`).join("")}
      </div>
      <div class="help-article-list" id="helpArticleList" aria-live="polite">
        ${helpTopics.map((topic, index) => `
          <details class="help-article" data-help-topic="${escapeHTML(topic.category)}" data-help-search="${escapeHTML((topic.title + " " + topic.answer + " " + topic.category).toLowerCase())}">
            <summary><span class="help-article-icon">${topic.icon}</span><span class="help-article-title">${escapeHTML(topic.title)}</span><span class="help-article-chevron" aria-hidden="true">⌄</span></summary>
            <div class="help-article-answer"><p>${escapeHTML(topic.answer)}</p></div>
          </details>`).join("")}
      </div>
      <div class="help-no-results" id="helpNoResults" hidden><strong>No matching articles found</strong><p>Try another search term or select a different topic.</p></div>
    </section>

    <section class="help-notice">
      <span class="help-notice-icon">ⓘ</span>
      <div><strong>Important: Keep your business records safe</strong><p>Your information is stored in this browser. Export or separately retain important business documents and never rely on a single browser profile as your only record.</p></div>
    </section>

    <section class="help-feedback-panel">
      <div class="help-feedback-icon">✉</div>
      <div class="help-feedback-copy"><h3>Still need help?</h3><p>Send us a clear description of the issue or feature you would like to see. Include the page name and the steps that led to the problem. Do not include passwords, bank credentials or sensitive customer information.</p></div>
      <button type="button" class="help-feedback-button" id="copyHelpFeedback">Copy feedback template</button>
    </section>
  `;

  const backupKeys = ["currency", "invoices", "customers", "products", "expenses", "quotations", "business", "taxSettings"];
  const backupSummary = document.getElementById("dataBackupSummary");
  const backupStatus = document.getElementById("dataBackupStatus");
  const backupFileInput = document.getElementById("dataBackupFile");

  function getCurrentBackupData() {
    return {
      currency: AppState.currency,
      invoices: AppState.invoices,
      customers: AppState.customers,
      products: AppState.products,
      expenses: AppState.expenses,
      quotations: AppState.quotations,
      business: AppState.business,
      taxSettings: AppState.taxSettings
    };
  }

  function updateBackupSummary() {
    backupSummary.innerHTML = `
      <div><strong>${AppState.invoices.length}</strong><span>Invoices</span></div>
      <div><strong>${AppState.quotations.length}</strong><span>Quotations</span></div>
      <div><strong>${AppState.customers.length}</strong><span>Customers</span></div>
      <div><strong>${AppState.products.length}</strong><span>Products &amp; services</span></div>
      <div><strong>${AppState.expenses.length}</strong><span>Expenses</span></div>`;
  }

  updateBackupSummary();

  document.getElementById("exportDataBackup").addEventListener("click", () => {
    try {
      const backup = {
        format: "open-invoice-studio-backup",
        backupVersion: 1,
        app: APP_CONFIG.name,
        appVersion: APP_CONFIG.version,
        exportedAt: new Date().toISOString(),
        data: getCurrentBackupData()
      };
      const json = JSON.stringify(backup, null, 2);
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const date = todayISO();
      link.href = url;
      link.download = `open-invoice-studio-backup-${date}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      backupStatus.textContent = "Backup exported. Store the downloaded JSON file somewhere safe.";
      backupStatus.className = "data-backup-status is-success";
    } catch (error) {
      console.error("Backup export failed:", error);
      backupStatus.textContent = "The backup could not be exported. Please try again.";
      backupStatus.className = "data-backup-status is-error";
    }
  });

  document.getElementById("chooseDataBackup").addEventListener("click", () => {
    backupFileInput.click();
  });

  backupFileInput.addEventListener("change", async () => {
    const file = backupFileInput.files && backupFileInput.files[0];
    if (!file) return;
    backupStatus.textContent = "";
    backupStatus.className = "data-backup-status";

    if (file.size > 50 * 1024 * 1024) {
      backupStatus.textContent = "This file is larger than 50 MB and cannot be imported.";
      backupStatus.className = "data-backup-status is-error";
      backupFileInput.value = "";
      return;
    }

    try {
      let backup;
      try {
        backup = JSON.parse(await file.text());
      } catch (parseError) {
        throw new SyntaxError("invalid backup json");
      }
      const data = backup && backup.data;
      const validFormat = backup && backup.format === "open-invoice-studio-backup" && backup.backupVersion === 1;
      const validData = data &&
        typeof data.currency === "string" &&
        Array.isArray(data.invoices) &&
        Array.isArray(data.customers) &&
        Array.isArray(data.products) &&
        Array.isArray(data.expenses) &&
        Array.isArray(data.quotations) &&
        data.business && typeof data.business === "object" && !Array.isArray(data.business) &&
        data.taxSettings && typeof data.taxSettings === "object" && !Array.isArray(data.taxSettings);

      if (!validFormat || !validData) {
        throw new Error("This does not appear to be a valid Open Invoice Studio backup file.");
      }

      const recordCount = data.invoices.length + data.quotations.length + data.customers.length + data.products.length + data.expenses.length;
      const backupDate = backup.exportedAt ? new Date(backup.exportedAt) : null;
      const dateLabel = backupDate && !Number.isNaN(backupDate.getTime()) ? backupDate.toLocaleString() : "an unknown date";
      const approved = confirm(
        `Restore this Open Invoice Studio backup from ${dateLabel}?\n\n` +
        `${data.invoices.length} invoices, ${data.quotations.length} quotations, ${data.customers.length} customers, ${data.products.length} products/services and ${data.expenses.length} expenses will be imported.\n\n` +
        `This will REPLACE the ${recordCount ? "current records and settings" : "current settings"} in this browser. Export a backup of your current data first if you may need it. This action cannot be undone.`
      );
      if (!approved) {
        backupStatus.textContent = "Restore cancelled. Your current data has not been changed.";
        backupStatus.className = "data-backup-status";
        return;
      }

      const previousValues = {};
      backupKeys.forEach(key => {
        previousValues[key] = localStorage.getItem(APP_CONFIG.storagePrefix + key);
      });

      try {
        backupKeys.forEach(key => {
          localStorage.setItem(APP_CONFIG.storagePrefix + key, JSON.stringify(data[key]));
        });
      } catch (storageError) {
        backupKeys.forEach(key => {
          try { localStorage.removeItem(APP_CONFIG.storagePrefix + key); }
          catch (rollbackError) { console.error("Backup restore cleanup failed:", rollbackError); }
        });
        backupKeys.forEach(key => {
          try {
            if (previousValues[key] !== null) localStorage.setItem(APP_CONFIG.storagePrefix + key, previousValues[key]);
          } catch (rollbackError) {
            console.error("Backup restore rollback failed:", rollbackError);
          }
        });
        throw new Error("Your browser could not store this backup. No data was intentionally replaced. Check available browser storage space and try again.");
      }

      loadApplicationData();
      syncReceiptSequence();
      updateDashboard();
      backupStatus.textContent = "Backup restored successfully. Your business records have been updated in this browser.";
      backupStatus.className = "data-backup-status is-success";
      updateBackupSummary();
      alert("Backup restored successfully.");
    } catch (error) {
      console.error("Backup import failed:", error);
      backupStatus.textContent = friendlyBackupError(error);
      backupStatus.className = "data-backup-status is-error";
    } finally {
      backupFileInput.value = "";
    }
  });

  const searchInput = document.getElementById("helpSearchInput");
  const articleList = document.getElementById("helpArticleList");
  const noResults = document.getElementById("helpNoResults");
  const count = document.getElementById("helpArticleCount");
  let activeCategory = "All topics";

  function filterHelpArticles() {
    const query = searchInput.value
      .trim()
      .toLocaleLowerCase()
      .replace(/\s+/g, " ");

    let visibleCount = 0;

    articleList.querySelectorAll(".help-article").forEach(article => {
      const articleText = (
        article.dataset.helpSearch ||
        article.textContent ||
        ""
      ).toLocaleLowerCase().replace(/\s+/g, " ");

      const matchesCategory =
        activeCategory === "All topics" ||
        article.dataset.helpTopic === activeCategory;

      const matchesSearch = !query || articleText.includes(query);
      const visible = matchesCategory && matchesSearch;

      article.hidden = !visible;
      if (visible) visibleCount++;
    });

    count.textContent = `${visibleCount} article${visibleCount === 1 ? "" : "s"}`;
    noResults.hidden = visibleCount !== 0;
  }

  searchInput.addEventListener("input", () => {
    // Searching should include every topic, even if a topic filter was selected earlier.
    activeCategory = "All topics";
    document.querySelectorAll(".help-category-chip").forEach(chip => {
      chip.classList.toggle("active", chip.dataset.helpFilter === activeCategory);
    });
    filterHelpArticles();
  });

  document.getElementById("helpCategoryList").addEventListener("click", event => {
    const button = event.target.closest("button[data-help-filter]");
    if (!button) return;
    activeCategory = button.dataset.helpFilter;
    document.querySelectorAll(".help-category-chip").forEach(chip => {
      chip.classList.toggle("active", chip === button);
    });
    filterHelpArticles();
  });

  container.querySelectorAll("button[data-help-category]").forEach(button => {
    button.addEventListener("click", () => {
      activeCategory = button.dataset.helpCategory;
      document.querySelectorAll(".help-category-chip").forEach(chip => {
        chip.classList.toggle("active", chip.dataset.helpFilter === activeCategory);
      });
      searchInput.value = "";
      filterHelpArticles();
      document.querySelector(".help-articles-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  document.getElementById("copyHelpFeedback").addEventListener("click", async event => {
    const feedback = "Open Invoice Studio - Feedback / Bug Report\n\nPage or feature:\n\nWhat I was trying to do:\n\nSteps to reproduce the issue:\n1. \n2. \n3. \n\nWhat happened:\n\nWhat I expected:\n\nBrowser and device (optional):\n";
    const button = event.currentTarget;
    try {
      await navigator.clipboard.writeText(feedback);
      button.textContent = "Template copied!";
    } catch (error) {
      const temporary = document.createElement("textarea");
      temporary.value = feedback;
      temporary.setAttribute("readonly", "");
      temporary.style.position = "absolute";
      temporary.style.left = "-9999px";
      container.appendChild(temporary);
      temporary.select();
      const copied = document.execCommand("copy");
      temporary.remove();
      button.textContent = copied ? "Template copied!" : "Copy unavailable";
    }
    window.setTimeout(() => { button.textContent = "Copy feedback template"; }, 2200);
  });
}

/* THEME */

const THEME_STORAGE_KEY = "openInvoiceStudio_theme";
const THEME_PREFERENCES = ["light", "dark", "system"];

function readThemePreference() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return THEME_PREFERENCES.includes(saved) ? saved : "system";
  } catch (error) {
    return "system";
  }
}

function writeThemePreference(preference) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch (error) {
    // Theme still applies for this visit if storage is blocked.
  }
}

function systemPrefersDark() {
  return Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
}

function resolvedTheme(preference = readThemePreference()) {
  if (preference === "dark") return "dark";
  if (preference === "light") return "light";
  return systemPrefersDark() ? "dark" : "light";
}

function applyTheme(preference = readThemePreference()) {
  const theme = resolvedTheme(preference);
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.setAttribute("data-theme-preference", preference);
  root.style.colorScheme = theme === "dark" ? "dark" : "";
  document.querySelectorAll(".theme-choice").forEach(button => {
    const selected = button.dataset.themeChoice === preference;
    button.setAttribute("aria-checked", selected ? "true" : "false");
    button.tabIndex = selected ? 0 : -1;
  });
}

function initialiseTheme() {
  applyTheme();
  document.documentElement.classList.add("theme-ready");

  const group = document.querySelector(".theme-control");
  if (!group) return;

  group.addEventListener("click", event => {
    const button = event.target.closest("[data-theme-choice]");
    if (!button) return;
    const preference = button.dataset.themeChoice;
    writeThemePreference(preference);
    applyTheme(preference);
  });

  group.addEventListener("keydown", event => {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const buttons = Array.from(group.querySelectorAll("[data-theme-choice]"));
    const current = buttons.findIndex(button => button.getAttribute("aria-checked") === "true");
    let next = current < 0 ? 0 : current;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = buttons.length - 1;
    else if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (next + 1) % buttons.length;
    else next = (next - 1 + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next].focus();
    writeThemePreference(buttons[next].dataset.themeChoice);
    applyTheme(buttons[next].dataset.themeChoice);
  });

  const media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const onSystemChange = () => {
    if (readThemePreference() === "system") applyTheme("system");
  };
  if (media) {
    if (media.addEventListener) media.addEventListener("change", onSystemChange);
    else if (media.addListener) media.addListener(onSystemChange);
  }

  window.addEventListener("storage", event => {
    if (event.key === THEME_STORAGE_KEY) applyTheme();
  });
}

/* START APPLICATION */

function initialiseApplication() {
  initialiseTheme();
  loadApplicationData();
  syncReceiptSequence();
  initialiseSidebarNavigation();
  initialiseCustomerManagement();
  updateDashboard();
  applyMobileInputHints();
  enhanceResponsiveTables();
  console.log(`${APP_CONFIG.name} v${APP_CONFIG.version} initialised.`);
}

document.addEventListener("DOMContentLoaded", initialiseApplication);
