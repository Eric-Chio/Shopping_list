const store = globalThis.ShoppingStore;

const appShell = document.querySelector("#appShell");
const addSection = document.querySelector(".add-section");
const form = document.querySelector("#itemForm");
const showItemFormButton = document.querySelector("#showItemForm");
const itemBarcodeInput = document.querySelector("#itemBarcode");
const itemNameInput = document.querySelector("#itemName");
const itemCategoryInput = document.querySelector("#itemCategory");
const categorySuggestions = document.querySelector("#categorySuggestions");
const itemPriceInput = document.querySelector("#itemPrice");
const itemQuantityInput = document.querySelector("#itemQuantity");
const submitButton = document.querySelector("#submitButton");
const cancelEditButton = document.querySelector("#cancelEdit");
const itemList = document.querySelector("#itemList");
const totalPrice = document.querySelector("#totalPrice");
const remainingPrice = document.querySelector("#remainingPrice");
const emptyState = document.querySelector("#emptyState");
const clearSelectedButton = document.querySelector("#clearSelected");
const editModeButton = document.querySelector("#editModeButton");
const couponButton = document.querySelector("#couponButton");
const clearCouponButton = document.querySelector("#clearCouponButton");
const couponStatus = document.querySelector("#couponStatus");
const backToTopButton = document.querySelector("#backToTopButton");
const categoryFilter = document.querySelector("#categoryFilter");
const startScanButton = document.querySelector("#startScan");
const stopScanButton = document.querySelector("#stopScan");
const scannerArea = document.querySelector("#scanner");
const scannerStatus = document.querySelector("#scannerStatus");

const storageWarning = document.querySelector("#storageWarning");
const sendListButton = document.querySelector("#sendList");
const receiveListButton = document.querySelector("#receiveList");
const receiveFileInput = document.querySelector("#receiveFile");
const receivePreview = document.querySelector("#receivePreview");
const receiveSummary = document.querySelector("#receiveSummary");
const weeklyChoice = document.querySelector("#weeklyChoice");
const keepMineChoice = document.querySelector("#keepMine");
const useTheirsChoice = document.querySelector("#useTheirs");
const applyReceiveButton = document.querySelector("#applyReceive");
const cancelReceiveButton = document.querySelector("#cancelReceive");
const shareStatus = document.querySelector("#shareStatus");
const lastSent = document.querySelector("#lastSent");

let weeklyItems = [];
let editingItemId = null;
let recentlyScannedItemId = null;
let html5QrCode = null;
let isScanning = false;
let isHandlingScan = false;
let deletedItems = new Map();
let lastSentAt = 0;
let receivedList = null;
let isEditMode = false;
let renderedCategoryKey = "";
let couponFilterItemIds = null;
let couponSubtotal = 0;

function getState() {
  return { items: weeklyItems, deleted: deletedItems, lastSentAt };
}

function applyState(state) {
  const existingIds = new Map(weeklyItems.map((item) => [item.barcode, item.id]));
  weeklyItems = state.items.map((item) => ({ ...item, id: existingIds.get(item.barcode) || createItemId() }));
  deletedItems = state.deleted;
  lastSentAt = state.lastSentAt;
}

function showStorageWarning(message) {
  storageWarning.textContent = message;
  storageWarning.hidden = !message;
}

function loadSavedList() {
  try {
    const { state, unreadable } = store.loadState(localStorage);
    applyState(state);
    showStorageWarning(
      unreadable ? "The saved list on this phone could not be read. Use Receive list with your latest file to restore it." : ""
    );
  } catch {
    showStorageWarning("This phone is not letting the app save data. Changes will be lost when you close it.");
  }
}

function saveWeeklyItems() {
  try {
    store.saveState(localStorage, getState());
    showStorageWarning("");
    return true;
  } catch {
    showStorageWarning("Could not save on this phone. Use Send list now to keep your changes.");
    return false;
  }
}

function createItemId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeBarcode(barcode) {
  return barcode.trim();
}

function createRandomBarcode() {
  let barcode = "";

  do {
    barcode = `AUTO-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  } while (findWeeklyItemByBarcode(barcode));

  return barcode;
}

function normalizeCategory(category) {
  return (category || "").trim();
}

function getItemCategoryLabel(item) {
  return item.category || "Uncategorized";
}

function formatPrice(price) {
  return new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
  }).format(price);
}

function getActivePrice(item) {
  return Number.isFinite(item.discountPrice) ? item.discountPrice : item.normalPrice;
}

function calculateTotal() {
  return weeklyItems
    .filter((item) => item.selected)
    .reduce((sum, item) => sum + getActivePrice(item) * item.quantity, 0);
}

function calculateRemainingToNextMultiple(total, multiple) {
  if (total <= 0) {
    return multiple;
  }

  const remainder = total % multiple;
  return remainder === 0 ? 0 : multiple - remainder;
}

function updateTotals() {
  const total = calculateTotal();
  totalPrice.textContent = formatPrice(total);
  remainingPrice.textContent = formatPrice(calculateRemainingToNextMultiple(total, 50));
}

function getCategoryFilteredItems() {
  return weeklyItems.filter((item) => {
    return categoryFilter.value === "all" || getItemCategoryLabel(item) === categoryFilter.value;
  });
}

function getVisibleItems() {
  const categoryFilteredItems = getCategoryFilteredItems();

  if (!couponFilterItemIds) {
    return categoryFilteredItems;
  }

  return categoryFilteredItems.filter((item) => couponFilterItemIds.has(item.id));
}

function getItemSubtotalInCents(item) {
  return Math.round(getActivePrice(item) * item.quantity * 100);
}

function findClosestCouponCombination(items, targetTotal = 25) {
  const targetCents = Math.round(targetTotal * 100);
  const candidates = items
    .map((item) => ({
      item,
      subtotalCents: getItemSubtotalInCents(item),
    }))
    .filter((candidate) => candidate.subtotalCents > 0);
  const combinationsByTotal = new Map([[0, []]]);

  candidates.forEach((candidate) => {
    Array.from(combinationsByTotal.entries()).forEach(([totalCents, combination]) => {
      const nextTotal = totalCents + candidate.subtotalCents;

      if (!combinationsByTotal.has(nextTotal)) {
        combinationsByTotal.set(nextTotal, [...combination, candidate.item]);
      }
    });
  });

  const closestTotal = Array.from(combinationsByTotal.keys())
    .filter((totalCents) => totalCents >= targetCents)
    .sort((firstTotal, secondTotal) => firstTotal - secondTotal)[0];

  if (!closestTotal) {
    return null;
  }

  return {
    items: combinationsByTotal.get(closestTotal),
    total: closestTotal / 100,
  };
}

function clearCouponFilter() {
  couponFilterItemIds = null;
  couponSubtotal = 0;
  renderItems();
  setStatus("Showing all items.");
}

function applyCouponFilter() {
  const categoryFilteredItems = getCategoryFilteredItems();
  const selectedItems = categoryFilteredItems.filter((item) => item.selected);
  const candidateItems = selectedItems.length > 0 ? selectedItems : categoryFilteredItems;

  if (candidateItems.length === 0) {
    couponFilterItemIds = null;
    couponSubtotal = 0;
    renderItems();
    setStatus("No items available for the coupon filter.");
    return;
  }

  const result = findClosestCouponCombination(candidateItems, 25);

  if (!result) {
    const availableSubtotal = candidateItems.reduce((sum, item) => sum + getItemSubtotalInCents(item), 0) / 100;
    couponFilterItemIds = null;
    couponSubtotal = 0;
    renderItems();
    setStatus(`No coupon combination reaches ${formatPrice(25)}. Available subtotal is ${formatPrice(availableSubtotal)}.`);
    return;
  }

  couponFilterItemIds = new Set(result.items.map((item) => item.id));
  couponSubtotal = result.total;
  renderItems();
  setStatus(`Coupon subtotal is ${formatPrice(couponSubtotal)}.`);
}

function renderCategoryFilter() {
  const selectedCategory = categoryFilter.value;
  const categories = [...new Set(weeklyItems.map((item) => getItemCategoryLabel(item)))].sort((a, b) =>
    a.localeCompare(b)
  );
  const categoryKey = categories.join("\u001f");

  if (categoryKey !== renderedCategoryKey) {
    categoryFilter.innerHTML = "";

    const allOption = document.createElement("option");
    allOption.value = "all";
    allOption.textContent = "All categories";
    categoryFilter.append(allOption);

    categories.forEach((category) => {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      categoryFilter.append(option);
    });

    renderedCategoryKey = categoryKey;
  }

  categoryFilter.value = categories.includes(selectedCategory) ? selectedCategory : "all";

  if (categorySuggestions && categoryKey !== categorySuggestions.dataset.categoryKey) {
    categorySuggestions.innerHTML = "";

    categories
      .filter((category) => category !== "Uncategorized")
      .forEach((category) => {
        const button = document.createElement("button");
        button.className = "category-suggestion";
        button.type = "button";
        button.textContent = category;
        button.addEventListener("click", () => {
          itemCategoryInput.value = category;
        });
        categorySuggestions.append(button);
      });

    categorySuggestions.dataset.categoryKey = categoryKey;
  }
}

function setStatus(message) {
  scannerStatus.textContent = message;
}

function resetForm() {
  form.reset();
  itemQuantityInput.value = "1";
  editingItemId = null;
  submitButton.textContent = "Add item";
  setStatus("Use manual barcode input or scan with the camera.");
}

function showItemForm() {
  addSection.hidden = false;
  form.hidden = false;
  showItemFormButton.hidden = true;
}

function hideItemForm() {
  addSection.hidden = true;
  form.hidden = true;
  showItemFormButton.hidden = false;
}

function findWeeklyItemByBarcode(barcode) {
  const normalizedBarcode = normalizeBarcode(barcode);
  return weeklyItems.find((item) => item.barcode === normalizedBarcode) || null;
}

function startEditing(item) {
  showItemForm();
  editingItemId = item.id;
  itemBarcodeInput.value = item.barcode;
  itemNameInput.value = item.name;
  itemCategoryInput.value = item.category || "";
  itemPriceInput.value = item.normalPrice.toFixed(2);
  itemQuantityInput.value = item.quantity;
  submitButton.textContent = "Save item";
  itemNameInput.focus();
  renderItems();
}

function addOrUpdateWeeklyItem(item) {
  const index = weeklyItems.findIndex((savedItem) => savedItem.id === item.id || savedItem.barcode === item.barcode);

  if (index >= 0) {
    weeklyItems[index] = {
      ...weeklyItems[index],
      ...item,
      id: weeklyItems[index].id,
    };
    recentlyScannedItemId = weeklyItems[index].id;
  } else {
    weeklyItems.push(item);
    recentlyScannedItemId = item.id;
  }

  store.sortItems(weeklyItems);
  saveWeeklyItems();
  renderItems();
}

function selectWeeklyItem(item) {
  item.selected = true;
  recentlyScannedItemId = item.id;
  saveWeeklyItems();
  renderItems();
  scrollToItem(item.id);
}

function markDeleted(barcode) {
  deletedItems.set(barcode, store.nextChangeTime(getState(), barcode));
}

function removeWeeklyItem(item) {
  const shouldRemove = window.confirm(`Remove ${item.name}?`);

  if (!shouldRemove) {
    return;
  }

  markDeleted(item.barcode);
  weeklyItems = weeklyItems.filter((savedItem) => savedItem.id !== item.id);

  if (editingItemId === item.id) {
    resetForm();
    hideItemForm();
  }

  saveWeeklyItems();
  renderItems();
  setStatus(`${item.name} removed.`);
}

function handleBarcodeValue(barcode, source) {
  const normalizedBarcode = normalizeBarcode(barcode);

  if (!normalizedBarcode) {
    return;
  }

  itemBarcodeInput.value = normalizedBarcode;

  const currentEditingItem = editingItemId ? weeklyItems.find((item) => item.id === editingItemId) : null;
  if (currentEditingItem) {
    setStatus(`${source} updated barcode for ${currentEditingItem.name}. Save item to keep this change.`);
    return;
  }

  const existingItem = findWeeklyItemByBarcode(normalizedBarcode);

  if (!existingItem) {
    showItemForm();
    itemNameInput.value = "";
    itemCategoryInput.value = "";
    itemPriceInput.value = "";
    itemQuantityInput.value = "1";
    submitButton.textContent = "Add item";
    setStatus(`${source} found ${normalizedBarcode}. This barcode is not in your list yet.`);
    itemNameInput.focus();
    return;
  }

  selectWeeklyItem(existingItem);
  if (isEditMode) {
    startEditing(existingItem);
  }
  setStatus(`${source} matched ${existingItem.name}. Item selected.`);
}

function scrollToItem(itemId) {
  const row = document.querySelector(`[data-item-id="${itemId}"]`);

  if (row) {
    row.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

function updateWeeklyItemQuantity(item, value) {
  const quantity = Number.parseInt(value, 10);

  if (Number.isNaN(quantity) || quantity < 1 || quantity > 10) {
    renderItems();
    return;
  }

  item.quantity = quantity;
  saveWeeklyItems();
  renderItems();
}

function updateWeeklyItemQuantityFromControl(item, control) {
  const quantity = Number.parseInt(control.value, 10);

  if (Number.isNaN(quantity) || quantity < 1 || quantity > 10) {
    return;
  }

  item.quantity = quantity;
  saveWeeklyItems();
  if (couponFilterItemIds) {
    couponFilterItemIds = null;
    couponSubtotal = 0;
    renderItems();
    return;
  }
  updateTotals();
}

function updateWeeklyItemPrice(item, value) {
  const price = Number.parseFloat(value);

  if (Number.isNaN(price) || price < 0) {
    renderItems();
    return;
  }

  item.discountPrice = price === item.normalPrice ? null : price;
  saveWeeklyItems();
  renderItems();
}

function updateWeeklyItemPriceFromControl(item, control) {
  const price = Number.parseFloat(control.value);

  if (Number.isNaN(price) || price < 0) {
    return;
  }

  item.discountPrice = price === item.normalPrice ? null : price;
  saveWeeklyItems();
  if (couponFilterItemIds) {
    couponFilterItemIds = null;
    couponSubtotal = 0;
    renderItems();
    return;
  }
  updateTotals();
}

function renderItems() {
  itemList.innerHTML = "";
  renderCategoryFilter();
  editModeButton.textContent = isEditMode ? "Checklist" : "Edit";
  appShell.classList.toggle("edit-mode", isEditMode);

  const visibleItems = getVisibleItems();

  visibleItems.forEach((item) => {
    const row = document.createElement("li");
    row.className = "item-row";
    row.dataset.itemId = item.id;
    row.classList.toggle("editing", item.id === editingItemId);
    row.classList.toggle("scanned-match", item.id === recentlyScannedItemId);
    row.classList.toggle("coupon-match", Boolean(couponFilterItemIds?.has(item.id)));

    let checkbox = null;

    if (!isEditMode) {
      checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = item.selected;
      checkbox.setAttribute("aria-label", `Plan ${item.name}`);
      checkbox.addEventListener("change", () => {
        item.selected = checkbox.checked;
        couponFilterItemIds = null;
        couponSubtotal = 0;
        saveWeeklyItems();
        renderItems();
      });
    }

    const details = document.createElement("div");
    details.className = "item-details";

    const title = document.createElement("div");
    title.className = "item-title";

    const name = document.createElement("span");
    name.className = "item-name";
    name.textContent = item.name;

    const category = document.createElement("span");
    category.className = "item-category";
    category.textContent = getItemCategoryLabel(item);

    title.append(name, category);

    const meta = document.createElement("div");
    meta.className = "item-meta";

    if (!isEditMode) {
      const quantityLabel = document.createElement("label");
      quantityLabel.className = "item-inline-field";
      quantityLabel.textContent = "Qty";

      const quantity = document.createElement("select");
      quantity.className = "item-inline-input";
      for (let count = 1; count <= 10; count += 1) {
        const option = document.createElement("option");
        option.value = String(count);
        option.textContent = String(count);
        quantity.append(option);
      }
      quantity.value = item.quantity;
      quantity.setAttribute("aria-label", `Quantity for ${item.name}`);
      quantity.addEventListener("change", () => {
        updateWeeklyItemQuantityFromControl(item, quantity);
      });
      quantity.addEventListener("input", () => {
        updateWeeklyItemQuantityFromControl(item, quantity);
      });
      quantityLabel.append(quantity);

      const priceLabel = document.createElement("label");
      priceLabel.className = "item-inline-field";
      priceLabel.textContent = "€";

      const price = document.createElement("input");
      price.className = "item-inline-input";
      price.type = "number";
      price.min = "0";
      price.max = "999.99";
      price.step = "0.01";
      price.inputMode = "decimal";
      price.value = getActivePrice(item).toFixed(2);
      price.setAttribute("aria-label", `Price for ${item.name}`);
      price.addEventListener("change", () => {
        updateWeeklyItemPriceFromControl(item, price);
      });
      price.addEventListener("input", () => {
        updateWeeklyItemPriceFromControl(item, price);
      });
      priceLabel.append(price);

      meta.append(quantityLabel, priceLabel);
    }

    details.append(title, meta);

    const actions = document.createElement("div");
    actions.className = "item-actions";

    if (isEditMode) {
      const selectButton = document.createElement("button");
      selectButton.className = "edit-button";
      selectButton.type = "button";
      selectButton.textContent = "Edit";
      selectButton.setAttribute("aria-label", `Edit ${item.name}`);
      selectButton.addEventListener("click", () => {
        startEditing(item);
      });

      const removeButton = document.createElement("button");
      removeButton.className = "delete-button";
      removeButton.type = "button";
      removeButton.textContent = "Remove";
      removeButton.setAttribute("aria-label", `Remove ${item.name}`);
      removeButton.addEventListener("click", () => {
        removeWeeklyItem(item);
      });

      actions.append(selectButton, removeButton);
    }

    if (checkbox) {
      row.append(checkbox, details, actions);
    } else {
      row.append(details, actions);
    }
    itemList.append(row);
  });

  updateTotals();
  if (couponFilterItemIds) {
    couponStatus.textContent = `Coupon subtotal: ${formatPrice(couponSubtotal)} (${couponFilterItemIds.size} items)`;
  } else {
    couponStatus.textContent = "";
  }
  clearCouponButton.hidden = !couponFilterItemIds;
  couponButton.disabled = weeklyItems.length === 0 || isEditMode;
  emptyState.textContent =
    weeklyItems.length === 0
      ? "Add an item to start your checklist."
      : couponFilterItemIds
        ? "No coupon items match this filter."
        : "No items match this filter.";
  emptyState.hidden = visibleItems.length > 0;
  clearSelectedButton.disabled = !weeklyItems.some((item) => item.selected);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();

  const currentEditingItem = editingItemId ? weeklyItems.find((item) => item.id === editingItemId) : null;
  const barcode = normalizeBarcode(itemBarcodeInput.value) || currentEditingItem?.barcode || createRandomBarcode();
  const name = itemNameInput.value.trim();
  const category = normalizeCategory(itemCategoryInput.value);
  const normalPrice = Number.parseFloat(itemPriceInput.value);
  const quantity = Number.parseInt(itemQuantityInput.value, 10);

  if (
    !name ||
    Number.isNaN(normalPrice) ||
    normalPrice < 0 ||
    Number.isNaN(quantity) ||
    quantity < 1 ||
    quantity > 10
  ) {
    setStatus("Add an item name, valid latest price, and quantity.");
    return;
  }

  const barcodeOwner = findWeeklyItemByBarcode(barcode);

  if (currentEditingItem && barcodeOwner && barcodeOwner.id !== currentEditingItem.id) {
    setStatus(`Barcode ${barcode} already belongs to ${barcodeOwner.name}.`);
    return;
  }

  const existingItem = currentEditingItem || barcodeOwner;
  const updatedAt = store.nextChangeTime(getState(), barcode);

  if (existingItem && existingItem.barcode !== barcode) {
    markDeleted(existingItem.barcode);
  }

  deletedItems.delete(barcode);
  addOrUpdateWeeklyItem({
    id: existingItem?.id || createItemId(),
    barcode,
    name,
    category,
    normalPrice,
    discountPrice: null,
    quantity,
    selected: existingItem?.selected ?? false,
    updatedAt,
  });
  resetForm();
  hideItemForm();
  renderItems();
  setStatus(`${name} saved.`);
});

function getBarcodeFormats() {
  const formats = globalThis.Html5QrcodeSupportedFormats;

  if (!formats) {
    return undefined;
  }

  return [
    formats.EAN_13,
    formats.EAN_8,
    formats.UPC_A,
    formats.UPC_E,
    formats.CODE_128,
    formats.CODE_39,
  ].filter((format) => format !== undefined);
}

function getScannerConfig() {
  const config = {
    fps: 10,
    qrbox: {
      width: 280,
      height: 160,
    },
  };
  const formatsToSupport = getBarcodeFormats();

  if (formatsToSupport) {
    config.formatsToSupport = formatsToSupport;
  }

  return config;
}

async function stopScanner() {
  if (!html5QrCode || !isScanning) {
    scannerArea.classList.remove("active");
    startScanButton.disabled = false;
    stopScanButton.disabled = true;
    return;
  }

  try {
    await html5QrCode.stop();
    html5QrCode.clear();
  } catch {
    setStatus("Scanner stopped.");
  } finally {
    isScanning = false;
    isHandlingScan = false;
    scannerArea.classList.remove("active");
    startScanButton.disabled = false;
    stopScanButton.disabled = true;
  }
}

async function handleScanSuccess(decodedText) {
  if (isHandlingScan) {
    return;
  }

  isHandlingScan = true;
  handleBarcodeValue(decodedText, "Scan");
  await stopScanner();
}

async function startScanner() {
  if (!globalThis.Html5Qrcode) {
    setStatus("Barcode scanner library is not available. Use manual input instead.");
    return;
  }

  if (!html5QrCode) {
    html5QrCode = new globalThis.Html5Qrcode("scanner");
  }

  const scannerConfig = getScannerConfig();
  scannerArea.classList.add("active");
  startScanButton.disabled = true;
  stopScanButton.disabled = false;
  setStatus("Starting camera...");

  try {
    await html5QrCode.start({ facingMode: { exact: "environment" } }, scannerConfig, handleScanSuccess);
  } catch {
    try {
      await html5QrCode.start({ facingMode: "environment" }, scannerConfig, handleScanSuccess);
    } catch {
      setStatus("Could not start camera. Check browser camera permission or use manual input.");
      scannerArea.classList.remove("active");
      startScanButton.disabled = false;
      stopScanButton.disabled = true;
      return;
    }
  }

  isScanning = true;
  isHandlingScan = false;
  setStatus("Point the camera at a retail barcode.");
}

clearSelectedButton.addEventListener("click", () => {
  couponFilterItemIds = null;
  couponSubtotal = 0;
  weeklyItems = weeklyItems.map((item) => ({
    ...item,
    selected: false,
  }));
  resetForm();
  hideItemForm();
  saveWeeklyItems();
  renderItems();
});

cancelEditButton.addEventListener("click", () => {
  resetForm();
  hideItemForm();
  renderItems();
});

itemBarcodeInput.addEventListener("change", () => {
  handleBarcodeValue(itemBarcodeInput.value, "Barcode");
});

startScanButton.addEventListener("click", startScanner);
stopScanButton.addEventListener("click", stopScanner);
couponButton.addEventListener("click", applyCouponFilter);
clearCouponButton.addEventListener("click", clearCouponFilter);
backToTopButton.addEventListener("click", () => {
  window.scrollTo({ top: 0, behavior: "smooth" });
});
showItemFormButton.addEventListener("click", () => {
  resetForm();
  showItemForm();
  itemBarcodeInput.focus();
  renderItems();
});
editModeButton.addEventListener("click", () => {
  isEditMode = !isEditMode;
  couponFilterItemIds = null;
  couponSubtotal = 0;
  resetForm();
  hideItemForm();
  renderItems();
  setStatus(isEditMode ? "Edit mode. Select an item to edit." : "Checklist mode.");
});
categoryFilter.addEventListener("change", () => {
  couponFilterItemIds = null;
  couponSubtotal = 0;
  renderItems();
});

function formatCount(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function showLastSent() {
  lastSent.textContent = lastSentAt
    ? `Last sent: ${new Intl.DateTimeFormat("en-IE", { dateStyle: "medium" }).format(lastSentAt)}`
    : "Not sent yet. The file you send is also your backup.";
}

function downloadFile(file) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

async function sendList() {
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
  const contents = store.buildFile(getState(), now.getTime());
  // Some browsers refuse to share .json files, so offer the same contents as .txt too.
  const files = [
    new File([contents], `shopping-list-${date}.json`, { type: "application/json" }),
    new File([contents], `shopping-list-${date}.txt`, { type: "text/plain" }),
  ];
  const shareableFile = files.find((file) => navigator.canShare?.({ files: [file] }));

  try {
    if (!shareableFile) {
      throw new Error("Sharing is not available.");
    }
    await navigator.share({ files: [shareableFile] });
    shareStatus.textContent = "List sent.";
  } catch (error) {
    if (error.name === "AbortError") {
      shareStatus.textContent = "Sending cancelled.";
      return;
    }
    downloadFile(files[0]);
    shareStatus.textContent = "List file downloaded.";
  }

  lastSentAt = now.getTime();
  saveWeeklyItems();
  showLastSent();
}

function closeReceivePreview() {
  receivedList = null;
  receivePreview.hidden = true;
}

async function previewReceivedFile(file) {
  closeReceivePreview();

  try {
    if (file.size > 5 * 1024 * 1024) {
      throw new Error("This file is too large to be a shopping list.");
    }

    const incoming = store.readFile(await file.text());
    const { summary } = store.mergeStates(getState(), incoming);

    receivedList = incoming;
    receiveSummary.textContent = `${summary.added} new, ${summary.updated} updated, ${summary.removed} removed.`;
    weeklyChoice.hidden = !incoming.hasWeeklyList;
    // An empty phone has no ticks to keep, so restoring a backup should bring them back.
    useTheirsChoice.checked = weeklyItems.length === 0;
    keepMineChoice.checked = !useTheirsChoice.checked;
    receivePreview.hidden = false;
    shareStatus.textContent = "";
  } catch (error) {
    shareStatus.textContent = `${error.message || "Could not read this file."} Nothing was changed.`;
  }
}

function applyReceivedList() {
  if (!receivedList) {
    return;
  }

  const { state, summary } = store.mergeStates(getState(), receivedList, {
    useTheirWeeklyList: useTheirsChoice.checked,
  });

  try {
    store.saveState(localStorage, state);
  } catch {
    shareStatus.textContent = "Could not save on this phone. Nothing was changed.";
    return;
  }

  applyState(state);
  showStorageWarning("");
  couponFilterItemIds = null;
  couponSubtotal = 0;
  resetForm();
  hideItemForm();
  closeReceivePreview();
  renderItems();
  shareStatus.textContent = `List updated: ${summary.added} new, ${summary.updated} updated, ${summary.removed} removed. ${formatCount(weeklyItems.length, "item")} in total.`;
}

sendListButton.addEventListener("click", sendList);
receiveListButton.addEventListener("click", () => receiveFileInput.click());
receiveFileInput.addEventListener("change", async () => {
  const [file] = receiveFileInput.files;

  if (file) {
    await previewReceivedFile(file);
  }

  // Let the same file be chosen again.
  receiveFileInput.value = "";
});
applyReceiveButton.addEventListener("click", applyReceivedList);
cancelReceiveButton.addEventListener("click", () => {
  closeReceivePreview();
  shareStatus.textContent = "Nothing was changed.";
});

// Another open copy of the app saved a change.
window.addEventListener("storage", (event) => {
  if (event.key === store.storageKey) {
    loadSavedList();
    renderItems();
    showLastSent();
  }
});

loadSavedList();
renderItems();
showLastSent();
navigator.storage?.persist?.().catch(() => {});
navigator.serviceWorker?.register("sw.js").catch(() => {});
