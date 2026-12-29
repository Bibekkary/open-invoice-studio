// Loads the browser script app.js into an isolated Node.js context
// with in-memory storage, so its calculation logic can be tested.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

function loadApp() {
  const store = new Map();
  const context = {
    crypto: webcrypto,
    console: { log() {}, error() {} },
    alert() {},
    confirm: () => true,
    document: { addEventListener() {} },
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key)
    }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(source, context);
  context.AppState = vm.runInContext("AppState", context);
  context.StorageManager = vm.runInContext("StorageManager", context);
  context.store = store;
  return context;
}

module.exports = { loadApp };
