# Shopping Checklist

A free shopping list app for iPhone. It runs from GitHub Pages, opens from a Home Screen icon, works without internet, and keeps all data on the phone. There is no database, login or running cost.

## Install on an iPhone

1. In Safari, open the app's GitHub Pages address (shown in the repository under **Settings → Pages**).
2. Tap **Share → Add to Home Screen**.
3. Always open the app from the new icon. Safari and the icon can keep separate lists.

## Move the old Supabase items over (once)

1. In the Supabase dashboard, resume the project if it is paused.
2. Open **Table Editor → items** and export the table as CSV. Save it where the iPhone can open it, such as iCloud Drive. Do not open and save it in a spreadsheet app first: that can damage the barcodes.
3. In the app, tap **Receive list** and choose the CSV file.
4. Check the items before you delete the Supabase project.

If more than one account had items, the CSV holds all of them, and they are combined into one list.

## Share between two iPhones

1. On the first phone, tap **Send list** and choose AirDrop, Messages or another app.
2. On the second phone, save the file to **Files**.
3. In the app, tap **Receive list**, choose the file, check the summary, and tap **Update my list**.

To make both phones the same, send the list back the other way afterwards.

- Items are matched by barcode. If both phones changed an item, the newest change wins.
- Items that exist only on your phone stay. Items removed on the other phone are removed on yours, unless you changed them later.
- Ticks, quantities and discount prices stay as they are on your phone unless you choose to use the ones in the file.

## Backup

The list exists only on the phone. Deleting the Home Screen icon can delete it. Use **Send list → Save to Files** now and then, and **Receive list** to restore it.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `style.css`, `app.js` | The page |
| `store.js` | Saving, reading files, and merging lists |
| `sw.js` | Keeps the app available without internet |
| `manifest.webmanifest`, `icons/` | Home Screen name and icon |
| `vendor/` | Barcode scanner library (html5-qrcode 2.3.9, Apache 2.0) |

**When you change any app file, also raise the version number in `sw.js`** (`v1` → `v2`). Otherwise phones keep using the old copy. The update appears after the app has been closed and opened again, sometimes twice.
