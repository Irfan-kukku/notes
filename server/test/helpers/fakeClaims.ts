/**
 * Deterministic claim adapter for service tests. It never contacts Firebase Auth.
 */
export interface ClaimsAdapter {
  read(uid: string): Promise<Record<string, unknown>>;
  write(uid: string, claims: Record<string, unknown>): Promise<void>;
}

export class FakeClaimsAdapter implements ClaimsAdapter {
  private readonly claims = new Map<string, Record<string, unknown>>();
  failWrites = false;

  seed(uid: string, value: Record<string, unknown>): void {
    this.claims.set(uid, { ...value });
  }

  /** Read-only snapshot for assertions; mutating the result cannot mutate the adapter. */
  inspect(uid: string): Readonly<Record<string, unknown>> {
    return Object.freeze({ ...(this.claims.get(uid) ?? {}) });
  }

  async read(uid: string): Promise<Record<string, unknown>> {
    return { ...(this.claims.get(uid) ?? {}) };
  }

  async write(uid: string, value: Record<string, unknown>): Promise<void> {
    if (this.failWrites) throw new Error("Injected claim-write failure");
    this.claims.set(uid, { ...value });
  }
}
