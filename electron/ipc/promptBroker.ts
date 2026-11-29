import { randomUUID } from 'node:crypto';
import type { PromptRequest } from '../../shared/types';

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
export type PromptPayload = DistributiveOmit<PromptRequest, 'id'>;

/**
 * Demandes de confirmation main → UI (plan US-14, installation US-27).
 * Chaque demande attend la réponse de l'utilisateur. Si la fenêtre disparaît, `rejectAll` répond
 * « non » à tout : on n'exécute jamais rien sans accord explicite.
 */
export class PromptBroker {
  private readonly waiting = new Map<string, (accepted: boolean) => void>();

  constructor(private readonly send: (req: PromptRequest) => boolean) {}

  ask(payload: PromptPayload): Promise<boolean> {
    const id = randomUUID();
    return new Promise<boolean>((resolve) => {
      this.waiting.set(id, resolve);
      const delivered = this.send({ ...payload, id } as PromptRequest);
      if (!delivered) this.respond(id, false);
    });
  }

  respond(id: string, accepted: boolean): void {
    const resolve = this.waiting.get(id);
    if (!resolve) return;
    this.waiting.delete(id);
    resolve(accepted === true);
  }

  rejectAll(): void {
    for (const id of [...this.waiting.keys()]) this.respond(id, false);
  }

  get pendingCount(): number {
    return this.waiting.size;
  }
}
