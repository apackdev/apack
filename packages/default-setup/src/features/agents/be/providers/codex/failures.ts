// Why something that Codex was asked came to nothing, in words for the user.

/** What went wrong, where it has a message. A model that refuses says why in JSON, and Codex passes that on as it came */
export function reasonIn(message: string): string {
  try {
    const { error } = JSON.parse(message) as { error?: { message?: string } };
    return error?.message?.trim() || message;
  } catch {
    return message;
  }
}
