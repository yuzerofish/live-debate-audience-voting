import type { DomainErrorCode, DomainResult } from "./types";

export function success<T>(value: T): DomainResult<T> {
  return { ok: true, value };
}

export function failure<T>(
  code: DomainErrorCode,
  message: string,
): DomainResult<T> {
  return { ok: false, error: { code, message } };
}

export function isValidTimestamp(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}
