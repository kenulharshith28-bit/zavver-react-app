import type { GPSFix } from "./gpsService";
import type { ConfirmedZoneState } from "./gpsAuditService";

export type PendingZoneTransition = {
  state: ConfirmedZoneState;
  fix: GPSFix;
  attempted?: boolean;
};

export type ZoneQueueSnapshot = {
  version: 1;
  confirmed: boolean | null;
  lastObservedAt: number | null;
  pending: PendingZoneTransition[];
  blocked: boolean;
};

type Dependencies = {
  persist: (snapshot: ZoneQueueSnapshot) => Promise<void>;
  save: (transition: PendingZoneTransition) => Promise<boolean>;
  retryable: (error: unknown) => boolean;
  canReplay: () => boolean;
  onSaved: () => void;
  onError: (message: string | null) => void;
};

/** One serial writer per staff/review. Observations retain their actual GPS time. */
export class ZoneTransitionQueue {
  private snapshot: ZoneQueueSnapshot;
  private writing: Promise<void> = Promise.resolve();
  private saving = false;
  private active = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;

  constructor(initial: ZoneQueueSnapshot, private readonly dependencies: Dependencies) {
    this.snapshot = cloneSnapshot(initial);
  }

  getSnapshot(): ZoneQueueSnapshot {
    return cloneSnapshot(this.snapshot);
  }

  getStatus() {
    return { confirmed: this.snapshot.confirmed, pending: this.snapshot.pending.length,
      blocked: this.snapshot.blocked, saving: this.saving };
  }

  attach() {
    this.active = true;
    if (this.snapshot.blocked) {
      this.dependencies.onError("A zone event is pending confirmation. Reopen after checking your session and deploying the zone retry migration.");
    }
    void this.drain();
  }

  detach() {
    this.active = false;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    // An in-flight write still persists its result. UI callbacks stop immediately.
  }

  async reconcile(confirmed: boolean | null, savedKeys: Set<string>, retrySafe: boolean) {
    const acknowledged = this.snapshot.pending.filter(({ state, fix }) =>
      savedKeys.has(`v1:${fix.timestamp}:${state}`));
    this.snapshot.pending = this.snapshot.pending.filter(({ state, fix }) =>
      !savedKeys.has(`v1:${fix.timestamp}:${state}`));
    // Never roll a locally acknowledged write back to a stale screen load.
    const lastAcknowledged = acknowledged[acknowledged.length - 1];
    if (lastAcknowledged && !this.saving) this.snapshot.confirmed = lastAcknowledged.state === "inside";
    if (this.snapshot.lastObservedAt == null && !this.saving) this.snapshot.confirmed = confirmed;
    if (!this.snapshot.pending.length) this.snapshot.blocked = false;
    if (retrySafe) this.snapshot.blocked = false;
    await this.persist();
  }

  observe(state: ConfirmedZoneState, fix: GPSFix) {
    if (this.snapshot.lastObservedAt != null && fix.timestamp <= this.snapshot.lastObservedAt) return;
    this.snapshot.lastObservedAt = fix.timestamp;
    const tail = this.snapshot.pending[this.snapshot.pending.length - 1];
    const previous = tail ? tail.state === "inside" : this.snapshot.confirmed;
    if (previous !== (state === "inside")) {
      this.snapshot.pending.push({ state, fix: { ...fix } });
      console.log("[ZONE TRANSITION DETECTED]", { state, timestamp: fix.timestamp, pending: this.snapshot.pending.length });
    }
    // Persist before sending, including fixes received while a request is running.
    void this.persist().then(() => this.drain()).catch(() => this.storageFailed());
  }

  private persist() {
    const snapshot = this.getSnapshot();
    this.writing = this.writing.catch(() => undefined).then(() => this.dependencies.persist(snapshot));
    return this.writing;
  }

  private storageFailed() {
    this.snapshot.blocked = true;
    if (this.active) this.dependencies.onError("Unable to store pending zone events on this device. Reopen the Timesheet to retry.");
  }

  private async drain(): Promise<void> {
    if (!this.active || this.saving || this.snapshot.blocked || this.retryTimer) return;
    this.saving = true;
    try {
      while (this.active && this.snapshot.pending.length && !this.snapshot.blocked) {
        const transition = this.snapshot.pending[0];
        try {
          await this.writing;
          if (!this.active) break;
          if (transition.attempted && !this.dependencies.canReplay()) {
            this.snapshot.blocked = true;
            await this.persist();
            this.dependencies.onError("A previous zone save has unknown status. Automatic replay requires the zone idempotency migration.");
            break;
          }
          // A crash after sending must not turn an unknown commit into a new write
          // on an older backend. Save the attempt marker BEFORE making the request.
          transition.attempted = true;
          await this.persist();
          if (!this.active) break;
          const saved = await this.dependencies.save(transition);
          if (!saved) throw new Error("Supabase did not confirm the zone event.");
          this.snapshot.confirmed = transition.state === "inside";
          // Reconciliation may have removed this entry while it was saving.
          if (this.snapshot.pending[0] === transition) this.snapshot.pending.shift();
          this.failures = 0;
          try {
            await this.persist();
          } catch {
            this.storageFailed();
            break;
          }
          if (this.active) {
            this.dependencies.onError(null);
            // UI refresh failure cannot turn a committed insert into a retry.
            try { this.dependencies.onSaved(); } catch {
              this.dependencies.onError("Zone event saved; unable to refresh activity logs.");
            }
          }
        } catch (error) {
          const retry = this.dependencies.retryable(error);
          this.snapshot.blocked = !retry;
          try { await this.persist(); } catch { this.storageFailed(); break; }
          if (this.active) {
            this.dependencies.onError(error instanceof Error ? error.message : "Unable to save zone event.");
            if (retry) {
              const delay = Math.min(30_000, 1000 * 2 ** Math.min(this.failures++, 5));
              this.retryTimer = setTimeout(() => {
                this.retryTimer = undefined;
                void this.drain();
              }, delay);
            }
          }
          break;
        }
      }
    } finally {
      this.saving = false;
    }
  }
}

function cloneSnapshot(snapshot: ZoneQueueSnapshot): ZoneQueueSnapshot {
  return { ...snapshot, pending: snapshot.pending.map((entry) => ({ ...entry, fix: { ...entry.fix } })) };
}
