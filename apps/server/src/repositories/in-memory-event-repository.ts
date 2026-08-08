import { DomainError } from '../domain/errors.js';
import type { EventRecord } from '../domain/types.js';
import type { EventRepository } from './event-repository.js';

export class InMemoryEventRepository implements EventRepository {
  private readonly events = new Map<string, EventRecord>();
  private readonly tails = new Map<string, Promise<void>>();
  private currentId: string | null = null;

  async add(event: EventRecord): Promise<void> {
    if (this.events.has(event.id)) {
      throw new DomainError('EVENT_ALREADY_EXISTS', '活动已存在', 409);
    }
    this.events.set(event.id, event);
    this.currentId ??= event.id;
  }

  async findCurrentId(): Promise<string | null> {
    return this.currentId;
  }

  async withEvent<T>(eventId: string, operation: (event: EventRecord) => T | Promise<T>): Promise<T> {
    const previous = this.tails.get(eventId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => gate);
    this.tails.set(eventId, tail);

    await previous.catch(() => undefined);
    try {
      const event = this.events.get(eventId);
      if (!event) {
        throw new DomainError('EVENT_NOT_FOUND', '活动不存在', 404);
      }
      return await operation(event);
    } finally {
      release();
      if (this.tails.get(eventId) === tail) {
        this.tails.delete(eventId);
      }
    }
  }
}
