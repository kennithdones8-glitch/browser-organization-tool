# Homebase

A Chrome/Edge extension that turns your new tab into a calm dashboard over a painted forest lake that follows the real time of day, with tools for organizing your browsing.

![The dashboard by day](docs/screenshots/b-dashboard-day.png)

![One day at the lake, from dawn to midnight](docs/screenshots/a-day-at-the-lake.png)

More screenshots are in [`docs/screenshots`](docs/screenshots).

## What it does

| Area | Features |
|---|---|
| **Dashboard** (new tab) | Clock and greeting over a living scene that changes through the day (drifting clouds, fireflies at night, birds by day, mouse parallax); search across open tabs, bookmarks, saved pages and quick links (or the web); a dock of quick links; to-do list; notes |
| **Quick links** | Starts with YouTube, Gmail, Google, Maps, Drive and Calendar. Click **Add** for more; click **Edit** to remove links or drag them into a new order |
| **Tabs** | Close duplicate tabs, group tabs by site, save a whole window as a named session and reopen it later |
| **Read later** | Save pages with an optional note from the toolbar popup, the right-click menu, or **Alt+Shift+S** |
| **Snooze tabs** | Done with a tab for now? Snooze it from the toolbar popup (moon button) or right-click → *Snooze this tab*. It closes and reopens when you choose: in an hour, later today, this evening, tomorrow, this weekend, next week, or any date and time. You get a notification when it's back. See and cancel snoozed tabs on the dashboard; they also show up in search. |
| **Time report** | The Time panel switches between **Today** and **Week**. Week shows your total, a daily average, how it compares with last week, a bar for each day (hover for that day's total and top site), and your top sites for the week. |
| **Daily limits** | Set a daily limit for any site (hover a site in the Time panel and click the target icon, or *Set a daily limit*). You see progress against it, get a notification when 10 minutes are left and another when time's up. Tick *Block it when I reach the limit* and the site shows a "done for today" page until midnight. In a pinch, *10 more minutes* takes you straight back to the page you were on. |
| **Opens with Chrome** | Every time you start Chrome, Homebase opens as the first tab, in front, after Chrome restores your old tabs (so you never get a duplicate). Also works when Chrome stays running in the background after you close every window (Windows background apps, Edge startup boost, Mac): the next window you open gets the dashboard. Turn it off in the scene menu: *Open when Chrome starts*. |
| **Focus** | 25/50/90-minute (or custom) timer that blocks the sites you choose until it ends |
| **Time today** | How long you spent on each site today (stops counting when you're away from the computer) |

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
- **Notifications**: the "your snoozed tab is back" message.

Everything you save is stored **only on this computer** (`chrome.storage.local`). The one outside request: site icons are loaded from Google's public favicon service, which receives just the site's address (like `https://youtube.com`), never full page URLs or your data. To turn that off, make `faviconUrl` in `lib/store.js` return `''`, and colored letters are shown instead.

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

Want different colors? Each moment of the day is a palette near the top of `lib/sky-time.js`.

## How the code is organized

```
manifest.json      The extension's "ID card": name, permissions, which files do what
docs/screenshots/  Pictures used in this README (not part of the extension)
background.js      Runs in the background: time tracking, right-click menu, shortcuts, focus timer end
lib/store.js       Shared helpers: reading/saving data, URL helpers, a small DOM builder
lib/tabs.js        Duplicates, grouping, saved sessions
lib/snooze.js      Tab snoozing: the preset times, saving a snoozed tab, reopening it when it's due
lib/focus.js       Starting/stopping focus mode and the site-blocking rules
lib/scene.js       The painted background, drawn in code (sky, sun, moon, clouds, mountains, lake, forest, fireflies, birds)
lib/weather.js     Real weather: city search, fetching the forecast, and turning it into what the scene draws
lib/sky-time.js    Time of day: sunrise/sunset estimate, moon phase, and the color palette for each part of the day
lib/scene.css      Layering, cloud drift, grain and vignette for the scene
lib/ui.js          Line icons and site icons
lib/base.css       Theme: colors, glass panels, buttons, the serif font
fonts/             Instrument Serif (free, SIL Open Font License, see LICENSE-OFL.txt)
newtab/            The dashboard page
popup/             The small window from the toolbar button
blocked/           The page you see when a site is blocked
icons/             Toolbar and store icons
```

## Ideas for next steps

- A tomorrow forecast on hover over the weather chip
- Sync across computers (`chrome.storage.sync`, with limited space)
- Snooze a whole window, or repeat a snooze ("every Monday morning")
- Different limits for weekdays and weekends
- Tags and folders for Read later
- Export/import your data as a backup file

## Snoozed tabs: the fine print

- Homebase checks once a minute, so a tab can come back up to a minute after its time.
- If Chrome is closed when a tab is due, it comes back the next time you open Chrome.
- Snoozing the last tab in a window leaves a new tab behind, so the window doesn't close.
- Only regular web pages can be snoozed (not settings pages or the dashboard itself).
