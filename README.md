# Notes (private 2-person E2EE messenger + Notes decoy)

Private Android + iOS React Native app for exactly two paired devices.

## Firebase configuration

Firebase project: `note-app-3ac78`

Registered mobile apps:
- Android: `com.notes.private`
- iOS: `com.notes.private`

There is intentionally no Web app registration.

Firebase is used for authentication, pairing/connection setup, and encrypted application infrastructure. Message content is encrypted on-device using the Signal E2EE engine before being written to the current transport. Firebase must never receive plaintext message content.

## Build

This repository is a React Native 0.76 project. Native `android/` and `ios/` projects must be generated with the React Native CLI before EAS can produce installable builds. The Firebase config files are provided under `config/firebase/` and should be copied into the generated native projects as described there.
