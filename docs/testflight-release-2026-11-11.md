# TestFlight release: 1.0.1 (17)

One production iOS build was started on 11 November 2026 with automatic submission to the existing App Store Connect app. Do not start another build to monitor this release.

- Build ID: `8837652b-2370-4ae9-b30a-45eda94eab47`.
- Submission ID: `29902464-2244-4036-b3fd-aa97e1f2da50`.
- App version: `1.0.1`; iOS build number: `17` (incremented remotely from `16`).
- Expo SDK: `58`; production channel; App Store distribution.
- Bundle identifier: `com.expoharshith.zavvermobilenative`.
- App Store Connect app: `6824862197`.

This release includes the current workspace's invoice changes: generated preview references shared with the PDF, fixed Zavvers billing details, one billable-hours field, and BSB/account number payment fields. Worker profile loading and ownership checks are preserved.

The app version was increased from `1.0.0` to `1.0.1`. With the existing `appVersion` runtime policy, this keeps SDK 58 updates separate from the previous SDK 57 release.

Preflight passed: Expo lint, TypeScript, automated tests, and a local production iOS JavaScript/Hermes bundle export. The production EAS Supabase environment passed the build validator. The live invoice profile RPC was confirmed deployed using an invalid session, which was rejected without returning worker details.

EAS reused the existing remote App Store signing credentials and the project's existing App Store Connect upload API key. No signing secrets were added to the repository.

Final delivery verification:

- Production build `8837652b-2370-4ae9-b30a-45eda94eab47`: **FINISHED**, version **1.0.1 (17)**, with no build error. The cloud build completed at 5:54 PM on 11 November 2026 (Asia/Colombo).
- Automatic App Store Connect submission `29902464-2244-4036-b3fd-aa97e1f2da50`: **FINISHED**, for that exact build.
- The signed archive was successfully submitted for TestFlight. Apple processing and availability to install have not been independently confirmed.
- Exactly one new iOS cloud build was started for this release. No duplicate build or submission was started.

Monitor this existing release:

```powershell
npx eas-cli@latest build:view 8837652b-2370-4ae9-b30a-45eda94eab47
npx eas-cli@latest submit:view 29902464-2244-4036-b3fd-aa97e1f2da50
```

- [Build](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/8837652b-2370-4ae9-b30a-45eda94eab47)
- [Submission](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/submissions/29902464-2244-4036-b3fd-aa97e1f2da50)
- [TestFlight](https://appstoreconnect.apple.com/apps/6824862197/testflight/ios)
