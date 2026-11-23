# TestFlight release: 1.0.2 (18)

This release packages the current workspace for the existing ZAVVERS iOS app.

- Multi-user task completions: each worker ticks and unticks independently.
- Assigned Team above Inspections on Timesheet, grouped by project assignment,
  with the current worker identified by `(You)` and independent loading/retry.
- The repaired task RPC set is deployed to the existing Supabase project.
- Expo SDK 58 dependencies are aligned to the current compatible patch versions.

The app version is `1.0.2` in app.json, package.json and package-lock.json.
The `appVersion` runtime policy gives this binary runtime `1.0.2`.
The production EAS profile uses remote signing, store distribution, the
production environment/channel, and automatic build-number increments.
The existing submission profile targets App Store Connect app `6824862197`
and bundle identifier `com.expoharshith.zavvermobilenative`.

Preflight passed after dependency alignment: Expo compatibility check, lint,
TypeScript, 232 runnable tests (eight unrelated optional fixtures skipped),
macOS dependency-lock dry run, and a production iOS JavaScript/Hermes export.
The production EAS Supabase environment passed the build validator and all
four task RPCs were reachable and rejected an invalid synthetic session.

Exactly one iOS production build was started for this release, with automatic
submission to the existing App Store Connect app:

- Build ID: `ec36c7a5-62a9-412b-b6eb-7a4afd2c9d2e`.
- Submission ID: `e4f4bdff-0528-4d8f-b1b6-0c256fd14e84`.
- App version: `1.0.2`; iOS build number: `18` (incremented remotely from `17`).
- Build created: 12 November 2026, 2:53:56 PM (Asia/Colombo).
- Remote App Store signing and the existing upload API key were reused.

```powershell
npx eas-cli@latest build --platform ios --profile production --auto-submit --non-interactive --no-wait --message "TestFlight 1.0.2: multi-user task completions and Assigned Team"
```

Monitor these existing jobs instead of starting another build or submission:

```powershell
npx eas-cli@latest build:view ec36c7a5-62a9-412b-b6eb-7a4afd2c9d2e
npx eas-cli@latest submit:view e4f4bdff-0528-4d8f-b1b6-0c256fd14e84
```

- [Build](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/ec36c7a5-62a9-412b-b6eb-7a4afd2c9d2e)
- [Submission](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/submissions/e4f4bdff-0528-4d8f-b1b6-0c256fd14e84)
- [TestFlight](https://appstoreconnect.apple.com/apps/6824862197/testflight/ios)

Final delivery verification:

- Build `ec36c7a5-62a9-412b-b6eb-7a4afd2c9d2e`: **FINISHED**, version
  **1.0.2 (18)**, with no build error. Completed on 12 November 2026 at
  2:59:23 PM (Asia/Colombo).
- Automatic submission `e4f4bdff-0528-4d8f-b1b6-0c256fd14e84`: **FINISHED**,
  with no submission error. Completed at 2:59:39 PM (Asia/Colombo).
- Exactly one new cloud build and its one automatic submission were started.
- The signed binary was uploaded successfully to App Store Connect for
  TestFlight. Apple processing and availability to testers have not been
  independently confirmed. Look for **1.0.2 (18)** after processing completes.
- A public App Store review/release was not submitted.
