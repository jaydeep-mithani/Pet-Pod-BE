import { ForbiddenException } from '@nestjs/common';

export const ACCOUNT_SUSPENDED = 'ACCOUNT_SUSPENDED';

/**
 * Sign-in refused because an admin suspended the account. 403 rather than
 * 401 so the FE client doesn't treat it as an expired session and retry.
 */
export class AccountSuspendedException extends ForbiddenException {
  constructor() {
    super({
      message:
        'This account has been suspended. Contact Pet Pod if you think this is a mistake.',
      code: ACCOUNT_SUSPENDED,
    });
  }
}
