import type { EventRecord } from '../domain/types.js';

/**
 * The callback is the transaction boundary. A PostgreSQL adapter can implement
 * this with SELECT ... FOR UPDATE and commit after the callback completes.
 */
export interface EventRepository {
  add(event: EventRecord): Promise<void>;
  withEvent<T>(eventId: string, operation: (event: EventRecord) => T | Promise<T>): Promise<T>;
  findCurrentId(): Promise<string | null>;
}
