// Files the person attaches in the chat. They NEVER leave the browser: the agent and the
// model only hear a name, a type and a size, never the content, so nothing can be "read"
// wrongly. A platform's own code asks for a file by name (getAttachment) when a tool the
// person approved needs it.

/** What a platform accepts. A platform that gives no rule gets no attach button. */
export interface AttachmentRule {
  /** Exact MIME types, e.g. ["image/png", "image/jpeg"]. */
  accept: string[];
  /** Largest file in bytes. */
  maxBytes: number;
  /** How many files one message may carry (the platform admin's choice). Default 3. */
  maxFiles?: number;
}

/** What is told to the agent about a file: no content. */
export interface AttachmentInfo {
  name: string;
  type: string;
  size: number;
}

const files = new Map<string, File>();

export type AddResult = { ok: true; info: AttachmentInfo } | { ok: false; reason: "type" | "size" };

export function addAttachment(file: File, rule: AttachmentRule): AddResult {
  if (!rule.accept.includes(file.type)) return { ok: false, reason: "type" };
  if (file.size > rule.maxBytes) return { ok: false, reason: "size" };
  files.set(file.name, file);
  return { ok: true, info: { name: file.name, type: file.type, size: file.size } };
}

export function removeAttachment(name: string): void {
  files.delete(name);
}

/** For the platform's own code: the file the person attached under this name, if still here. */
export function getAttachment(name: string): File | undefined {
  return files.get(name);
}
