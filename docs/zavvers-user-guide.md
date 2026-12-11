# Zavvers User Guide

For cleaners and supervisors using Zavvers on Android and iPhone. Use this guide to find your assigned work, record your shift, save inspection photos, and review your work records. It describes the mobile app version 1.0.2 in this project. Some screens and phone prompts use the spelling **Zevvers**.

Use the [Quick Start Guide](./zavvers-quick-start.md) for your first shift, the [Staff Training Checklist](./zavvers-staff-training-checklist.pdf) for practice and the [Manual Screenshot List](./zavvers-manual-screenshot-list.md) when preparing training material.

## 1. Introduction

Zavvers is the mobile work app for cleaning staff. It shows assigned jobs and lets workers record their own work time, breaks and checklist activity. It also provides access to site information, job history, invoices and availability.

| Role on this project | What you do in the app |
| --- | --- |
| Cleaner | Start and end your own shift, record breaks, tick your tasks and use the inspection cards when needed. |
| Project supervisor | Use the same shift tools, make sure your supervisor Timesheet has both inspections, and select the job outcome when closing it. |

Your assignment on the particular project controls whether you see **“Completion Status”**. A staff member with a Supervisor account can still have the cleaner workflow on a project where they are assigned as a cleaner.

## 2. Getting Started

1. Install the current Android or iPhone build using the installation instructions from your Zavvers administrator. Ask for the approved APK or installation link on Android, or the TestFlight invitation or approved installation link on iPhone, as applicable.
2. Open the app and have your staff username and password ready.
3. Allow the phone permissions you need when the app asks. If you previously denied a permission, open the app’s page in your phone settings and enable it there.

| Permission or connection | When you need it |
| --- | --- |
| Location while using the app | Enable your phone’s **Location Services** and allow precise location for Zavvers. The app uses this to verify the site when you start work or end a break. |
| Background location | Allow location in the background for active-shift tracking when you switch apps or lock the phone. On iPhone, look for **“Always”** and enable **“Precise Location”**. On Android, permit background access, often shown as **“Allow all the time”**, and enable precise location where offered. |
| Camera | Allow camera access when using **“Take Photo”**. |
| Photos or media | Allow photo library access when using **“Upload Photo”** or **“Choose from Gallery”**. |
| Internet | Use Wi-Fi or mobile data to sign in, load jobs and media, save shift actions and inspections, open invoice details, and submit availability. Confirmed location events can wait on the phone for a connection. |

## 3. Login

1. Enter your **“Username”** and **“Password”**. Tap the eye icon if you need to check what you typed.
2. Tap **“SIGN IN”**. Successful sign-in opens **Home**.
3. If a field is blank, the app asks you to enter your username or password. For **“Invalid username or password.”**, check your staff credentials and contact your administrator if you still cannot sign in. For **“Unable to connect to the login service.”**, check your connection and try again.
4. To log out, open **Home**, tap the three-dot menu and choose **“Sign Out”**. End your shift first. App sign-out stops tracking on your phone and returns you to the login screen. Use the Timesheet end action to record the end of your work.

## 4. Home Screen

- **“Today’s Jobs”** shows the count of today’s visible assignments. The **“Current Job”** card prioritises a job in progress, then shows the first pending job for today.
- Tap **“View Job”** to open the details of a pending current job. Tap **“Resume Job”** to return to an active Timesheet.
- **“Next Jobs”** lists the remaining jobs for today followed by upcoming jobs. Check the date on each card.
- A job with a completed record for you drops off Home and can be opened in **“History”**. An incomplete job can still appear as **“Pending”** on Home. Use **“History”** to confirm its recorded outcome.
- **“No jobs found today.”** means Home has no visible job for today. Check **“Next Jobs”** for future work and **“History”** for work you already finished.

## 5. Assigned Jobs

1. Tap **“Jobs”** in the bottom navigation to open **“Assigned Jobs”**. It lists your visible past, current and future assignments in date and start-time order.
2. Tap the date control to open the calendar, then tap a day. The current app changes the **“Selected”** date label while keeping the jobs list as it was. Read the date printed on each job card to find the correct assignment.
3. Tap **“View Job”** on the card you want. For an in-progress job opened through **Jobs**, use **“View Existing Timesheet”** on Job Details. From Home, **“Resume Job”** opens that Timesheet directly.

| Status | What it means here |
| --- | --- |
| **“Scheduled”** | The assignment has no active or ended-incomplete record shown on the Jobs card. |
| **“In Progress”** | An active Timesheet is available for your assignment. |
| **“Incomplete”** | An ended record is marked incomplete. The assignment can remain in Jobs and its saved record is available in History. |
| **“Completed”** | Completed records are listed in History. The current Jobs list filters these assignments out. |

## 6. Job Details

1. Check the **project code**, **project title**, type, **date** and **“Location”** address. Use the project code and date together when asking about an assignment.
2. Check **“Start Time”** and **“Hours Assigned”**. Home and Jobs cards show the start and end times for timed jobs. Job Details shows the start time and planned duration. When a job is marked **“Any Time”**, that label replaces the time range on its card and the start time on Job Details.
3. Read **“Property Condition”** and any **“Property Condition Remarks”**. Open the gallery to review the administrator’s photos or videos. See [Property Condition](#15-property-condition).
4. In **“Staff Allocation”**, read the supervisor’s name. Tap the **“+”** count to see the assigned cleaners. The Timesheet also has an **“Assigned Team”** section.
5. Review **“Tasks”** and any task descriptions. A job you have yet to start normally shows the checklist as a preview. Use the active Timesheet to record your work.

Job Details displays a **“Scheduled”** badge. Use the Jobs card or History to check the recorded status.

## 7. Location and GPS

The work zone, also called a geofence, is the area set for your project. It can be a circle around the site or a boundary drawn around the property. Zavvers uses your phone’s GPS to check whether you are inside before starting a shift or ending a break. During an active shift it can record confirmed exits and returns.

1. At the site, open Job Details and tap **“Enable Location”**. Keep the app open while it checks your location.
2. Look for **“Inside Work Zone”**. **“Distance”** shows the approximate distance from the site point in metres when available. It can be blank, for example if a polygon has no site point to measure from. The app also considers the reported GPS accuracy and the actual boundary.
3. If you are clearly outside, move inside the permitted area. If you are near the edge or GPS accuracy is low, move farther inside the work zone. Where possible, stand in an open area within the zone and wait for a better reading before retrying.
4. During the shift, check **“Location Tracking”** and **“GPS Test”** on the Timesheet. If tracking reports a problem, use **“Phone Settings”** if available, enable the required permissions or Location Services, return to Zavvers and tap **“Retry Tracking”**.

With background permission, Zavvers can continue receiving location while the phone is locked or another app is open. Keep the app running in the background. Swiping it away stops continuous tracking. Reopen the active job after a restart and check tracking. Phone settings, battery saving and delayed GPS can cause gaps. If the app receives no reliable GPS reading for a movement, that crossing may be missing from the log.

The current zone can become unknown after a reading ages out. A **“GPS Stale”** message asks you to reopen the app and check location. **“Sync Pending”** means recorded location updates are waiting to upload. Reconnect and reopen the app so it can retry.

## 8. Starting a Job

1. Confirm the job date and address in **Home** or **Jobs**. For timed work, use the assignment’s displayed start time to plan your arrival. **“Any Time”** identifies a flexible time assignment for the displayed date. It still requires site verification.
2. At the site, tap **“View Job”**, then **“Enable Location”** if the site has yet to verify.
3. When **“Inside Work Zone”** appears, tap **“START JOB”**. The button becomes available after location verification. The app checks GPS again before signing you into a new Timesheet.
4. Wait for the Timesheet and check **“Sign In”** and **“Location Tracking”**. Allow background location if prompted. To return to an existing shift, use **“Resume Job”** or **“View Existing Timesheet”**.

**Scheduled start rules require confirmation.** Job Details enables **“START JOB”** based on GPS and loading state. The server decides whether to accept sign-in. The exact early or late start window, including any additional rules for **“Any Time”** jobs, requires confirmation against the live service. Contact your supervisor if a correctly dated assignment is refused after location verifies.

If the app says the shift started but its verified GPS could not be saved, reopen the assignment and check whether it already has an active Timesheet before trying again.

## 9. Timesheet

The Timesheet is your record for this shift. It shows your project, schedule information, property condition and the names of assigned staff.

| Section | What to look for |
| --- | --- |
| **“Time Started”** and **“Sign In”** | Your sign-in time and the elapsed hours, minutes and seconds since sign-in. The elapsed timer includes break time. Breaks and saved working hours are shown separately. |
| **“Break”** | The count of recorded breaks and the current break action. |
| **“Location Tracking”** and **“GPS Test”** | Tracking status, zone, last update, distance and accuracy when available. Use the status to tell whether the live position is current. |
| **“Tasks”** and **“Assigned Team”** | The cleaning checklist, recorded completions and the people assigned to the project. |
| **“Inspections”** | Open **“Pre Inspection”** or **“Post Inspection”**. The cards show photo counts and any saved remarks. |
| **“Work & Location Logs”** | Saved shift activity such as sign-in, breaks, verified zone entries and exits, and location service changes when recorded. Entries can show **“Inside”**, **“Outside”** or **“Unknown”**. |

## 10. Tasks

1. In the active Timesheet, find the task you worked on and tap its checkbox.
2. Check that your checkbox is ticked and that your name appears under **“Completed by”**.
3. If another worker has already completed the same task, you can still tick it for yourself. The row can show **“Completed by”** with your own checkbox empty until you add your tick.
4. To undo your own completion, tap your checked task again. Your name and checkmark are removed. Other workers’ completions stay saved. A task remains completed for the team while at least one worker’s completion remains.

If the app shows **“Task Update Failed”**, check your connection, reopen the active Timesheet and check the saved state before retrying.

## 11. Pre-Inspection

1. Once the Timesheet starts, tap **“Pre Inspection”** in **“Inspections”** to record the site condition before cleaning.
2. Tap **“Take Photo”** to use your camera or **“Upload Photo”** to select existing photos. You can also tap **“Add Photo”**, then choose **“Take Photo”** or **“Choose from Gallery”**. The gallery picker can select multiple images. Each inspection holds up to 10 photos.
3. Wait for the upload confirmation. Tap any photo thumbnail to open the full-screen viewer. Use the arrows or thumbnail strip to move between photos and tap **×** to close.
4. Add optional **“Remarks”**, up to 500 characters. To remove a photo, use the small **×** on its tile, then tap **“SAVE”** to apply the removal. Uploads start when you take or select photos. **“SAVE”** applies remarks and pending removals and returns you to the Timesheet.
5. Check the **“Pre Inspection”** card for its saved photo count. The project supervisor needs at least one pre-inspection photo on their own Timesheet to close either outcome. Cleaner **“END SHIFT”** has no standard inspection-photo gate.

## 12. Post-Inspection

1. When cleaning is finished and before final confirmation, tap **“Post Inspection”** in the Timesheet.
2. Use **“Take Photo”** or **“Upload Photo”** to show the site condition after cleaning. Wait for the upload confirmation. You can save up to 10 photos for this inspection.
3. Open any thumbnail to check the full-screen image. Use the arrows or thumbnail strip to see the other photos.
4. Add optional **“Remarks”**, up to 500 characters, and tap **“SAVE”**. Confirm the **“Post Inspection”** card shows the expected count.
5. The project supervisor needs at least one post-inspection photo on their own Timesheet to close it, even if selecting **“Incomplete”**. Inspection screens accept still photos.

## 13. Ending a Job

1. End any active break. Check that your work and inspection photos are saved.
2. On your Timesheet, tap **“END / COMPLETE JOB”** if you are the assigned project supervisor. Choose **“Complete”** when the job is finished or **“Incomplete”** when it is unfinished. Both choices sign out the supervisor when accepted and save the selected outcome.
3. If you are working as a cleaner on the project, tap **“END SHIFT”**. Review your personal Timesheet. The **“Completion Status”** choice is available to the assigned project supervisor. A cleaner’s ended shift can appear as **“Completed”** in their own History while the project supervisor records the job outcome independently.
4. Tap **“CONFIRM”**. When **“Final Security Check”** asks about the windows and doors, tap **“YES, ALL SECURED”** after checking them. Tap **“NO, GO BACK”** if you need to finish securing the property. **“CANCEL”** on the review screen returns you to the Timesheet.
5. For a supervisor’s review, Zavvers verifies at least one saved **Pre Inspection** image and one saved **Post Inspection** image after the security confirmation. If a photo is missing, return to the Timesheet, open the needed inspection, add the image and repeat the end steps.
6. When the save succeeds, Zavvers opens **History** and stops tracking for the ended shift. If the save fails, your shift can remain active. Restore the connection and retry, especially if location updates are still waiting to sync.

The heading **“Inspection photos required”** accompanies these messages.

| Missing photos | Message shown |
| --- | --- |
| Both inspections | “Please upload pre-inspection images and post-inspection images before ending this job.” |
| Pre Inspection only | “Please upload pre-inspection images before ending this job.” |
| Post Inspection only | “Please upload post-inspection images before ending this job.” |

If the app cannot read one of the inspections, it shows **“Unable to verify the inspection photos. Please try again.”** Reopen the inspection and check the saved photos after reconnecting.

## 14. Breaks

1. In the active Timesheet, tap **“+ START BREAK”**. Zavvers tries to record your location. It can save the break with an unknown location if it cannot get a usable GPS reading, provided it can reach the server. A confirmed outside reading can also be recorded when the break starts.
2. To resume work, return to the site and tap **“END BREAK”**. A recent, reliable reading must confirm you are inside the work zone.
3. If the app reports that you are outside, return inside the zone. If it times out, reports uncertain GPS, or cannot access location, keep the Timesheet open, turn on Location Services, allow precise location and retry. The break stays open until the end action succeeds.
4. Check the **“Work & Location Logs”** for recorded break events and their location information when available.

## 15. Property Condition

The administrator adds property condition photos and videos for the site. Cleaners and supervisors can view them in the app. Use the separate inspection cards to upload your own work photos.

1. Find **“Property Condition”** in Job Details or the Timesheet. The historical job view also offers property media for your authorised job record.
2. Tap a preview or **“View Property Condition”** to open the full-screen gallery. Use the arrows or thumbnail strip to switch items. Select a video and use its playback controls. Tap **×** to close.
3. Read **“Property Condition Remarks”** on Job Details or the active Timesheet when supplied. The historical Property Condition card opens media currently attached to the project. Saved inspection remarks appear separately under **“Pre Inspection”** and **“Post Inspection”**.

Private property media in Supabase opens through a signed URL, a temporary link issued when the app checks your access. If a preview or video fails to open, reconnect and reopen the job or gallery to try again. **“No image or video uploaded”** appears when the card has no displayable files. If you expected files, reopen the screen and ask your supervisor or administrator to check the upload if the message persists.

## 16. Job History

1. Tap **“History”**. Choose **“All”**, **“Completed”** or **“Incomplete”**. Search by job code, title, type or address, or use **“All Dates”**, **“This Week”**, **“This Month”** or **“Month Range”**.
2. Tap the job card to open its saved record. Review the date, address, sign-in and sign-out times, breaks, total working hours, team, saved activity, inspections and tasks. History is read-only.
3. Tap an inspection thumbnail or the **“+”** count to open the saved photos. Use the arrows to browse. If previews fail, tap **“Retry photo previews”**. The displayed count and previews can differ temporarily if a preview cannot load.

Some older records show current team assignments as a fallback. Check the label under **“Assigned Team”** before relying on that list as the team that worked the old shift. History can also show a simplified task completion summary. The active checklist shows the live multi-user names.

## 17. Invoice

1. In **“History”**, select the checkboxes on one or more **“Completed”** cards. An **“Incomplete”** card can display a rate and amount. Invoice selection is available only on **“Completed”** cards. To select all eligible results currently displayed, use the three-dot menu and **“Select Visible Jobs”**.
2. Tap **“Invoice”** in the selection banner or **“Generate Invoice”** in the three-dot menu. The action appears when you have at least one eligible record selected. If you change filters, check the selected count because prior selections can remain. Use **“Clear Selection”** to start over.
3. Review the invoice date, invoice period and generated **“Reference”**. The PDF and printout use the reference shown in this preview. Opening a fresh preview creates a new reference.
4. Check **“FROM”** for your worker details and **“BILL TO”** for Zavvers’ company details. Review **“Work Records”** for the job reference, site address, date, billable hours, hourly rate and line amount. In the current History flow, billable hours come from the recorded worked hours. Amounts are in AUD.
5. Check **“PAYMENT DETAILS”** for your BSB and account number. Worker name, address, phone, email and ABN come from your worker profile. Optional fields can say **“Not provided”**. Ask your administrator to correct missing or incorrect details. Use **“Change Selection”** to remove the wrong work record.
6. Tap **“PRINT / SAVE PDF”** or the printer icon. Choose **“Save / Share PDF”** to open the phone’s share sheet or **“Print”** to open the system print dialog. Choose where to save or whom to share with. The app prepares the invoice locally for you to export.

The invoice requires valid completed work records for the signed-in worker. A profile load failure or invalid selection can make the invoice unavailable. Return to History, reconnect and select the records again.

## 18. Availability

1. Tap **“Availability”** and check the dates for **“Week 1”** and **“Week 2”**. The screen opens the two-week period that starts two Mondays after the Monday of the current week.
2. Tick each day you can work. To share times, type them into **“Availability note”**, for example **“Available 8 am to 1 pm”**. Notes are optional and can contain up to 500 characters. Clearing a day also clears its note.
3. Use **“Repeat availability next week”** if Week 2 matches Week 1. This mirrors the selected days and notes. Turn it off to edit Week 2 separately.
4. Tap **“SUBMIT AVAILABILITY”**. If you need to update the same period while it is open, change the days or notes and tap **“RESUBMIT AVAILABILITY”**. **“Editing closed”** means the saved period is read-only.
5. Check the result after submitting. The app attempts to sync available days as all-day entries on the configured Google Calendar. Times typed in the note travel as text. **“Availability saved”** with a pending sync message means the app saved your availability. Resubmit while editing is open to retry the calendar sync. If the app says only one week saved, keep your entries and resubmit to retry the remaining week.

## 19. Common Error Messages and Troubleshooting

| Message or symptom | What to do |
| --- | --- |
| **“Location permission denied.”** or **“Permission Required”** on the tracking card | Allow location for Zavvers in phone settings. Enable precise and background access for active-shift tracking, then tap **“Retry Tracking”** if offered. |
| **“Location Services are disabled.”** or **“Location Off”** | Turn on the phone’s Location Services. Reopen Job Details or your Timesheet and retry. |
| GPS capture timed out, **“GPS Stale”** or uncertain GPS | Stay inside the site area, move to a spot with a clearer view of the sky, and keep the app open while it waits for a new reading. Retry **“Enable Location”**, **“Retry Tracking”** or **“END BREAK”** as appropriate. |
| **“You are outside the permitted work zone.”** or a similar polygon message | Check the job address and move within its allowed boundary. Wait for **“Inside Work Zone”** before trying to start or resume from a break. |
| **“Site coordinates or radius missing - contact the administrator.”** | Ask your administrator to check the work zone for that project. |
| Job start refused or Timesheet fails to load | Verify your assignment date and connection. Reopen it from **Home** or **Jobs**. If it shows **“Resume Job”**, use that to check the existing shift. If it still fails, give your supervisor the project code, date and exact message. |
| Missing pre-inspection or post-inspection images | Open the missing inspection on the supervisor’s Timesheet, upload at least one photo, confirm the count and retry ending the job. See [Ending a Job](#13-ending-a-job) for the exact messages. |
| **“Upload Failed”** or camera/photo permission denied | Grant the permission for the source you chose and reconnect. Reopen the inspection to check which images saved before retrying a multi-photo upload. |
| Session expired | Return to login and sign in again. Reopen your assignment and check for an existing active shift before tapping **“START JOB”**. |
| Network error or **“Sync Pending”** | Restore Wi-Fi or mobile data and reopen the active screen. Wait for recorded location events to sync before attempting final confirmation again. |
| **“No jobs found today.”**, **“No assigned jobs”** or **“No jobs found”** in History | Check upcoming assignments, your staff account and the job date. In History, clear the search or change the status and date filters. Ask your supervisor to confirm the assignment if you still expect work. |
| **“Video unavailable”**, missing thumbnails or secure previews unavailable | Check your connection, then reopen the job or gallery. In History, use **“Retry photo previews”** for inspections. Ask your administrator to check the uploaded file if it keeps failing. |
| Invoice unavailable or details missing | Select eligible completed work again after reconnecting. Ask your administrator to check your worker profile if the error persists or details are incorrect. |

## 20. Recommended User Workflow

1. Sign in and open today’s assignment. Confirm the address, schedule, team, tasks and property condition.
2. Arrive at the site, verify location and tap **“START JOB”**. Confirm the Timesheet opened and tracking is available.
3. Capture the pre-inspection photos needed for the job, then complete the work and tick your own tasks.
4. Record breaks as needed. Return within the work zone and end your break before resuming work.
5. Capture the post-inspection photos needed for the job. Use the end action for your project role and confirm the property is secure.
6. Check the saved result in **“History”**. If you need an invoice, select only your eligible **“Completed”** records.

## 21. Supervisor Workflow

1. Verify you are the assigned project supervisor and check the team list.
2. Start your own Timesheet at the site. Capture at least one **“Pre Inspection”** photo on your Timesheet before cleaning.
3. Record your own checklist work and review the names already shown under **“Completed by”**.
4. Before leaving, end any open break and save at least one **“Post Inspection”** photo on your Timesheet.
5. Tap **“END / COMPLETE JOB”**, select **“Complete”** or **“Incomplete”**, and tap **“CONFIRM”**. Answer **“YES, ALL SECURED”** once the windows and doors are locked.
6. Confirm the saved outcome in **“History”**. A supervisor confirmation closes that supervisor’s record. Cleaners use **“END SHIFT”** on their own Timesheets.

## 22. Cleaner Workflow

1. Open your assignment, check the address and supervisor, and review the tasks and property condition.
2. At the site, verify location and start your own Timesheet.
3. Tick the tasks you do, record breaks, and use the inspection cards if your team requires you to capture photos.
4. Tap **“END SHIFT”**, review your own Timesheet and tap **“CONFIRM”**. After checking the windows and doors, tap **“YES, ALL SECURED”**.
5. Check your saved shift in **“History”**. The assigned project supervisor handles the job outcome.

## 23. Frequently Asked Questions

**Can two workers tick the same task?** Yes. Each worker gets their own tick and name. Unticking only removes your own completion.

**Can I submit an incomplete supervisor job without photos?** Both outcomes on the mobile supervisor workflow require at least one image in each inspection.

**Can a cleaner’s shift be “Completed” when the supervisor marks the job “Incomplete”?** Yes. The cleaner’s personal shift and the supervisor’s job outcome are separate records. The invoice selector looks at your own eligible history records.

**Can I lock my phone while working?** Yes, with background location enabled. Keep Zavvers running in the background. On return, check the tracking card for delays or missing readings.

**Why is my distance small while the app says my location is unverified?** GPS uncertainty can overlap the work-zone edge. Move farther inside, keep the app open and wait for a better reading.

**Do I have to enter remarks to save an inspection?** Remarks are optional. The supervisor completion rule checks the saved photo counts.

**Can I invoice an “Incomplete” record?** The invoice selector accepts only records marked **“Completed”**. You can still open an incomplete record to read its details.

**Can I edit a job in History?** History is a read-only view of saved records. If a record needs correcting, give your supervisor the job code and date.

## Current App Differences and Items to Confirm

| What staff might expect | What to use today |
| --- | --- |
| The selected Jobs date filters the list. | Read the date printed on the job card. The calendar changes the label, and the list still shows the assignments across dates. |
| Home displays a separate **“Incomplete”** status. | Home may show an incomplete assignment as **“Pending”**. Jobs and History show **“Incomplete”**. |
| An incomplete outcome waives the supervisor’s inspection photos. | The mobile confirmation checks both inspection counts for either outcome. |
| The live timer shows the hours used for invoicing. | The live timer measures elapsed time since sign-in. The invoice uses the saved working hours in your completed record. |
| Availability has a time picker or creates timed calendar events. | Enter working times in the day’s availability note. Calendar sync uses all-day events if enabled for the organisation. |
| A start button confirms an early or late start is allowed. | Site verification enables the button. Confirm any exact schedule restrictions with the administrator. |

Confirm the current distribution link, production Google Calendar connection and locked-phone behaviour on your organisation’s supported phone models before rolling out staff training.
