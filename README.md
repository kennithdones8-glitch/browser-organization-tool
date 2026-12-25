# Homebase

A Chrome/Edge extension that turns your new tab into a calm dashboard over a painted forest lake that follows the real time of day, with tools for organizing your browsing.

![The dashboard by day](docs/screenshots/b-dashboard-day.png)

![One day at the lake, from dawn to midnight](docs/screenshots/a-day-at-the-lake.png)

More screenshots are in [`docs/screenshots`](docs/screenshots).

## What it does

| Area | Features |
|---|---|
| **Dashboard** (new tab) | Clock and greeting over a living scene that changes through the day (drifting clouds, fireflies at night, birds by day, mouse parallax); search across open tabs, bookmarks, saved pages and quick links (or the web); a dock of quick links; to-do list; notes |
| **Tasks** | Type tasks in plain words: *Call mom tomorrow #home*, *Report fri #work*, *Pay rent every month*, *Dentist next tue*, *Taxes apr 15*. A line under the box shows what Homebase understood. **Today** shows undated, due and overdue tasks; **Upcoming** shows what's scheduled, by day; **All** shows everything. Click a #project to see only that project (new tasks then join it). Click a task to edit it, or the clock button to pick a date. Ticking off a repeating task brings back the next one. Dates are only read from the end, so *Watch Friday Night Lights* stays as it is. |
| **Places and seasons** | In the scene menu (top right), pick a **place**: the forest lake or a coast with sea cliffs and a lighthouse (its beam sweeps after dark). Pick a **season**, or leave it on Auto to follow the date: blossoms in spring, golden trees and falling leaves in autumn, snow in winter. If your weather city is south of the equator, Auto flips the seasons. |
| **Customize** | Scene menu → *Customize layout & colors…* (or type `customize`). Drag panels by their title bar or use their arrows to move them between the three columns, hide the ones you don't use (bring them back from the Hidden row), pick an accent color, and choose clear, normal or solid panels. *Reset layout* goes back to the standard columns, with undo. Press Esc or Done when finished. |
| **Today’s briefing** | Scene menu → *Today’s briefing* (or type `today`): what’s overdue, due today and tomorrow, snoozed tabs coming back, how your daily limits stand, yesterday’s focus and the weather, from your own lists. |
| **Smart features (optional AI)** | Off unless you turn it on: scene menu → *Smart features…* (or type `ai`). Uses the AI model built into Chrome, which runs **on your computer**: nothing goes to an AI company and it’s free. Chrome downloads the model once (a few GB). When it’s on, the briefing is written as a short paragraph, it can suggest projects and dates for tasks that have none (you choose which to apply, with Undo), summarize a saved page in three points (the ✦ button in Read later), and reflect on your week in the review. The AI never changes or deletes anything without your click. It needs Chrome 138 or newer on a computer that can run it; if yours can’t, the option says why and everything else works the same. |
| **Channel** | For the owner of a video channel made with [The Unknown Files](https://github.com/kennithdones8-glitch/youtube) studio: subscribers, views, top videos, the video being made and what’s waiting for approval. It asks the studio on this same computer (127.0.0.1) and nowhere else, and shows the last numbers, with their age, when the studio is closed. Don’t need it? Hide it in *Customize layout & colors…* |
| **Sync** | Optional, off until you turn it on: scene menu → *Sync between computers…* (or type `sync`). **Settings** (quick links, limits, blocked sites, layout, colors, scene, weather city) go through your Chrome account. **Everything** (tasks, notes, saved pages, windows, history too) goes through a folder that Google Drive, OneDrive, Dropbox or iCloud already syncs: pick the same folder on each computer. Changes merge item by item. The newest edit wins and deleted items stay deleted. Folder sync runs while a Homebase tab is open, and *Undo first sync* puts back what you had before. |
| **Command bar** | Press **Ctrl+K** (⌘K on a Mac) or **/** and type a command into the search box: `add Buy milk tomorrow`, `focus 50`, `stop focus`, `limit reddit.com 15 block`, `note Buy stamps`, `save window Trip`, `open Trip`, `close duplicates`, `group tabs`, `sunset`, `zen`, `back up`. Type `help` to see them all. The search box also finds your tasks and saved windows. |
| **Quick links** | Starts with YouTube, Gmail, Google, Maps, Drive and Calendar. Click **Add** for more; click **Edit** to remove links or drag them into a new order |
| **Tabs** | Close duplicate tabs, group tabs by site, save a whole window as a named session and reopen it later |
| **Notes** | Keep as many notes as you like; the tabs above the editor switch between them, **+** starts a new one. Give a note a title, or its first line names it. Write **#tags** anywhere in a note and click one to find everything with that tag. Pin a note to keep it first. Deleting can be undone. Your notes from 1.1 become the first note. |
| **Read later** | Save pages with an optional note from the toolbar popup, the right-click menu, or **Alt+Shift+S**. Put **#tags** in the note (*great read #recipes*) or add them with the tag button, then filter by tag. **Done** moves a page to the **Archive**, where you can still find it, bring it back or delete it. |
| **Weekly review** | Click **Your week in review** under the Time panel (or type `review`). It shows time online, focus time and sessions finished, tasks done, how often you stayed within each daily limit, and your top sites, each compared with the week before. The arrows step back through older weeks. Once a day ends, Homebase keeps a small summary of it (total time, top sites, limits), so your history goes back 90 days instead of two weeks; you can change that to 30 days or a year at the bottom of the review. All of it stays on this computer. |
| **One search** | The search box looks through open tabs, tasks, notes (titles, text and tags), saved and archived pages, quick links, snoozed tabs, saved windows and the pages inside them, and bookmarks. Every word you type has to appear (in any order), and title matches come first. Search **#travel** to see everything tagged travel. |
| **Snooze tabs** | Done with a tab for now? Snooze it from the toolbar popup (moon button) or right-click → *Snooze this tab*. It closes and reopens when you choose: in an hour, later today, this evening, tomorrow, this weekend, next week, or any date and time. You get a notification when it's back. See and cancel snoozed tabs on the dashboard; they also show up in search. |
| **Time report** | The Time panel switches between **Today** and **Week**. Week shows your total, a daily average, how it compares with last week, a bar for each day (hover for that day's total and top site), and your top sites for the week. |
| **Daily limits** | Set a daily limit for any site (hover a site in the Time panel and click the target icon, or *Set a daily limit*). You see progress against it, get a notification when 10 minutes are left and another when time's up. Tick *Block it when I reach the limit* and the site shows a "done for today" page until midnight. In a pinch, *10 more minutes* takes you straight back to the page you were on. |
| **Opens with Chrome** | Every time you start Chrome, Homebase opens as the first tab, in front, after Chrome restores your old tabs (so you never get a duplicate). Also works when Chrome stays running in the background after you close every window (Windows background apps, Edge startup boost, Mac): the next window you open gets the dashboard. Turn it off in the scene menu: *Open when Chrome starts*. |
| **Focus** | 25/50/90-minute (or custom) timer that blocks the sites you choose until it ends. When it's over, a blocked tab offers *Back to your page*. |
| **Your data** | In the scene menu (sun/moon button): *Back up to a file* saves everything to a `.json` file. *Restore from a file* shows what the file holds, then **Merge** (adds what's new and keeps everything you have) or **Replace** (makes Homebase exactly what the file holds). Either way your current data is kept first, so *Undo last restore* puts it back. Use it before reinstalling, or to move to another computer. |
| **Time today** | How long you spent on each site today. It stops counting after a minute without keyboard or mouse, unless the tab in front is playing sound (a video or a call); it never counts while the screen is locked. |
| **Undo** | Deleting a to-do, clearing finished tasks, or removing a saved page, saved window, quick link, snoozed tab or daily limit shows *Undo* for a few seconds. |
| **Touch and keyboard** | On touch screens, the buttons that otherwise appear on hover are always shown. In the dock's Edit mode, the arrow keys move the selected link. |

Shortcuts: **Alt+Shift+H** opens the popup, **Alt+Shift+S** saves the current page. On the dashboard: **/** jumps to search, **Z** hides the panels so you can enjoy the view (or click the mountain icon, top right).

## Install (takes about 30 seconds)

1. Get the code: click **Code → Download ZIP** on GitHub and unzip it somewhere you'll keep it, or `git clone` this repository. (Don't delete the folder later: the browser loads the extension from it.)
2. Open the extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
3. Turn on **Developer mode** (top-right in Chrome, left sidebar in Edge).
4. Click **Load unpacked** and choose the folder that contains `manifest.json` (the top of this repository).
5. Open a new tab. Edge may ask whether to keep the new-tab change: choose **Keep changes**.
6. Optional: click the puzzle-piece icon in the toolbar and pin Homebase.

To update: get the new code (`git pull`, or download the ZIP again into the same folder), then click the reload ↻ icon on the Homebase card. The menu behind the sun/moon button shows which version is running.

## Permissions, and why

- **Read and change data on all websites**: needed so focus mode can redirect blocked sites to the "can wait" page. The extension doesn't read page contents.
- **Tabs, tab groups, bookmarks, search**: for the tab tools and the dashboard search.
- **Storage, alarms, idle**: saving your data, the focus timer, and pausing time tracking when you're away.
- **Notifications**: the "your snoozed tab is back" message, and daily-limit alerts.
- **Favicon**: site icons come from Chrome's own icon store, on your computer, for sites in your history. Sites Chrome has no icon for show a colored letter. If you'd rather see real icons for those too, turn on *Get missing icons from Google* in the scene menu; Google then sees the address of each of those sites.

Everything you save is stored **on this computer** (`chrome.storage.local`). It leaves only in the ways you choose: weather lookups (the city you pick), Google site icons (if you turn that on), and sync (if you turn it on, below). There is no Homebase server.

## About the background

The scene isn't a photo. `lib/scene.js` paints it in code, so it stays sharp at any size and weighs nothing. It's made of five stacked layers that move different amounts with your mouse, which gives it depth.

**It follows the time of day.** Night → blue-hour dawn → sunrise → morning → midday → afternoon → golden-hour sunset → dusk → night, blending smoothly between them and repainting every few minutes.
- The sun rises on the left and sets on the right; at midday it's above the top of the screen so it never sits behind the clock.
- Sunrise and sunset times are estimated from today's date and your time zone (short winter days, long summer ones, daylight saving included). They assume a mid latitude, so they can be off by an hour or so where you live.
- At night the moon crosses the sky in **tonight's real phase**, and lights a silver path on the lake. Fireflies come out after dusk; birds fly by day.
- The glass panels pick up a tint to match the sky.

**Real weather (optional).** Open the scene menu (sun/moon button, top right) and type your city under *Weather*. The scene then matches the sky outside: thicker grey cloud when it's overcast, rain streaks and rings on the lake, falling snow, fog that swallows the far mountains, and lightning flickers in a thunderstorm. A chip next to the date shows the temperature (°F or °C, your choice). It also uses your city's exact sunrise and sunset, so the timing is right wherever you live.
- Weather comes from [Open-Meteo](https://open-meteo.com), a free service with no account. Homebase sends it only the city name you search for, then that city's rounded coordinates every 30 minutes. Turn it off any time from the same menu.
- Preview any weather with `?weather=` on the dashboard address: `clear`, `partly`, `cloudy`, `fog`, `drizzle`, `rain`, `snow` or `storm`. Combine with `?time=`, e.g. `newtab.html?time=21:00&weather=snow`.

**Prefer one look?** Click the sun/moon button (top right) and pin Sunrise, Daytime, Sunset or Night. The popup and the blocked-site page follow the same choice.

**Peek at other times:** open the dashboard with `?time=` and a time, e.g. `chrome-extension://<your extension id>/newtab/newtab.html?time=6:45`. (Find the id on `chrome://extensions`.)

The animation pauses when the tab is in the background or you haven't moved the mouse for 45 seconds, and turns off entirely if your computer has "reduce motion" switched on.

Want different colors? Each moment of the day is a palette near the top of `lib/sky-time.js`; `seasonize()` there recolors the land for each season. Add `?place=coast&season=winter&time=17:00` to the dashboard's address to preview a look without changing your settings.

## How the code is organized

```
manifest.json      The extension's "ID card": name, permissions, which files do what
docs/screenshots/  Pictures used in this README (not part of the extension)
background.js      Runs in the background: time tracking, right-click menu, shortcuts, focus timer end
lib/store.js       Shared helpers: reading/saving data (with a lock, so changes made at the same moment are all kept), URL helpers, a small DOM builder
lib/migrate.js     Data versions: upgrades stored data when a release needs a new shape, and keeps snapshots
lib/backup.js      Back up to a file and restore (merge or replace)
lib/goals.js       Daily limits: progress, alerts, and blocking until midnight
lib/tasks.js       Tasks in plain words: dates, #projects, repeats, and the Today/Upcoming/All views
lib/commands.js    Commands typed in the search box ("focus 25", "add …", "help")
lib/notes.js       Several notes: names, #tags, order
lib/search.js      One search across everything: matching every word and ranking results
lib/analytics.js   Day summaries and the weekly review (lib/analytics-store.js saves them)
lib/layout.js      Panel layout (columns, hidden panels), accent colors and glass strength
lib/sync-core.js   Sync's merging rules: the change journal, newest-wins, deletions
lib/sync-chrome.js Settings sync through your Chrome account, and the change journal (background)
lib/sync-file.js   Sync through a file in a folder you choose (dashboard page)
lib/briefing.js    Today's briefing facts, and checks on AI task suggestions (no AI needed)
lib/ai.js          Optional AI through Chrome's built-in model, on this computer
lib/tabs.js        Duplicates, grouping, saved sessions
lib/snooze.js      Tab snoozing: the preset times, saving a snoozed tab, reopening it when it's due
lib/focus.js       Starting/stopping focus mode and the site-blocking rules
lib/scene.js       The painted background, drawn in code: sky, sun, moon, clouds, birds, and the two places (forest lake, coast) with their seasonal touches
lib/weather.js     Real weather: city search, fetching the forecast, and turning it into what the scene draws
lib/sky-time.js    Time of day: sunrise/sunset estimate, moon phase, and the color palette for each part of the day
lib/scene.css      Layering, cloud drift, grain and vignette for the scene
lib/ui.js          Line icons and site icons
lib/base.css       Theme: colors, glass panels, buttons, the serif font
fonts/             Instrument Serif (free, SIL Open Font License, see LICENSE-OFL.txt)
newtab/            The dashboard page
popup/             The small window from the toolbar button
blocked/           The page you see when a site is blocked
tests/             Automated tests (see "Testing" below); not part of the extension
icons/             Toolbar and store icons
```

## Ideas for next steps

- A tomorrow forecast on hover over the weather chip
- Snooze a whole window, or repeat a snooze ("every Monday morning")
- Different limits for weekdays and weekends
- Tags and folders for Read later

## Your data: the fine print

- Everything stays in your browser (`chrome.storage.local`). Nothing is sent anywhere except the weather lookups, the optional Google site icons, and the optional sync described here.
- **Sync, if you turn it on.** Settings go through your Chrome account's own sync (Google stores them as part of your Chrome data, the same as your bookmarks). The sync folder holds a plain-text copy of your lists, notes, settings and history in `homebase-sync.json`; whoever can open that folder (and your cloud drive's company) can read it. Turning sync off stops it; the file stays until you delete it.
- **Smart features, if you turn them on**, run on Chrome's built-in model on this computer. Your text isn't sent to an AI company. *Summarize* downloads the saved page again (without your cookies) to read its text.
- How sync merges: every change notes when it happened. When copies meet, each item's newest version wins, and an item deleted after its last change stays deleted (deletions are remembered for 30 days). Per-day numbers like time history keep the larger value. Things deleted before you turned sync on aren't known as deleted, so the first sync can bring them back from the other computer; the first sync can be undone from the Sync window.
- Homebase records a data version. When an update needs your data in a new shape, it converts it once and keeps a snapshot of what you had first (the last two are kept).
- If stored data is ever damaged, Homebase sets it aside (as `quarantine:<name>`) and starts that panel fresh instead of crashing. Nothing is deleted.
- A backup file contains your lists, notes, settings and two weeks of time history, in plain JSON. Keep it somewhere private.

## Testing

You don't need any of this to use Homebase. It's for checking changes before a release.

The tests need [Node.js](https://nodejs.org) 22 or newer. Install the test tool once:

```bash
npm install
```

```bash
npx playwright install chromium
```

Then run the unit tests (fast, no browser) and the browser tests (they open Chromium with Homebase loaded, in a throwaway profile, a few minutes in total):

```bash
npm test
```

Some things can only be checked in your real browser (a real restart, sleep, notifications). Those are in [`tests/MANUAL.md`](tests/MANUAL.md).

## Snoozed tabs: the fine print

- Homebase checks once a minute, so a tab can come back up to a minute after its time.
- If Chrome is closed when a tab is due, it comes back the next time you open Chrome.
- A tab only leaves the snoozed list once it has actually reopened. If reopening fails, Homebase tries again the next minute (up to 5 times, after which it waits in the list for you).
- Snoozing the last tab in a window leaves a new tab behind, so the window doesn't close.
- Only regular web pages can be snoozed (not settings pages or the dashboard itself).
