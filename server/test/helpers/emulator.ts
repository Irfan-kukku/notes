/**
 * Hard stop against accidentally running recovery tests against production.
 * This file is loaded before every Vitest test file.
 */
export interface EmulatorEnvironment {
  GCLOUD_PROJECT?: string;
  FIRESTORE_EMULATOR_HOST?: string;
  FIREBASE_AUTH_EMULATOR_HOST?: string;
  FIREBASE_SERVICE_ACCOUNT?: string;
  GOOGLE_APPLICATION_CREDENTIALS?: string;
  GCLOUD_SERVICE_KEY?: string;
}

export function assertSafeEmulatorEnvironment(env: EmulatorEnvironment): void {
  const projectId = env.GCLOUD_PROJECT;
  if (projectId !== "demo-folio-notes") {
    throw new Error("Unsafe test environment: GCLOUD_PROJECT must equal demo-folio-notes.");
  }
  if (!projectId.startsWith("demo-") || projectId === "note-app-3ac78") {
    throw new Error("Unsafe test environment: production Firebase projects are forbidden.");
  }
  if (!env.FIRESTORE_EMULATOR_HOST || !env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error("Unsafe test environment: Firestore and Auth emulator hosts are required.");
  }
  if (
    env.FIREBASE_SERVICE_ACCOUNT ||
    env.GOOGLE_APPLICATION_CREDENTIALS ||
    env.GCLOUD_SERVICE_KEY
  ) {
    throw new Error("Unsafe test environment: service-account credentials must not be present.");
  }
}

assertSafeEmulatorEnvironment(process.env);
