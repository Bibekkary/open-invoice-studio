
/* ==========================================
   OPEN INVOICE STUDIO
   Application Foundation
   ========================================== */

"use strict";

// Application configuration
const APP_CONFIG = {
  name: "Open Invoice Studio",
  version: "1.0.0",
  defaultCurrency: "INR",
  storagePrefix: "openInvoiceStudio_"
};

// Application state
const AppState = {
  currency: APP_CONFIG.defaultCurrency,
  invoices: [],
  customers: [],
  products: []
};

// Browser storage manager
const StorageManager = {

  save(key, data) {
    try {
      localStorage.setItem(
        APP_CONFIG.storagePrefix + key,
        JSON.stringify(data)
      );
      return true;
    } catch (error) {
      console.error("Unable to save data:", error);
      return false;
    }
  },

  load(key, fallback = null) {
    try {
      const savedData = localStorage.getItem(
        APP_CONFIG.storagePrefix + key
      );

      return savedData ? JSON.parse(savedData) : fallback;

    } catch (error) {
      console.error("Unable to load data:", error);
      return fallback;
    }
  },

  remove(key) {
    localStorage.removeItem(
      APP_CONFIG.storagePrefix + key
    );
  }
};

// Currency formatting
const CurrencyManager = {

  format(amount, currency = AppState.currency) {

    return new Intl.NumberFormat(
      undefined,
      {
        style: "currency",
        currency: currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }
    ).format(Number(amount) || 0);

  }

};

// Load saved application data
function loadApplicationData() {

  AppState.currency = StorageManager.load(
    "currency",
    APP_CONFIG.defaultCurrency
  );

  AppState.invoices = StorageManager.load(
    "invoices",
    []
  );

  AppState.customers = StorageManager.load(
    "customers",
    []
  );

  AppState.products = StorageManager.load(
    "products",
    []
  );

}

// Save application data
function saveApplicationData() {

  StorageManager.save("currency", AppState.currency);
  StorageManager.save("invoices", AppState.invoices);
  StorageManager.save("customers", AppState.customers);
  StorageManager.save("products", AppState.products);

}

// Dashboard calculations
function updateDashboard() {

  const totalInvoiced = AppState.invoices.reduce(
    (total, invoice) => total + (Number(invoice.total) || 0),
    0
  );

  const amountReceived = AppState.invoices.reduce(
    (total, invoice) => total + (Number(invoice.paid) || 0),
    0
  );

  const outstanding = AppState.invoices.reduce(
    (total, invoice) => total + Math.max(
      0,
      (Number(invoice.total) || 0) -
      (Number(invoice.paid) || 0)
    ),
    0
  );

  const totalInvoicedElement =
    document.getElementById("totalInvoiced");

  const amountReceivedElement =
    document.getElementById("amountReceived");

  const outstandingElement =
    document.getElementById("outstandingAmount");

  const customersElement =
    document.getElementById("totalCustomers");

  if (totalInvoicedElement) {
    totalInvoicedElement.textContent =
      CurrencyManager.format(totalInvoiced);
  }

  if (amountReceivedElement) {
    amountReceivedElement.textContent =
      CurrencyManager.format(amountReceived);
  }

  if (outstandingElement) {
    outstandingElement.textContent =
      CurrencyManager.format(outstanding);
  }

  if (customersElement) {
    customersElement.textContent =
      AppState.customers.length;
  }

}

// Initialise application
function initialiseApplication() {

  loadApplicationData();

  updateDashboard();

   initialiseSidebarNavigation();
   
  console.log(
    `${APP_CONFIG.name} v${APP_CONFIG.version} initialised.`
  );

}

// Start application after page loads
document.addEventListener(
  "DOMContentLoaded",
  initialiseApplication
);

// Sidebar navigation
function initialiseSidebarNavigation() {

  const navLinks = document.querySelectorAll(".nav-link");
  const mainContent = document.querySelector(".main-content");
  const pageHeading = document.querySelector(".topbar h1");
  const breadcrumb = document.querySelector(".breadcrumb");

  const customerPage = document.getElementById("customerPage");

 const dashboardSections = Array.from(mainContent.children).filter(
  section => section.matches(
    ".welcome-section, .stats-grid, .content-section"
  )
);

  const footer = mainContent.querySelector(".main-footer");

  const pageView = document.createElement("section");
  pageView.className = "content-section";
  pageView.id = "pageView";
  pageView.hidden = true;

  mainContent.insertBefore(pageView, footer);

  navLinks.forEach(link => {

    link.addEventListener("click", function(event) {

      event.preventDefault();

      const label = Array.from(this.childNodes)
        .filter(node => node.nodeType === Node.TEXT_NODE)
        .map(node => node.textContent)
        .join("")
        .trim();

      navLinks.forEach(item => {
        item.classList.remove("active");
      });

      this.classList.add("active");

      pageHeading.textContent = label;
      breadcrumb.textContent = "Workspace / " + label;

      const isDashboard = label === "Dashboard";
      const isCustomers = label === "Customers";

      // Show or hide dashboard sections
      dashboardSections.forEach(section => {
        section.hidden = !isDashboard;
      });

      // Show Customer Management page
      customerPage.hidden = !isCustomers;

      // Show generic placeholder for unfinished sections
      pageView.hidden = isDashboard || isCustomers;

      if (!isDashboard && !isCustomers) {

        pageView.innerHTML = "";

        const heading = document.createElement("h2");
        heading.textContent = label;

        const description = document.createElement("p");
        description.textContent =
          "This section is ready for development.";

        pageView.appendChild(heading);
        pageView.appendChild(description);
      }

    });

  });

}
