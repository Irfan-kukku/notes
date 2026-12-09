import { describe, expect, it } from "vitest";
import { assertSafeEmulatorEnvironment } from "./helpers/emulator";

describe("emulator safety guard", () => {
  it("rejects the production Firebase project even when emulator hosts are set", () => {
    expect(() =>
      assertSafeEmulatorEnvironment({
        GCLOUD_PROJECT: "note-app-3ac78",
        FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
        FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
      }),
    ).toThrow(/GCLOUD_PROJECT must equal demo-folio-notes/);
  });
});
