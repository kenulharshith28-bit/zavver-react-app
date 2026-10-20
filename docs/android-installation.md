# Install the verified Android APK

Last verified on a physical device: 16 October 2026.

**Use this installer page:**
https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/a79b70b6-4f86-4bc0-90d1-f1fe612fa299

**Direct APK download:**
https://expo.dev/artifacts/eas/XHXeyk7kjagbQT-eds_60q1-xwfhKs0Z_N5C7FDuKDQ.apk

This build includes the startup configuration and login keyboard fixes. Startup
and nine keyboard interaction checks passed on the OPPO CPH2185 (Android 10).

Open the downloaded file and choose Install/Update. The APK also exists on the
tested phone as `Download/Zevvers-FIXED-a79b70b6.apk`; its checksum was verified
against the tested artifact.

## Avoid older installer pages

The build-specific URL ending in `836ddfd7-b5b4-49a8-89cb-0cf1c7de5962` opens an
older build produced before these fixes. It does not download the corrected
`a79b70b6` build. Use the installer page above when sharing the fixed app.

During investigation, the phone had reinstalled
`application-004bcb1b-00c7-4811-9291-b2c1ef1f059c.apk` from Downloads. Its installed
APK was missing both Supabase environment values, reproducing the original
startup failure.

These builds all display version `1.0.0` and Android version code `1`, so those
labels alone cannot distinguish them. Identify the build by its full build ID
and checksum.

Verified APK SHA256:
`CB25012AB78EA21B2FC9D5E0B81AAE15F4103CB0BCE61CDFB59D7178D589E09C`.

Historical build/repair reports in this directory preserve their original APK
links. Use this page for the current verified download.
