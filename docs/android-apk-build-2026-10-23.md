# Android preview APK — 23 October 2026

The first build failed during `npm ci --include=dev`, before Android compilation.
The lockfile lacked `@emnapi/core@1.11.3` and `@emnapi/runtime@1.11.3`, which the
EAS builder's npm 10.9.8 requires. A lockfile update using local npm 11.6.2 did
not restore these entries. Regenerating with npm 10.9.8 restored them without
changing package.json or any existing locked dependency version.

Use npm 10 when repairing or regenerating this lockfile, and validate it with
the builder's npm version before submitting another build. Keep the repaired
package-lock.json with the source.

Validation passed:

- npm 10.9.8 clean-install dry run targeting Linux x64.
- `npx expo install --check`, `npx expo lint`, and `npx tsc --noEmit`.
- All four build-environment tests.
- Cloud dependency installation, all 21 Expo Doctor checks, Supabase build
  configuration validation, JavaScript bundling, and Android release assembly.

The replacement build finished successfully:

- [Build and installation page](https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/731cf4de-29e6-4bf5-872d-e8aaa560eb2d)
- [Download APK](https://expo.dev/artifacts/eas/wWZxrBNDJDGX2F8jVnFpefo_gv9h46S-gqF1v5-rsbs.apk)

To build another APK from the project folder:

```powershell
npx eas-cli@latest build --platform android --profile preview
```

This verifies artifact generation. Phone installation and Location Services
OFF/ON behavior still need testing on an Android device during an active job.
