import { invoke, isTauri } from "@tauri-apps/api/core";
import type { z } from "zod";
import { AppErrorPayloadSchema } from "../schemas/project";

/**
 * Typed frontend error normalized from Rust `AppErrorPayload`, Zod contract failures,
 * or missing desktop runtime errors.
 */
export class IpcError extends Error {
  readonly code: string;
  readonly details?: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false, details?: string) {
    super(message);
    this.name = "IpcError";
    this.code = code;
    this.retryable = retryable;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export function normalizeIpcError(err: unknown): IpcError {
  if (err instanceof IpcError) {
    return err;
  }

  const parsedPayload = AppErrorPayloadSchema.safeParse(err);
  if (parsedPayload.success) {
    return new IpcError(
      parsedPayload.data.code,
      parsedPayload.data.message,
      parsedPayload.data.retryable,
      parsedPayload.data.details,
    );
  }

  if (typeof err === "string") {
    try {
      const json: unknown = JSON.parse(err);
      const parsedFromJson = AppErrorPayloadSchema.safeParse(json);
      if (parsedFromJson.success) {
        return new IpcError(
          parsedFromJson.data.code,
          parsedFromJson.data.message,
          parsedFromJson.data.retryable,
          parsedFromJson.data.details,
        );
      }
    } catch {
      // Plain string error from Tauri runtime.
    }
    return new IpcError("IPC_ERROR", err, false);
  }

  if (err instanceof Error) {
    return new IpcError("IPC_ERROR", err.message, false);
  }

  return new IpcError("UNKNOWN_ERROR", "An unexpected error occurred during IPC.", false);
}

export function isTauriRuntime(): boolean {
  return isTauri();
}

/**
 * Centralized typed wrapper around Tauri's `invoke`.
 * All React features and stores must go through `src/lib/ipc/` rather than
 * calling `@tauri-apps/api/core` directly.
 */
export async function invokeValidated<TResponse>(
  command: string,
  args: Record<string, unknown> | undefined,
  responseSchema: z.ZodType<TResponse>,
): Promise<TResponse> {
  if (!isTauriRuntime()) {
    throw new IpcError(
      "DESKTOP_RUNTIME_UNAVAILABLE",
      "Project storage requires the SenZ Studio macOS desktop runtime (`pnpm tauri dev`).",
      false,
    );
  }

  let rawResult: unknown;
  try {
    rawResult = args ? await invoke<unknown>(command, args) : await invoke<unknown>(command);
  } catch (err: unknown) {
    throw normalizeIpcError(err);
  }

  const parsed = responseSchema.safeParse(rawResult);
  if (!parsed.success) {
    throw new IpcError(
      "INVALID_IPC_RESPONSE",
      `Received unexpected response format from '${command}'.`,
      false,
      parsed.error.message,
    );
  }

  return parsed.data;
}
