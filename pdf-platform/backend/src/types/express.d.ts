export {};

declare global {
  namespace Express {
    interface Request {
      /** Set by `requireAuth` after validating JWT. */
      auth?: {
        sub: string;
        email: string;
        userId: string;
      };
    }
  }
}
