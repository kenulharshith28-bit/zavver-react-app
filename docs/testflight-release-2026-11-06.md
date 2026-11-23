# TestFlight release: 1.0.0 (16)

The production profile previously read `credentials.json`, which selected an
Ad Hoc provisioning profile. App Store Connect requires App Store distribution
signing. Production now uses the existing remotely managed App Store profile
and distribution certificate; both expire on 2 November 2027. The separate
Ad Hoc profile remains available for internal device installs.

The current workspace was uploaded for one production iOS build, including the
location, checklist, project-role completion UI and legacy timesheet resume fixes.

- Build: `fccb652f-6739-43d7-8bd8-867540d62c80`.
- Version: `1.0.0`, build number `16`, store distribution, production channel.
- App Store Connect app: `6824862197`.
- Bundle identifier: `com.expoharshith.zavvermobilenative`.
- Automatic upload submission: `2edcab8e-3cd6-47fe-851c-6779e5bff67f`.

The saved Apple session linked the app to App Store Connect. EAS created an
APP_MANAGER upload API key and stored it on EAS, assigned to this project for
submissions. No passwords, cookies or private keys belong in this repository.
The CLI also configured its Team (Expo) internal TestFlight group for the signed-in
Apple account. No additional testers were invited.

`submit.production.ios.ascAppId` is saved for future submissions. Expo lint and
TypeScript passed. The build and its dependent upload have already been started;
do not start a duplicate build or submission while those jobs are running.

Monitor:

```powershell
npx eas-cli@latest build:view fccb652f-6739-43d7-8bd8-867540d62c80
npx eas-cli@latest submit:view 2edcab8e-3cd6-47fe-851c-6779e5bff67f
```

Apple processes the uploaded build before it becomes available for testing.
Additional tester groups and invitations are managed in App Store Connect.

Final delivery check:

- Production build 16: FINISHED, signed archive succeeded, no build error.
- Automatic App Store Connect submission: FINISHED, no submission error.
- App Store Connect API access verified for app `6824862197`; its TestFlight
  build listing was still empty immediately after upload. Apple processing and
  availability to install have not yet been confirmed.
- One new production build was started in this task. No duplicate build or
  submission was started. Final Expo lint and TypeScript checks passed.

App Store Connect: https://appstoreconnect.apple.com/apps/6824862197/testflight/ios

Build details: https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/fccb652f-6739-43d7-8bd8-867540d62c80

Successful upload: https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/submissions/2edcab8e-3cd6-47fe-851c-6779e5bff67f
