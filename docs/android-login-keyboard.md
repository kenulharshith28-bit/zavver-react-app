# Android login keyboard repair — 16 October 2026

On the connected OPPO CPH2185 (Android 10), tapping the password field caused
repeated `showSoftInput()` and `hideSoftInput()` calls, inactive input-connection
warnings, and loss of focus. The original APK's accessibility hierarchy showed
both fields unfocused after the keyboard flickered.

The login input wrapper applied a native `shadowColor` and `elevation` only while
focused. In the installed React Native 0.86 source,
`ReactCommon/react/renderer/components/view/ViewShadowNode.cpp`, a meaningful
shadow color makes a view form a stacking context. Changing this during focus
changes the native input hierarchy and can interrupt Android's input connection.

The fix keeps the wrapper native hierarchy stable with `collapsable={false}` and
limits the focus shadow to web. Mobile focus feedback still uses the border and
background colors. Scroll clipping is disabled for this small form so resizing
and scrolling do not detach its inputs. Keyboard dismissal while scrolling is
explicitly disabled.

Username's Next action focuses the existing password input without first
blurring. Password entry disables capitalization, correction, and spell checking;
its Done action submits the form. The inputs have accessibility labels and test
IDs to support device verification without reading real credentials.

References:

- [React Native view flattening](https://reactnative.dev/architecture/view-flattening)
- [React Native TextInput](https://reactnative.dev/docs/textinput)
- [Expo keyboard handling](https://docs.expo.dev/guides/keyboard-handling/)

## Checks and build

- `npx tsc --noEmit`: passed.
- `npx expo lint`: zero errors; existing dependency warning in `app/jobs.tsx`.
- `node --test tests/*.test.cjs`: 44 passed, 2 live database tests skipped.

Preview build:
https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/a79b70b6-4f86-4bc0-90d1-f1fe612fa299

The cloud build finished successfully. The Supabase configuration hook and
Android release bundling passed; Gradle reported `BUILD SUCCESSFUL`.

APK:
https://expo.dev/artifacts/eas/XHXeyk7kjagbQT-eds_60q1-xwfhKs0Z_N5C7FDuKDQ.apk

## Device verification

Installed the APK successfully over the existing app with `adb install -r`,
preserving app data. All nine device checks passed on the OPPO CPH2185:

1. Username retains focus and the keyboard while accepting dummy text.
2. Gboard's on-screen Next action focuses Password without closing the keyboard.
3. Password accepts dummy text, stays masked, and keeps the keyboard open.
4. Show password preserves the value, focus, and keyboard.
5. Hide password preserves the value, focus, and keyboard.
6. Back dismisses the keyboard; selecting Username reopens it and permits typing.
7. Repeated switching between both fields preserves focus and the keyboard.
8. Scrolling the form does not dismiss the keyboard.
9. A fresh launch clears the dummy values and leaves the clean login screen
   focused on Username with the keyboard open.

No credentials were submitted. The app remained running without fatal startup
or JavaScript exceptions. The authenticated login/backend flow was not tested.

Local evidence (ignored by Git): `.expo/keyboard-device-results.txt`,
`.expo/keyboard-final-app-log.txt`, and `.expo/keyboard-fixed-device.png`.

APK SHA256:
`CB25012AB78EA21B2FC9D5E0B81AAE15F4103CB0BCE61CDFB59D7178D589E09C`.
