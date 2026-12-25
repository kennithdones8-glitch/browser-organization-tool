# Manual checks before a release

Automated tests run Chromium in a throwaway profile, so they can't cover everything. Before tagging a release, check these in your real Chrome (and Edge, if you use it), with Homebase loaded from this folder.

1. **Real restart.** Quit Chrome completely, then start it. The dashboard is the first tab, in front, and appears only once.
2. **Background mode.** Close every window without quitting (Windows: Chrome keeps running in the tray; Edge: startup boost). Open a window. The dashboard appears.
3. **Upgrade with your data.** Before updating, *Back up to a file*. Update the folder, click ↻ on the Homebase card. Your links, to-dos, notes, saved pages, snoozed tabs and limits are all there; the menu shows the new version.
4. **Focus across a reload.** Start a 25-minute focus session, then click ↻ on the Homebase card. Blocked sites are still blocked, and the session still ends on time.
5. **Sleep.** Start tracking (browse a site), put the computer to sleep for 10+ minutes, wake it. The Time panel adds at most 3 minutes for the gap.
6. **Watching video.** Play a 5-minute video without touching the mouse or keyboard. The Time panel adds about 5 minutes for that site. Then pause it and leave the computer: counting stops after a minute. Lock the screen while a video plays: nothing is counted.
7. **Notifications.** A snoozed tab coming back and a daily limit's 10-minutes-left alert both appear as system notifications, and clicking them goes to the right place.
8. **Restore on another computer.** Restore a backup file into a fresh install with **Replace**. Everything matches. Then *Undo last restore*.
9. **Right-click.** On a web page: *Save page to Read later* and *Snooze this tab* are there. On `chrome://settings`: they aren't.
10. **Site icons.** Sites you've visited show their real icons; a site you've never visited shows a colored letter. Turning on *Get missing icons from Google* fills those in.
