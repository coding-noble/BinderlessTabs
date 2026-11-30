/*
 * Writes a file in the browser's own storage (Origin Private File System) for browsers whose
 * file handles have no createWritable(), which is Safari on iPhone and iPad. There, a file can
 * only be written through a sync access handle, and those exist only in a worker.
 */

interface SyncAccessHandle {
  truncate(size: number): void
  write(data: Uint8Array, o?: { at?: number }): number
  flush(): void
  close(): void
}

interface Request {
  id: number
  /** Folder names from the storage's root down to the file, the file's name last. */
  path: string[]
  data: ArrayBuffer
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null
  postMessage(m: { id: number; error?: string }): void
}

scope.onmessage = async (e) => {
  const { id, path, data } = e.data
  let handle: SyncAccessHandle | null = null
  try {
    let dir = await navigator.storage.getDirectory()
    for (const part of path.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true })
    const file = await dir.getFileHandle(path[path.length - 1], { create: true })
    handle = await (file as unknown as { createSyncAccessHandle(): Promise<SyncAccessHandle> }).createSyncAccessHandle()
    handle.truncate(0)
    const bytes = new Uint8Array(data)
    let at = 0
    while (at < bytes.length) at += handle.write(bytes.subarray(at), { at })
    handle.flush()
    scope.postMessage({ id })
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) })
  } finally {
    handle?.close()
  }
}
