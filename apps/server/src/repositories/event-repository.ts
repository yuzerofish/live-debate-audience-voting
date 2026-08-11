import type { EventRecord } from '../domain/types.js';

/**
 * The callback is the transaction boundary. A PostgreSQL adapter can implement
 * this with SELECT ... FOR UPDATE and commit after the callback completes.
 */
export interface EventRepository {
  add(event: EventRecord): Promise<void>;
  addAndSetCurrent(event: EventRecord, validateCurrent?: (current: EventRecord | null) => void): Promise<void>;
  list(): Promise<readonly EventRecord[]>;
  readEvent<T>(eventId: string, operation: (event: EventRecord) => T): Promise<T>;
  withEvent<T>(eventId: string, operation: (event: EventRecord) => T | Promise<T>): Promise<T>;
  findCurrentId(): Promise<string | null>;
  setCurrentId(eventId: string, validateCurrent?: (current: EventRecord | null) => void): Promise<void>;
}
