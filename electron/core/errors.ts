/**
 * Erreur applicative avec un code stable (exploitable par l'UI) et un message en français
 * destiné à l'utilisateur. Le message ne doit JAMAIS contenir de jeton : les modules qui
 * manipulent des secrets passent leurs sorties au `Redactor` avant de construire l'erreur.
 */
export type AppErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_DENIED'
  | 'AUTH_EXPIRED'
  | 'AUTH_CONFIG'
  | 'RATE_LIMIT'
  | 'NETWORK'
  | 'GITHUB_API'
  | 'GIT'
  | 'CLONE_CONFLICT'
  | 'UNSUPPORTED'
  | 'PREREQ_REFUSED'
  | 'PREREQ_FAILED'
  | 'STEP_FAILED'
  | 'PORT_IN_USE'
  | 'PULL_REFUSED'
  | 'DOCKER_UNAVAILABLE'
  | 'INVALID_INPUT'
  | 'ALREADY_RUNNING'
  | 'CANCELLED'
  | 'NOT_FOUND'
  | 'SELF_LAUNCH';

export class AppError extends Error {
  constructor(
    public readonly code: AppErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }

  toJSON(): { code: string; message: string } {
    return { code: this.code, message: this.message };
  }
}

/** Convertit n'importe quelle erreur en forme sérialisable pour l'IPC. */
export function toErrorShape(err: unknown): { code: string; message: string } {
  if (err instanceof AppError) return err.toJSON();
  if (err instanceof Error) return { code: 'UNKNOWN', message: err.message };
  return { code: 'UNKNOWN', message: String(err) };
}
