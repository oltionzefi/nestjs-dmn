/** Base class for every error this package throws from the facade layer. */
export class DmnError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class DmnDecisionNotFoundError extends DmnError {
  constructor(
    readonly decisionName: string,
    readonly knownNames: string[],
    failureNote = '',
  ) {
    super(
      `No DMN decision registered as "${decisionName}". ` +
        `Known: ${knownNames.length > 0 ? knownNames.join(', ') : '(none)'}.${failureNote}`,
    );
  }
}

export class DmnHitPolicyError extends DmnError {
  constructor(
    readonly decisionName: string,
    readonly hitPolicy: string,
    calledMethod: string,
    useInstead: string,
  ) {
    super(
      `Decision "${decisionName}" uses hit policy ${hitPolicy}, which ` +
        `${calledMethod}() does not support — use ${useInstead}() instead.`,
    );
  }
}

export class DmnSourceLoadError extends DmnError {
  constructor(
    readonly sourceLabel: string,
    reason: string,
    options?: { cause?: unknown },
  ) {
    super(`Failed to load DMN source ${sourceLabel}: ${reason}`, options);
  }
}

export class DmnDuplicateSourceError extends DmnError {
  constructor(
    // NOT `name`: that is `Error.name`, and a parameter property would
    // overwrite the class name the base constructor sets.
    readonly sourceName: string,
    existingSourceLabel: string,
    newSourceLabel: string,
  ) {
    super(
      `A DMN source is already registered as "${sourceName}" (${existingSourceLabel}); ` +
        `${newSourceLabel} cannot claim that name.`,
    );
  }
}

/** A named source holds several decisions and the caller did not say which to run. */
export class DmnAmbiguousDecisionError extends DmnError {
  constructor(
    readonly sourceName: string,
    readonly decisionIds: string[],
  ) {
    super(
      `DMN source "${sourceName}" holds ${decisionIds.length} decisions ` +
        `(${decisionIds.join(', ')}) — pass { decisionId } to say which one to evaluate, ` +
        `or set it on the source to make it the entry decision.`,
    );
  }
}

/** The requested `decisionId` is not present in the named source. */
export class DmnUnknownDecisionError extends DmnError {
  constructor(
    readonly sourceName: string,
    readonly decisionId: string,
    readonly availableIds: string[],
  ) {
    super(
      `DMN source "${sourceName}" has no decision "${decisionId}". ` +
        `Available: ${availableIds.join(', ')}.`,
    );
  }
}

export class DmnEvaluationError extends DmnError {
  constructor(
    readonly decisionName: string,
    options?: { cause?: unknown },
  ) {
    super(`Failed to evaluate DMN decision "${decisionName}".`, options);
  }
}

export class DmnNoMatchError extends DmnError {
  constructor(readonly decisionName: string) {
    super(`No rule matched for DMN decision "${decisionName}".`);
  }
}
