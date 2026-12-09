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
  const projectId: string = String(env.GCLOUD_PROJECT ?? '');

  if (!projectId) {
    throw new Error('GCLOUD_PROJECT must be set for server tests.');
  }

  // Exact allowlist also rejects the production project and every other project.
  if (projectId !== 'demo-folio-notes') {
    throw new Error('Server tests require GCLOUD_PROJECT=demo-folio-notes.');
  }

  if (!env.FIRESTORE_EMULATOR_HOST || !env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Unsafe test environment: Firestore and Auth emulator hosts are required.');
  }

  if (
    env.FIREBASE_SERVICE_ACCOUNT ||
    env.GOOGLE_APPLICATION_CREDENTIALS ||
    env.GCLOUD_SERVICE_KEY
  ) {
    throw new Error('Unsafe test environment: service-account credentials must not be present.');
  }
}

assertSafeEmulatorEnvironment(process.env);
