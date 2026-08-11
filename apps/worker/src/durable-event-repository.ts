import { DomainError } from '../../server/src/domain/errors.js';
import type { EventRecord } from '../../server/src/domain/types.js';
import type { EventRepository } from '../../server/src/repositories/event-repository.js';
import type { DurableObjectStorage } from './runtime.js';

const LEGACY_STORAGE_KEY = 'arena-state:v1';
const META_STORAGE_KEY = 'arena-meta:v1';
const EVENT_STORAGE_PREFIX = 'arena-event:v1:';
const PRESENCE_FLUSH_INTERVAL_MS = 2_500;

interface PersistedArenaMeta {
  schemaVersion: 1;
  currentId: string | null;
  eventIds: string[];
}

interface PersistedArenaState {
  schemaVersion: 1;
  currentId: string | null;
  events: Map<string, EventRecord>;
}

function emptyState(): PersistedArenaState {
  return { schemaVersion: 1, currentId: null, events: new Map() };
}

function asMap<K, V>(value: Map<K, V> | readonly (readonly [K, V])[] | undefined): Map<K, V> {
  if (value instanceof Map) return value;
  return new Map(value ?? []);
}

function asSet<T>(value: Set<T> | readonly T[] | undefined): Set<T> {
  if (value instanceof Set) return value;
  return new Set(value ?? []);
}

/**
 * Cloudflare storage uses structured clone and preserves Map/Set. The fallback
 * revival below also keeps data readable if a local emulator serializes them as
 * entry arrays.
 */
function reviveEvent(record: EventRecord): EventRecord {
  record.participantsByToken = asMap(record.participantsByToken);
  for (const participant of record.participantsByToken.values()) {
    participant.connectionIds = asSet(participant.connectionIds);
  }
  record.participantsById = new Map(
    [...record.participantsByToken.values()].map((participant) => [participant.id, participant]),
  );
  record.idempotency = asMap(record.idempotency);
  record.barrageIdempotency = asMap(record.barrageIdempotency);
  if (record.initialSnapshot) {
    record.initialSnapshot.baselineByParticipantId = asMap(record.initialSnapshot.baselineByParticipantId);
  }
  return record;
}

export class DurableEventRepository implements EventRepository {
  private state = emptyState();
  private readonly eventTails = new Map<string, Promise<void>>();
  private readonly lastPersistedAt = new Map<string, number>();
  private activityTail: Promise<void> = Promise.resolve();

  constructor(private readonly storage: DurableObjectStorage) {}

  async initialize(): Promise<void> {
    const meta = await this.storage.get<PersistedArenaMeta>(META_STORAGE_KEY);
    if (meta) {
      const records = await Promise.all(
        meta.eventIds.map(async (id) => [id, await this.storage.get<EventRecord>(this.eventKey(id))] as const),
      );
      this.state = {
        schemaVersion: 1,
        currentId: meta.currentId ?? null,
        events: new Map(
          records
            .filter((entry): entry is readonly [string, EventRecord] => entry[1] !== undefined)
            .map(([id, event]) => [id, reviveEvent(event)]),
        ),
      };
      const initializedAt = Date.now();
      for (const id of this.state.events.keys()) this.lastPersistedAt.set(id, initializedAt);
      if (this.state.currentId && !this.state.events.has(this.state.currentId)) this.state.currentId = null;
      return;
    }

    const legacy = await this.storage.get<PersistedArenaState>(LEGACY_STORAGE_KEY);
    if (!legacy) return;
    const events = asMap(legacy.events);
    this.state = {
      schemaVersion: 1,
      currentId: legacy.currentId ?? null,
      events: new Map([...events].map(([id, event]) => [id, reviveEvent(event)])),
    };
    for (const event of this.state.events.values()) await this.persistEvent(event);
    await this.persistMeta();
  }

  async add(event: EventRecord): Promise<void> {
    await this.withActivityTransaction(async () => {
      if (this.state.events.has(event.id)) {
        throw new DomainError('EVENT_ALREADY_EXISTS', '活动已存在', 409);
      }
      const previousCurrentId = this.state.currentId;
      this.state.events.set(event.id, event);
      this.state.currentId ??= event.id;
      try {
        await this.persistEventAndMeta(event);
      } catch (error) {
        this.state.events.delete(event.id);
        this.state.currentId = previousCurrentId;
        this.lastPersistedAt.delete(event.id);
        throw error;
      }
    });
  }

  async addAndSetCurrent(
    event: EventRecord,
    validateCurrent?: (current: EventRecord | null) => void,
  ): Promise<void> {
    await this.withActivityTransaction(async () => {
      if (this.state.events.has(event.id)) {
        throw new DomainError('EVENT_ALREADY_EXISTS', '活动已存在', 409);
      }
      const current = this.state.currentId ? this.state.events.get(this.state.currentId) ?? null : null;
      validateCurrent?.(current);
      const previousCurrentId = this.state.currentId;
      this.state.events.set(event.id, event);
      this.state.currentId = event.id;
      try {
        await this.persistEventAndMeta(event);
      } catch (error) {
        this.state.events.delete(event.id);
        this.state.currentId = previousCurrentId;
        this.lastPersistedAt.delete(event.id);
        throw error;
      }
    });
  }

  async list(): Promise<readonly EventRecord[]> {
    return [...this.state.events.values()];
  }

  async findCurrentId(): Promise<string | null> {
    return this.state.currentId;
  }

  async setCurrentId(
    eventId: string,
    validateCurrent?: (current: EventRecord | null) => void,
  ): Promise<void> {
    await this.withActivityTransaction(async () => {
      if (!this.state.events.has(eventId)) {
        throw new DomainError('EVENT_NOT_FOUND', '活动不存在', 404);
      }
      if (this.state.currentId === eventId) return;
      const current = this.state.currentId ? this.state.events.get(this.state.currentId) ?? null : null;
      validateCurrent?.(current);
      const previousCurrentId = this.state.currentId;
      this.state.currentId = eventId;
      try {
        await this.persistMeta();
      } catch (error) {
        this.state.currentId = previousCurrentId;
        throw error;
      }
    });
  }

  async readEvent<T>(eventId: string, operation: (event: EventRecord) => T): Promise<T> {
    const event = this.state.events.get(eventId);
    if (!event) throw new DomainError('EVENT_NOT_FOUND', '活动不存在', 404);
    return operation(event);
  }

  async withEvent<T>(
    eventId: string,
    operation: (event: EventRecord) => T | Promise<T>,
  ): Promise<T> {
    const previous = this.eventTails.get(eventId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => gate);
    this.eventTails.set(eventId, tail);

    await previous.catch(() => undefined);
    try {
      const event = this.state.events.get(eventId);
      if (!event) throw new DomainError('EVENT_NOT_FOUND', '活动不存在', 404);
      const rollback = structuredClone(event);
      try {
        const result = await operation(event);
        const now = Date.now();
        const durableMutation =
          event.version !== rollback.version ||
          event.idempotency.size !== rollback.idempotency.size ||
          event.barrageIdempotency.size !== rollback.barrageIdempotency.size;
        const presenceChanged = [...event.participantsByToken].some(
          ([token, participant]) =>
            participant.lastSeenAt !== rollback.participantsByToken.get(token)?.lastSeenAt,
        );
        const presenceFlushDue = now - (this.lastPersistedAt.get(eventId) ?? 0) >= PRESENCE_FLUSH_INTERVAL_MS;
        if (durableMutation || (presenceChanged && presenceFlushDue)) await this.persistEvent(event);
        return result;
      } catch (error) {
        this.state.events.set(eventId, reviveEvent(rollback));
        throw error;
      }
    } finally {
      release();
      if (this.eventTails.get(eventId) === tail) this.eventTails.delete(eventId);
    }
  }

  private async persistEvent(event: EventRecord): Promise<void> {
    await this.storage.put(this.eventKey(event.id), event);
    this.lastPersistedAt.set(event.id, Date.now());
  }

  private async persistEventAndMeta(event: EventRecord): Promise<void> {
    await this.storage.put({
      [this.eventKey(event.id)]: event,
      [META_STORAGE_KEY]: this.metaRecord(),
    });
    this.lastPersistedAt.set(event.id, Date.now());
  }

  private async persistMeta(): Promise<void> {
    await this.storage.put<PersistedArenaMeta>(META_STORAGE_KEY, this.metaRecord());
  }

  private metaRecord(): PersistedArenaMeta {
    return {
      schemaVersion: 1,
      currentId: this.state.currentId,
      eventIds: [...this.state.events.keys()],
    };
  }

  private eventKey(eventId: string): string {
    return `${EVENT_STORAGE_PREFIX}${eventId}`;
  }

  private async withActivityTransaction<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.activityTail.then(operation, operation);
    this.activityTail = result.then(() => undefined, () => undefined);
    return result;
  }
}
