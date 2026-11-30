import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useFieldErrors } from "./useFieldErrors";

const FIELDS = ["name", "lastConnected"] as const;
const nameError = { kind: "invalid", message: "Give them a name.", field: "name" };

describe("useFieldErrors", () => {
  it("shows an error under the field the core says it is about", async () => {
    const { result, rerender } = renderHook(({ error }) => useFieldErrors(FIELDS, error), {
      initialProps: { error: null as string | null },
    });
    await act(() => result.current.watch(() => Promise.reject(nameError)).catch(() => {}));
    rerender({ error: "Give them a name." });
    expect(result.current.under("name")).toBeTruthy();
    expect(result.current.describe("name")).toMatchObject({ "aria-invalid": true });
    expect(result.current.under("lastConnected")).toBeFalsy();
    expect(result.current.rest).toBeNull();
  });

  it("puts a later error that wasn't noted (Delete failing, say) under the form, not the old field", async () => {
    const { result, rerender } = renderHook(({ error }) => useFieldErrors(FIELDS, error), {
      initialProps: { error: null as string | null },
    });
    await act(() => result.current.watch(() => Promise.reject(nameError)).catch(() => {}));
    rerender({ error: "Give them a name." });
    rerender({ error: "Couldn't save your changes." });
    expect(result.current.under("name")).toBeFalsy();
    expect(result.current.describe("name")).toEqual({});
    expect(result.current.rest).toBeTruthy();
  });
});
