/**
 * A form's error shown under the field it is about, when the core says which (`ApiError.field`),
 * with the field pointing at it for screen readers; otherwise under the whole form.
 */
import { useId, useState, type ReactNode } from "react";
import { errorField, errorMessage } from "./api";

export function useFieldErrors<F extends string>(fields: readonly F[], error: string | null) {
  // The field, and the error it was noted for: another error (from Delete, say) is about no field.
  const [errorFor, setErrorFor] = useState<{ field: F; message: string } | null>(null);
  const errorId = `${useId()}-error`;
  const line = (text: string | null): ReactNode =>
    text && (
      <p className="error" role="alert" id={errorId}>
        {text}
      </p>
    );
  // The error went (the next command started): what it was about goes with it, so a later error
  // that wasn't noted (Delete failing, say) isn't put under the old field even if worded the same.
  const [seen, setSeen] = useState(error);
  if (error !== seen) {
    setSeen(error);
    if (error === null && errorFor !== null) setErrorFor(null);
  }
  const noted = errorFor !== null && error !== null && errorFor.message === error;
  const about = (field: F) => noted && errorFor?.field === field;
  const note = (err: unknown) => {
    const field = errorField(err);
    setErrorFor(
      field && (fields as readonly string[]).includes(field) ? { field: field as F, message: errorMessage(err) } : null,
    );
  };
  return {
    /** Runs the form's command, noting which field its error is about (the error still goes on). */
    watch: async <T,>(command: () => Promise<T>): Promise<T> => {
      try {
        return await command();
      } catch (err) {
        note(err);
        throw err;
      }
    },
    /** What `field`'s input needs while the error is about it. */
    describe: (field: F) => (about(field) ? { "aria-invalid": true, "aria-describedby": errorId } : {}),
    /** The error, under `field`, when it is about it. */
    under: (field: F) => line(about(field) ? error : null),
    /** The error, under the form, when it is about no field in particular. */
    rest: noted ? null : line(error),
  };
}
