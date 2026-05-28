# மொய் காத்துக்குத்து பதிவு / Moi Register

An **offline Android-installable** Progressive Web App (PWA) for recording *moi / kaathukuthu* (gift money & gold) given and received at family functions — weddings, ear-piercing ceremonies, etc.

All data lives on your phone. Nothing is sent to any server.

---

## Why a PWA (and not an APK)?

Building a native `.apk` requires the Android SDK toolchain. This is delivered as a **Progressive Web App** instead — a modern web app that:

- Installs on the Android home screen with its own icon (looks exactly like a native app)
- Works **100% offline** after the first load (service worker + IndexedDB)
- Updates instantly when you push changes — no Play Store re-publishing
- Can later be wrapped as a real signed `.apk` in 60 seconds using free tools (see below)
- Runs identically on Veera's existing GitHub Pages setup — same workflow as the **Liftfees** project

---

## What's inside

| File | Purpose |
|---|---|
| `index.html` | App shell with login + main UI |
| `app.js` | All logic (≈1840 lines, single IIFE, no frameworks) |
| `styles.css` | Theme — deep maroon + gold + cream |
| `manifest.json` | PWA install metadata |
| `sw.js` | Service worker — offline cache |
| `xlsx.mini.min.js` | SheetJS for Excel import/export |
| `icons/` | App icons (192, 512, maskable, favicon, apple-touch) |

---

## Features

### Roles
- **Admin** (username + password): full create / edit / delete, change password, clear data
- **User** (just a name): can add and view, cannot edit or delete

First-time launch prompts to create the admin account.

### Dashboard
- Net balance summary (credit − debit)
- Total credit (received) and total debit (given)
- Recent 4 events with a "See all" link

### Events
- Each event is either **credit** (வரவு — money received, e.g. own daughter's wedding) or **debit** (செலவு — money given, e.g. attending someone else's function)
- Date, place, optional notes
- All transactions inside an event inherit that event's type

### Transactions
- Person name with autocomplete (suggests names you've used before)
- Place with autocomplete
- Amount (₹) and gold/jewellery description (e.g. "1 பவுன் Coin")
- Notes
- **Quick repeat**: after saving, the form clears for the next entry but keeps the event selected — fast for entering many rows in a row

### People
- Auto-grouped from all transactions
- Tap a person to see their full history across all events
- Per-person totals

### Excel bulk upload
- Drop-in compatible with the **Moi-Kaathukuthu.xlsx** format you already use
- Auto-detects the header row even when there's a title row above it
- Auto-maps Tamil column headers (`ஊர்`, `நபரின் பெயர்`, `தங்கம்`, `பணம்`) — also English ones
- Preview table before importing
- Either create a brand-new event or merge into an existing one
- Skips empty rows; normalises `-` and `–` markers

### Excel export
- Per-event export (one sheet)
- Full register export — a Summary sheet + an All Entries sheet + one sheet per event

---

## Deployment — three options

### Option 1 — Just open it locally (simplest)
Extract the zip on any device and open `index.html` in a browser. Works offline immediately. The downside: each browser tab has its own IndexedDB, so it's only useful for testing. For real daily use pick Option 2 or 3.

### Option 2 — GitHub Pages (recommended, same as Liftfees)
```
1. Create a new repo, e.g. github.com/electricalinspectoratecud-lift/moi-register
2. Upload everything inside the dist/ folder to the repo root
3. Settings → Pages → Source: main branch / root → Save
4. After ~1 minute, visit https://electricalinspectoratecud-lift.github.io/moi-register/
5. In Chrome on Android: menu (⋮) → "Install app" / "Add to Home screen"
```
The app icon appears on the home screen and launches without any browser bar.

### Option 3 — Wrap as a real .apk
Use the free PWABuilder by Microsoft:
```
1. Deploy via Option 2 first so the app has a URL
2. Visit https://www.pwabuilder.com
3. Paste your GitHub Pages URL
4. Click "Package for stores" → Android → download
5. Sideload onto any Android phone
```

---

## First-time setup flow

1. Open the app — you'll see a "First-time Setup" card
2. Enter an admin username (default: `admin`) and a password (min 4 chars)
3. Confirm — you're logged in as admin
4. Tap **Logout** if you want others to log in as User
5. After that, the login screen has two tabs: User (name only) and Admin (username + password)

To change admin password later: log in as admin → **More** → **Settings**.

---

## Data privacy

- All data stored in IndexedDB on your device
- Nothing leaves the phone — no analytics, no cloud, no telemetry
- Use **More → Export Full Register** regularly to back up to an Excel file
- Clearing browser data or uninstalling the PWA **deletes everything** — back up first

---

## Browser support

Works on any modern browser: Chrome, Edge, Firefox, Safari, Samsung Internet. Best experience on Chrome / Edge for Android (full install-to-home-screen support).

---

## Customisation hints

- Colours: edit CSS variables at the top of `styles.css` (`--maroon`, `--gold`, etc.)
- App name on home screen: edit `name` and `short_name` in `manifest.json`
- Default admin username: edit the `value="admin"` in the setup input of `index.html`
- Icon: replace files in `icons/` (keep the same filenames and sizes)

If you change anything, bump `CACHE_NAME` in `sw.js` (e.g. `'moi-register-v2'`) so devices fetch the new files instead of serving the old cache.
