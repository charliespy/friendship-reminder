/**
 * A form's error shown under the field it is about, when the core says which (`ApiError.field`),
 * with the field pointing at it for screen readers; otherwise under the whole form.
 */
import { useId, useState, type ReactNode } from "react";
import { errorField } from "./api";

export function useFieldErrors<F extends string>(fields: readonly F[], error: string | null) {
  const [errorFor, setErrorFor] = useState<F | null>(null);
  const errorId = `${useId()}-error`;
  const line = (text: string | null): ReactNode =>
    text && (
      <p className="error" role="alert" id={errorId}>
        {text}
      </p>
    );
  const about = (field: F) => error !== null && errorFor === field;
  return {
    /** Remembers which field a failed command's error is about. */
    note: (err: unknown) => {
      const field = errorField(err);
      setErrorFor(field && (fields as readonly string[]).includes(field) ? (field as F) : null);
    },
    /** What `field`'s input needs while the error is about it. */
    describe: (field: F) => (about(field) ? { "aria-invalid": true, "aria-describedby": errorId } : {}),
    /** The error, under `field`, when it is about it. */
    under: (field: F) => line(about(field) ? error : null),
    /** The error, under the form, when it is about no field in particular. */
    rest: errorFor === null ? line(error) : null,
  };
}
