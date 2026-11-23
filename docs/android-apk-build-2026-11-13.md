# Android preview APK - 13 November 2026

The existing `preview` profile already selects internal distribution and
`android.buildType: "apk"`. No build-profile changes were needed.

One Android cloud build was started from the current workspace:

- Build ID: `9cb16995-f46f-480b-8a95-6067334fa00b`.
- App version: `1.0.2`; Android version code: `4`.
- Profile, environment, and update channel: `preview`.
- Existing remote Android signing credentials were reused.
- Created: 13 November 2026, 3:22:37 PM (Asia/Colombo).
- [Build and installation page](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/9cb16995-f46f-480b-8a95-6067334fa00b).

```powershell
npx eas-cli@latest build --platform android --profile preview --non-interactive --no-wait --message "Android preview APK 1.0.2: current workspace"
```

Local validation:

- `npx expo lint`: passed.
- `npx tsc --noEmit`: passed.
- `npx expo install --check`: recommends newer patches for `expo`
  (`~58.0.25`), `expo-dev-client` (`~58.0.20`), and `expo-location`
  (`~58.0.22`). Dependencies were kept at the existing workspace versions.

The cloud build **FINISHED** successfully on 13 November 2026 at 3:39:29 PM
(Asia/Colombo), with no build error.

- [Download APK](https://expo.dev/artifacts/eas/AG0osevz1G3D9yCfPj4wm9E3kUmj1N6T_ycsD6eZMBc.apk).
- Local copy: `dist/android/zavver-1.0.2-4.apk` (ignored by Git and EAS).
- The downloaded APK archive contains `AndroidManifest.xml`, `classes.dex`,
  and `resources.arsc`. Device installation and runtime behavior have not
  been tested.

Inspect this completed build:

```powershell
npx eas-cli@latest build:view 9cb16995-f46f-480b-8a95-6067334fa00b
```
