# Zavvers native splash screen

The existing `expo-splash-screen` config plugin in `app.json` uses
`assets/images/zavvers-splash.png`, a horizontal Zavvers logo on blue, with
`backgroundColor: #258BE3`, `imageWidth: 260`, and `resizeMode: contain`.
Other plugins and app identifiers are preserved. The package was already installed.

The artwork was prepared from the supplied `zavvers_blue_splash_screen.png`
using the built-in imagegen tool. It omits the screenshot's clock, battery,
signal icons, and home indicator. The selected PNG is opaque; transparent
extractions had visible edge artifacts and were not used.

The native splash automatically hides when the app is ready. No artificial
startup delay or change to app startup/tracking is added.

## Build and verify

Native splash configuration requires a new binary. Rebuild the iOS preview:

```sh
npx eas-cli@latest build --platform ios --profile preview
```

Install the resulting IPA and cold-launch it on an iPhone. Check the logo's
centering and readability on smaller and larger devices and in light/dark mode.
Expo Go, Metro reloads and development builds do not accurately preview all
native splash settings. Android will receive the same configuration on its next build.

References: [Expo SDK 57 SplashScreen](https://docs.expo.dev/versions/v57.0.0/sdk/splash-screen/)
and [Splash screen guide](https://docs.expo.dev/develop/user-interface/splash-screen-and-app-icon/).

## Final asset prompt

Built-in imagegen edit, using the cleaned blue logo as input:

> Edit this asset by ZOOMING IN on the existing horizontal Zavvers brand lockup. Fill 94% of the entire output width with the emblem and wordmark combined, leaving ONLY 3% margin on left and right; fill 85% of the output height with the emblem. The emblem must be nearly as tall as the output image. Preserve the clean existing turquoise-to-purple emblem and clean thin white lowercase "zavvers" wordmark. Exact text unchanged. Do not change logo or typography. Output a tightly framed horizontal logo strip with aspect ratio roughly 2.7:1. IMPORTANT: no large empty margins, no large blue whitespace. Background absolutely flat solid RGB 37 139 227 (#258BE3) everywhere, including letters holes. This is an opaque PNG brand asset. No texture, noise, shadow, glow, new text, decorations or transparency.
