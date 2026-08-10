import { DomainError } from '../../server/src/domain/errors.js';

const AUTHORIZED_HEADER = 'x-debate-host-authorized';
const INTERNAL_TOKEN_HEADER = 'x-debate-internal-auth';

function timingSafeEqual(left: string, right: string): boolean {
  const length = Math.max(left.length, right.length);
  let mismatch = left.length ^ right.length;
  for (let index = 0; index < length; index += 1) {
    mismatch |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return mismatch === 0;
}

/** Both headers are injected by the route-owning Worker; the browser never receives the secret. */
export function assertHostAuthorized(request: Request, internalServiceToken: string): void {
  const markedAuthorized = request.headers.get(AUTHORIZED_HEADER) === '1';
  const suppliedToken = request.headers.get(INTERNAL_TOKEN_HEADER) ?? '';
  const configured = internalServiceToken.length >= 32;
  if (!markedAuthorized || !configured || !timingSafeEqual(suppliedToken, internalServiceToken)) {
    throw new DomainError('HOST_UNAUTHORIZED', '主持人授权无效', 401);
  }
}
