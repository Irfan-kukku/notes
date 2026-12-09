# Server test harness

Run all server checks from this directory:

- `npm run typecheck`
- `npm test` (requires the emulator environment guard)
- `npm run test:emulator` (starts only Firestore and Auth emulators using the repository-root `firebase.json` and the `demo-folio-notes` project)

The emulator command explicitly uses `../firebase.json` so the emulator loads the same root `firestore.rules` used by the app. Do not create a duplicate copy of the rules under `server/`.

The Vitest setup refuses to start unless both emulator hosts are configured and
`GCLOUD_PROJECT=demo-folio-notes`. It also refuses known production service-account
credential environment variables. Never add production Firebase credentials or Vercel secrets to this test workflow.

Pairing recovery contract tests are deliberately skipped until the injected service
is implemented. Skipped tests are not evidence that recovery behavior is safe.
