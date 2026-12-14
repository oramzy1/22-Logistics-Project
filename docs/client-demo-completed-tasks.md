# 22 Logistics — Completed Tasks: Demo Recording Reference

Source: *22 Logistics Task Manager* (rows marked ☑ Done).
Use this as the shot list while recording. Scenes follow the order a customer actually moves through the app, so the recording can be done in one continuous take per scene.

**Before you record**
- Fresh install of the customer app (for the icon/launch shot) and the Driver app signed in on a second device.
- Admin portal open in a browser, signed in.
- Customer account with no active trip, plus one trip already **In Progress** (for the extension and upgrade scenes).
- Record at a time of day when the 2-hour rule visibly greys/blocks some times (e.g. late morning).

---

## Scene 1 — First impression and branding
**Where:** phone home screen → open the customer app.

| Task completed | What to show |
|---|---|
| Review the appearance of the app after download and on opening | Install/open from the home screen |
| Correct 22 Logistics logo is used | Logo on launch and on the home screen header |
| Review the app icon on the customer's phone | Pause on the icon on the home screen |
| Replace any incorrect logo with the approved logo | Same shot — the approved logo throughout |
| First interface reviewed with the Schedule Planner direction | Home screen: planner-style layout |

## Scene 2 — Schedule-first home screen and language
**Where:** customer app → Home tab, then the tab bar.

| Task completed | What to show |
|---|---|
| Position 22 Logistics as a Premium Mobility Scheduling Platform | Overall home screen |
| Replace "Book" with "Schedule" throughout | Point out button and tab labels |
| Book Ride → Schedule Journey / Schedule Ride | Main call-to-action |
| Bookings → My Schedules | Tab bar label |
| Book Now → Schedule Now | Buttons on package cards |
| Booking History → Schedule History | History section |
| Language aligns with the brand identity | Narrate over the above |
| Add "Today's Schedule" | Today's Schedule card on Home |
| "Schedule your next journey" | Home heading |
| Multi-Day Schedule option | Package grid |
| Short description beneath each option | Package grid descriptions |
| Fixed prices displayed clearly | Prices on each package |
| Airport Pickup & Drop-off option | Airport package |
| Fuel included for standalone airport schedules | "Fuel included" label on airport package |
| Vertical schedule layout reviewed | Scroll the schedule list vertically |

## Scene 3 — Appearance and account
**Where:** customer app → Account tab.

| Task completed | What to show |
|---|---|
| Keep Dark Mode as the default | App opens in dark mode |
| White/Light Mode available from settings | Toggle to light mode, show a screen, toggle back |
| Dark Mode — Default / White Mode — Optional | Narrate over the toggle |
| Refer a Friend in the account/profile section | Tap Refer a Friend |
| Switch from Individual Mode to Business Mode | Switch mode in Account |

## Scene 4 — Scheduling a standard ride (time rules)
**Where:** customer app → Schedule tab, choose a 3/6/10-hour package.

| Task completed | What to show |
|---|---|
| 2-hour advance scheduling enforced through pickup times | Try a time inside 2 hours → it is refused |
| Pickup time not restricted to hourly intervals | Pick e.g. 10:35 |
| Proper clock/time picker with hours and minutes | Open the time picker |
| Times inside the 2-hour window are blocked | Same attempt as above (alert appears) |
| Customer doesn't work out their own drop-off time | Expected drop-off time shown automatically |
| Flexible timing system | Narrate |
| 7:00am earliest operating time | Try a time before 7:00am → refused |
| 10:00pm closing time | Try a slot that would run past 10pm → refused |
| Drivers are NOT selectable by customers | Note there is no driver picker in the flow |

## Scene 5 — Add-ons: fueling and trip extension
**Where:** Schedule tab add-ons → Confirmation → Payment.

| Task completed | What to show |
|---|---|
| Fueling as an Add-On | Select Fueling |
| Schedule + Fueling | Show both on the summary |
| Customer can pay for fueling as part of the schedule | Fuel line on the payment summary |
| Customer sees the updated fueling price | Fuel amount matching the admin price (Scene 9) |
| Trip Extension available as an Add-On | Extension add-on |
| Base schedule cost | Confirmation breakdown |
| Add-On costs | Confirmation breakdown |
| Fueling cost where applicable | Confirmation breakdown |
| Total amount | Confirmation breakdown |

## Scene 6 — Airport schedules
**Where:** Schedule tab → Airport Schedule.

| Task completed | What to show |
|---|---|
| Airport services separated into the right options | Service selector |
| Customer selects the airport service | Tap each option |
| Airport Pickup | Option 1 |
| Airport Drop-Off | Option 2 |
| Airport Round Trip | Option 3 |
| Standard Scheduled Ride remains separate | Go back to show the hourly packages |
| Airport-specific options shown instead of location fields | No interstate/intra-state fields on airport |
| Interstate/Intra-state fields not shown unnecessarily | Same shot |
| Port Harcourt LGA / PHALGA | Area selection |
| Obio-Akpor LGA | Area selection |
| Outside these areas | Out-of-area fee appears on the summary |
| Airport schedules already include fueling (not a separate charge) | No separate fuel charge; "included" label |
| Fueling automatically included | Same summary |

## Scene 7 — During a trip: extension and airport stopover
**Where:** customer app → Live tab, on the trip that is In Progress.

| Task completed | What to show |
|---|---|
| System assesses whether enough time remains | Open Extend / Upgrade on the live trip |
| Intelligently assesses remaining ride time | Remaining time shown |
| Extension selectable, subject to the 10pm restriction | Options offered stop at 10pm |
| System calculates whether an extension is permissible | Try an extension past 10pm → refused |
| Prevents extension beyond the operating period | Same attempt |
| Prevents an airport stopover that can't fit the remaining schedule | Upgrade to airport only offered if it fits |

## Scene 8 — Driver app receives the full trip details
**Where:** Driver app, right after paying in Scene 5/6.

| What to show | Why |
|---|---|
| New request appears immediately in the ride pool | Schedules reach drivers as soon as they're paid |
| Request card shows the service: Airport Pickup / Drop-off / Round Trip, Multi-day, or hours | Airport service type now visible to drivers |
| Active trip details: airport service, multi-day type, days/time slot | Full booking data on the driver side |

## Scene 9 — Admin portal
**Where:** Admin portal in the browser.

| Task completed | What to show |
|---|---|
| Admin can update the current fuel price | Settings → Fueling prices; change, save |
| Customer sees the updated price | Back to the customer app summary (Scene 5) |
| Booking detail shows the full schedule | Bookings → open the booking: service, fueling, promo, area |
| New schedule appears live | Dashboard / Live Trips update without refresh |

---

## Items to confirm before showing the client

These are ticked ☑ in the sheet, but their Status column still says **Not Started**. They appear to be built, so they are in the scenes above, but update the sheet so the client doesn't see a contradiction:

- Legal documents accessible from the app, readable before using the service → *Account → Legal* (add to Scene 3)
- Flexible customer-selected pickup times; Expected drop-off time; Remaining ride time; Extension availability; Airport stopover feasibility; 10pm operational restriction → Scenes 4 and 7
- "Makes the app feel more sophisticated"; Schedule Ride; Multi-Day; Airport Schedule → Scenes 2 and 6

Also ticked but **Blocked**: "Review the current driver-search process". Not a feature to demo as such; Scene 8 shows the answer in the sheet's note (drivers get the request immediately, there is no search step).

**Left out (not done):** splash screen review, schedule-planner first interface, fixed litre-based fuel calculation, missing-field highlighting, ride countdown, trip start re-timing, 1-hour/30-minute end-of-ride alerts, greying out restricted times in the native picker, 10 Hours item, Airport Stopover add-on.
