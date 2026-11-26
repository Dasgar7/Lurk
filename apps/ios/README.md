# Lurk for iOS (native)

This is a real React Native / Expo application. It does not render the Lurk website in a WebView.

## Current native foundation

- Native iOS navigation header, conversation layout, keyboard-aware composer, haptics, and loading states.
- Anonymous device session stored in iOS Keychain via `expo-secure-store`.
- Conversation history stored locally on device.
- Chat requests call the existing Lurk backend directly and poll durable agent jobs.
- Uses `Authorization: Bearer` tokens; no browser cookies or embedded website session required.

## Run locally

```sh
npm install
npx expo start
```

Open the project with Expo Go for development preview. A standalone iOS install requires an EAS iOS build and Apple signing credentials.

## Build

```sh
npx eas-cli build --platform ios --profile preview
```

Bundle identifier: `com.dasgar.lurk`
