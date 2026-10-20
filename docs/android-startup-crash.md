# Android startup crash repair — 16 October 2026

For the latest tested APK, including the keyboard fix, use the
[verified installation guide](android-installation.md). The links below document
the earlier startup repair build.

`src/lib/supabase.ts` creates the Supabase client when screens import it. It throws
before the login screen can render if either public Supabase variable is absent.
The local `.env.local` contains both values, but is ignored by Git and excluded
from the EAS build archive. The previous build reported no preview variables;
the installed APK cannot pick up environment variables added after it was built.

During this repair, EAS `env:list --environment preview` confirmed both
`EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are now configured.
The configured key is a public publishable key, and the Supabase Auth settings
endpoint accepted it with HTTP 200. No service-role key was used.

The replacement build's cloud log also confirms:
`Supabase build configuration validated (URL and public key present).`

The preview profile now explicitly selects `environment: preview` and Android
`buildType: apk`. The `eas-build-post-install` hook validates the URL and public
key before release bundling. Missing values, placeholder URLs, and secret or
service-role keys fail the build with an actionable error and no key output.

Replacement build, submitted with `--clear-cache`:
https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/d4ca26aa-68bd-4317-a3bc-9024bb8179d9

The build finished successfully on 16 October 2026. Gradle reported
`BUILD SUCCESSFUL in 12m 45s`; signing and APK upload completed.

Replacement APK:
https://expo.dev/artifacts/eas/KwbE29aW4xRTbWKn03AFjC2__1ZhmbqhO12CGXFMYz4.apk

## Verification

- `npm ci --include=dev`: passed without changing the lockfile.
- `npx tsc --noEmit`: passed.
- `npx expo lint`: zero errors; existing hook dependency warning in `app/jobs.tsx`.
- `node --test tests/*.test.cjs`: 44 passed, 2 live database tests skipped.
- `npx expo export --platform android --output-dir .expo/startup-check`: passed,
  including Hermes bytecode compilation. Both configured Supabase values were
  verified in the compiled release bundle without printing their contents.
- Downloaded the signed cloud APK and inspected `assets/index.android.bundle`:
  both configured Supabase values are embedded in the actual installable APK.
  Its SHA256 is
  `C67ED7AE654B6E6420ED74B898C7B703894721E4DC649C0DC6BC1B05015A7E00`.
- `npx expo-doctor`: 19/21 checks passed. Existing iOS icon schema issue and five
  patch updates (`expo`, `@expo/ui`, `expo-constants`, `expo-linking`,
  `expo-router`) are outside this configuration repair.

## Installation and device verification

The connected OPPO CPH2185 running Android 10 reproduced the original startup
crash. AndroidRuntime reported:

```text
com.facebook.react.common.JavascriptException: Error: Missing Supabase environment variables.
Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.
```

The replacement APK was installed successfully with `adb install -r`, preserving
existing app data. A cold launch of `.MainActivity` completed successfully. The
app remained running, its activity was in the foreground, and a device screenshot
confirmed the login screen rendered. The replacement process log contained no
fatal exception or JavaScript startup error. Remaining startup warnings include
the existing deprecated SafeAreaView and edge-to-edge status bar messages.

The app was left open for the user to sign in. Authenticated home navigation was
not exercised by the agent; no login credentials were requested or entered.

Local device evidence (ignored by Git):

- `.expo/zevvers-before-reinstall.txt`: original fatal startup exception.
- `.expo/zevvers-after-reinstall.txt`: replacement process startup log.
- `.expo/zevvers-startup-device.png`: replacement app rendering the login screen.

If the replacement APK still crashes, connect the phone with USB debugging
enabled and capture its logs using the local Android SDK platform tools:

```powershell
$adb = "$env:LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
& $adb devices -l
& $adb logcat -c
# Open the app on the phone and wait for the crash.
& $adb logcat -d -b main -b crash -v time > zevvers-crash.txt
Select-String -Path zevvers-crash.txt -Pattern 'FATAL EXCEPTION|ReactNativeJS|AndroidRuntime' -Context 4,20
```

The original missing-environment startup crash is confirmed resolved on this
device. Capture fresh logs if a different problem occurs after signing in.
