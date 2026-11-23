# TestFlight release: 1.0.2 (19)

This release packages the current workspace with these Timesheet changes:

- Hide the entire Location Tracking card, including technical diagnostics,
  tracking status text, Retry Tracking and Phone Settings.
- Remove the three-dot button from the Timesheet header.
- Collect diagnostic reports silently only when requested from the backend.
  App-wide foreground checks continue independently of the Timesheet screen.

The backend diagnostics migration `202611120002` was applied to the linked
ZAVVERS Supabase project after a rollback rehearsal, then recorded in migration
history. Live checks confirmed RLS, denied mobile table/report access and report
requests, permitted service-role requests, and invalid-session rejection by both
mobile diagnostic RPCs. No worker diagnostic requests were created during checks.
See [backend tracking reports](backend-tracking-diagnostics.md) for request/read SQL.

Preflight passed: Expo dependency compatibility, lint, TypeScript, all 249 tests
with no skips, a macOS dependency-lock dry run, and an iOS JavaScript/Hermes bundle
export. The production EAS Supabase environment passed the build validator.
The first full test run exceeded local memory with unrestricted concurrency;
the complete rerun passed with `--test-concurrency=2`. Temporary npm 10 tooling
outside the repository bypassed npm 11 cache-lock installation failures.

One iOS production build and its automatic submission were started:

- Build ID: `e8cd05ca-d79a-4c11-b4e6-e86618d7476e`.
- Submission ID: `c4034fbc-69c3-4e5b-9024-0b8b13c6c59e`.
- Version: `1.0.2`; iOS build: `19`, incremented remotely from `18`.
- Created: 12 November 2026, 6:50:54 PM (Asia/Colombo).
- Existing remote App Store signing and upload API key were reused.
- Production environment/channel; store distribution; Expo SDK 58.
- Bundle identifier: `com.expoharshith.zavvermobilenative`.
- App Store Connect app: `6824862197`.

```powershell
npx eas-cli@latest build --platform ios --profile production --auto-submit --non-interactive --no-wait --message "TestFlight 1.0.2: backend-only tracking diagnostics and Timesheet header cleanup"
```

Monitor these jobs instead of creating another build or submission:

```powershell
npx eas-cli@latest build:view e8cd05ca-d79a-4c11-b4e6-e86618d7476e
npx eas-cli@latest submit:view c4034fbc-69c3-4e5b-9024-0b8b13c6c59e
```

- [Build](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/e8cd05ca-d79a-4c11-b4e6-e86618d7476e)
- [Submission](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/submissions/c4034fbc-69c3-4e5b-9024-0b8b13c6c59e)
- [TestFlight](https://appstoreconnect.apple.com/apps/6824862197/testflight/ios)

Final delivery verification:

- Cloud build `e8cd05ca-d79a-4c11-b4e6-e86618d7476e`: **FINISHED**, version
  **1.0.2 (19)**. It completed on 12 November 2026 at 6:56:41 PM (Asia/Colombo),
  with no build error.
- Automatic submission `c4034fbc-69c3-4e5b-9024-0b8b13c6c59e`: **FINISHED**,
  confirmed through EAS CLI for that exact build after waiting in the queue.
- The signed binary was uploaded successfully to App Store Connect for TestFlight.
- Exactly one new cloud build and its automatic submission were started.
- Apple processing and availability to install have not been independently
  confirmed. Look for **1.0.2 (19)** in TestFlight after processing finishes.
- A public App Store review/release was not submitted.
