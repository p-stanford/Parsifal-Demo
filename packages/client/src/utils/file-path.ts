import type { FileEntry } from '@/api/parsifal/files'

export function getClipboardPathForEntry(entry: FileEntry): string {
  return entry.absolutePath || entry.path
}
