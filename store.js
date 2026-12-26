// Data rules for the shopping list: saving on this phone, reading files, and merging two phones' lists.
// No page access here, so the rules can be tested on their own.
(function (root) {
  const storageKey = "shoppingChecklist.v1";
  const unreadableKey = `${storageKey}.unreadable`;
  const fileFormat = "shopping-checklist";
  const fileVersion = 1;

  function cleanText(value) {
    return value === null || value === undefined ? "" : String(value).trim();
  }

  // Returns milliseconds, or 0 when the date is missing or unreadable.
  // Supabase CSV dates look like "2026-06-22 11:29:59.123456+00", which Safari cannot parse as they are.
  function parseTime(value) {
    const match = cleanText(value).match(
      /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i
    );

    if (!match) {
      return 0;
    }

    const [, date, time, fraction = "", zone = "Z"] = match;
    const milliseconds = fraction.slice(0, 3).padEnd(3, "0");
    const digits = zone.replace(/[^\d]/g, "");
    const offset = digits ? `${zone[0]}${digits.slice(0, 2)}:${digits.slice(2) || "00"}` : "Z";
    const parsed = Date.parse(`${date}T${time}.${milliseconds}${offset}`);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function normalizeItem(item) {
    const normalPrice = Number.isFinite(item.normalPrice) && item.normalPrice >= 0 ? item.normalPrice : 0;
    const hasDiscount =
      Number.isFinite(item.discountPrice) && item.discountPrice >= 0 && item.discountPrice !== normalPrice;
    const quantity = Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1;

    return {
      barcode: cleanText(item.barcode),
      name: cleanText(item.name) || cleanText(item.barcode),
      category: cleanText(item.category),
      normalPrice,
      discountPrice: hasDiscount ? item.discountPrice : null,
      quantity: Math.min(quantity, 10),
      selected: item.selected === true,
      updatedAt: Number.isFinite(item.updatedAt) && item.updatedAt > 0 ? item.updatedAt : 0,
    };
  }

  function sortItems(items) {
    return items.sort((a, b) => a.name.localeCompare(b.name) || a.barcode.localeCompare(b.barcode));
  }

  function emptyState() {
    return { items: [], deleted: new Map(), lastSentAt: 0 };
  }

  function serializeState(state) {
    return JSON.stringify({
      version: fileVersion,
      items: state.items.map(normalizeItem),
      deleted: Array.from(state.deleted, ([barcode, at]) => ({ barcode, at })),
      lastSentAt: state.lastSentAt,
    });
  }

  function readDeleted(list) {
    const deleted = new Map();
    list.forEach((entry) => {
      const barcode = cleanText(entry?.barcode);
      if (!barcode || !Number.isFinite(entry.at)) {
        throw new Error("The list of removed items is damaged.");
      }
      deleted.set(barcode, Math.max(entry.at, deleted.get(barcode) || 0));
    });
    return deleted;
  }

  function loadState(storage) {
    const raw = storage.getItem(storageKey);

    if (!raw) {
      return { state: emptyState(), unreadable: false };
    }

    try {
      const saved = JSON.parse(raw);
      if (saved.version !== fileVersion || !Array.isArray(saved.items)) {
        throw new Error("Unknown data.");
      }
      return {
        state: {
          items: sortItems(saved.items.map(normalizeItem).filter((item) => item.barcode)),
          deleted: readDeleted(saved.deleted || []),
          lastSentAt: Number.isFinite(saved.lastSentAt) ? saved.lastSentAt : 0,
        },
        unreadable: false,
      };
    } catch {
      // Keep the damaged copy, so that the next save does not destroy it.
      storage.setItem(unreadableKey, raw);
      return { state: emptyState(), unreadable: true };
    }
  }

  function saveState(storage, state) {
    storage.setItem(storageKey, serializeState(state));
  }

  // A new change must always be later than what it replaces, even if a phone's clock is wrong.
  function nextChangeTime(state, barcode, now = Date.now()) {
    const item = state.items.find((savedItem) => savedItem.barcode === barcode);
    return Math.max(now, (item?.updatedAt || 0) + 1, (state.deleted.get(barcode) || 0) + 1);
  }

  function buildFile(state, now = Date.now()) {
    return JSON.stringify(
      {
        format: fileFormat,
        version: fileVersion,
        sentAt: new Date(now).toISOString(),
        items: state.items.map(normalizeItem),
        deleted: Array.from(state.deleted, ([barcode, at]) => ({ barcode, at })),
      },
      null,
      1
    );
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let isQuoted = false;

    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];

      if (isQuoted) {
        if (character !== '"') {
          field += character;
        } else if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          isQuoted = false;
        }
      } else if (character === '"' && field === "") {
        isQuoted = true;
      } else if (character === ",") {
        row.push(field);
        field = "";
      } else if (character === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else if (character !== "\r") {
        field += character;
      }
    }

    if (isQuoted) {
      throw new Error("This CSV file is incomplete.");
    }

    if (field !== "" || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
  }

  function checkItem(item, position) {
    if (!cleanText(item.barcode) || !cleanText(item.name)) {
      throw new Error(`Item ${position} has no barcode or name.`);
    }
    if (!Number.isFinite(item.normalPrice) || item.normalPrice < 0) {
      throw new Error(`Item ${position} (${cleanText(item.name)}) has no valid price.`);
    }
    return normalizeItem(item);
  }

  // The Supabase table can hold the same barcode once per account, so keep the newest.
  function keepNewest(items) {
    const byBarcode = new Map();
    items.forEach((item) => {
      const existing = byBarcode.get(item.barcode);
      if (!existing || item.updatedAt > existing.updatedAt) {
        byBarcode.set(item.barcode, item);
      }
    });
    return Array.from(byBarcode.values());
  }

  function readCsvFile(text) {
    const [header = [], ...rows] = parseCsv(text);
    const columns = header.map((name) => name.trim().toLowerCase());
    const missing = ["barcode", "name", "latest_price"].filter((name) => !columns.includes(name));

    if (missing.length > 0) {
      throw new Error("This is not a shopping list file or a Supabase items CSV.");
    }
    if (rows.length === 0) {
      throw new Error("This CSV file has no items.");
    }

    const items = rows.map((cells, index) => {
      const cell = (name) => cleanText(cells[columns.indexOf(name)]);

      if (cells.length !== columns.length) {
        throw new Error(`Item ${index + 1} in this CSV file is damaged.`);
      }
      if (/^\d+(\.\d+)?e\+\d+$/i.test(cell("barcode"))) {
        throw new Error("A spreadsheet app has shortened the barcodes. Use the original CSV file from Supabase.");
      }

      return checkItem(
        {
          barcode: cell("barcode"),
          name: cell("name"),
          category: cell("category"),
          normalPrice: cell("latest_price") === "" ? NaN : Number(cell("latest_price")),
          updatedAt: parseTime(cell("updated_at")),
        },
        index + 1
      );
    });

    return { items: keepNewest(items), deleted: new Map(), hasWeeklyList: false };
  }

  function readFile(fileText) {
    const text = fileText.replace(/^\uFEFF/, "").trim();

    if (!text) {
      throw new Error("This file is empty.");
    }
    if (!text.startsWith("{")) {
      return readCsvFile(text);
    }

    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("This file is damaged or incomplete.");
    }

    if (data.format !== fileFormat || !Array.isArray(data.items) || !Array.isArray(data.deleted)) {
      throw new Error("This is not a shopping list file.");
    }
    if (data.version !== fileVersion) {
      throw new Error("This file is from a different app version. Update the app on both phones.");
    }

    return {
      items: keepNewest(data.items.map((item, index) => checkItem(item || {}, index + 1))),
      deleted: readDeleted(data.deleted),
      hasWeeklyList: true,
    };
  }

  function catalogText(item) {
    return JSON.stringify([item.name, item.category, item.normalPrice]);
  }

  // Both phones must reach the same answer whichever one receives, so equal times need a fixed rule.
  function isIncomingNewer(local, incoming) {
    return incoming.updatedAt === local.updatedAt
      ? catalogText(incoming) > catalogText(local)
      : incoming.updatedAt > local.updatedAt;
  }

  function mergeStates(local, incoming, { useTheirWeeklyList = false } = {}) {
    const localItems = new Map(local.items.map((item) => [item.barcode, item]));
    const incomingItems = new Map(incoming.items.map((item) => [item.barcode, item]));
    const deleted = new Map(local.deleted);
    const items = [];
    const summary = { added: 0, updated: 0, removed: 0 };

    incoming.deleted.forEach((at, barcode) => {
      deleted.set(barcode, Math.max(at, deleted.get(barcode) || 0));
    });

    new Set([...localItems.keys(), ...incomingItems.keys()]).forEach((barcode) => {
      const mine = localItems.get(barcode);
      const theirs = incomingItems.get(barcode);
      const winner = !mine || (theirs && isIncomingNewer(mine, theirs)) ? theirs : mine;

      if (deleted.has(barcode) && deleted.get(barcode) >= winner.updatedAt) {
        summary.removed += mine ? 1 : 0;
        return;
      }

      deleted.delete(barcode);

      if (!mine) {
        summary.added += 1;
      } else if (catalogText(mine) !== catalogText(winner)) {
        summary.updated += 1;
      }

      const useTheirs = useTheirWeeklyList && incoming.hasWeeklyList;
      const weekly = useTheirs ? theirs || { ...mine, selected: false } : mine || {};

      items.push(
        normalizeItem({
          ...winner,
          selected: weekly.selected,
          quantity: weekly.quantity,
          discountPrice: weekly.discountPrice,
        })
      );
    });

    return { state: { items: sortItems(items), deleted, lastSentAt: local.lastSentAt }, summary };
  }

  root.ShoppingStore = {
    storageKey,
    buildFile,
    emptyState,
    loadState,
    mergeStates,
    nextChangeTime,
    readFile,
    saveState,
    sortItems,
  };
})(globalThis);
