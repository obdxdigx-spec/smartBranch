export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string,
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export const Errors = {
  unauthorized: () => new AppError(401, 'Authentication required', 'UNAUTHORIZED'),
  invalidOtp: () => new AppError(400, 'Invalid or expired OTP', 'INVALID_OTP'),
  otpLocked: (minutesLeft: number) =>
    new AppError(429, `Too many attempts. Try again in ${minutesLeft} minutes`, 'OTP_LOCKED'),
  accountNotFound: (id: string) =>
    new AppError(404, `Account not found`, 'ACCOUNT_NOT_FOUND'),
  applicationNotFound: (id: string) =>
    new AppError(404, 'Application not found', 'APPLICATION_NOT_FOUND'),
  cbsUnavailable: () =>
    new AppError(503, 'Banking services temporarily unavailable', 'CBS_UNAVAILABLE'),
  forbidden: () => new AppError(403, 'Access denied', 'FORBIDDEN'),
}
