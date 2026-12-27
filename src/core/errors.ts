/** Every reason an action can be refused. */
export type RuleErrorCode =
  | 'game-over'
  | 'out-of-turn'
  | 'wrong-phase'
  | 'unknown-territory'
  | 'not-your-territory'
  | 'own-territory'
  | 'not-adjacent'
  | 'not-connected'
  | 'not-enough-armies'
  | 'bad-dice'
  | 'bad-count'
  | 'nothing-to-undo'
  | 'armies-unplaced'
  | 'invalid-set'
  | 'card-not-held'
  | 'must-trade'
  | 'trade-not-needed';

/** Thrown for an illegal action. Check `code`, not the message, to see what went wrong. */
export class RuleError extends Error {
  readonly code: RuleErrorCode;

  constructor(code: RuleErrorCode, message: string) {
    super(message);
    this.name = 'RuleError';
    this.code = code;
  }
}
