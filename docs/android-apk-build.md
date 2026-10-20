Android APK lockfile repair, 16 October 2026

**Historical build: its APK was later confirmed to crash during startup. Use
the [verified installation guide](android-installation.md) for the corrected APK.**

The original lockfile passed `npm ci --include=dev` with local Node v24.11.1
and npm 11.6.2, but npm 10.8.2 reproduced the EAS error:

```text
Missing: @emnapi/core@1.11.3 from lock file
Missing: @emnapi/runtime@1.11.3 from lock file
```

The cloud build image reports Node.js 22.23.1 and npm 10.9.8; its full dependency
installation succeeded with the repaired lockfile.

Regenerating the lockfile with npm 10.8.2 added those two optional peer entries
without changing package.json or existing locked package versions. A subsequent
npm 11.6.2 lockfile update removed them again in an isolated check. Use npm
10.8.2 when regenerating this lockfile:

```powershell
npx --yes --package=npm@10.8.2 npm install --package-lock-only --include=optional
npm ci --include=dev
```

Run these from the project root. After adding or updating Expo dependencies,
regenerate the lockfile with the command above before building.

Both the full local npm 11.6.2 installation and npm 10.8.2 lockfile validation
passed with the repaired file. TypeScript passed; lint reported zero errors and
the existing hook dependency warning in app/jobs.tsx.

package-lock.json is the only root lockfile. It is not excluded by .gitignore;
there is no .easignore. The EAS archive was inspected and its lockfile SHA256
matched the repaired workspace file exactly.

The preview Android build was submitted with --clear-cache:
https://expo.dev/accounts/expoharshith/projects/zavver-mobile-native/builds/004bcb1b-00c7-4811-9291-b2c1ef1f059c

The build finished successfully on 16 October 2026. Cloud dependency
installation, prebuild, JavaScript bundling, Gradle release assembly, signing,
and APK upload completed. Gradle executed 831 tasks with no build failures.

APK download:
https://expo.dev/artifacts/eas/wtBhG4GL4f6kqOr5ommozH0n9eEq_Ln4KujusaXbdcA.apk

This verifies compilation and artifact generation. Device installation and
runtime behavior were not tested; no local development ports were started or
used.
