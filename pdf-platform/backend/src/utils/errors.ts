export class AppError extends Error {
  constructor(
    message: string,
    public statusCode = 400,
    public code?: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function assert(condition: unknown, message: string, statusCode = 400): asserts condition {
  if (!condition) throw new AppError(message, statusCode);
}
