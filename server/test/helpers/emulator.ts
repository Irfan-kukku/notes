/**
 * Hard stop against accidentally running recovery tests against production.
 * This file is loaded before every Vitest test file.
 */
const projectId = process.env.GCLOUD_PROJECT;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;

if (projectId !== "demo-folio-notes") {
  throw new Error("Unsafe test environment: GCLOUD_PROJECT must equal demo-folio-notes.");
}
if (!projectId.startsWith("demo-") || projectId === "note-app-3ac78") {
  throw new Error("Unsafe test environment: production Firebase projects are forbidden.");
}
if (!firestoreHost || !authHost) {
  throw new Error("Unsafe test environment: Firestore and Auth emulator hosts are required.");
}
if (
  process.env.FIREBASE_SERVICE_ACCOUNT ||
  process.env.GOOGLE_APPLICATION_CREDENTIALS ||
  process.env.GCLOUD_SERVICE_KEY
) {
  throw new Error("Unsafe test environment: service-account credentials must not be present.");
}
