import { Unzip, UnzipInflate } from 'fflate'
import { benignMediaPath, dangerousBinaryPath, type SkillFile } from '@skillguard/core'
import { MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES } from '@skillguard/core/limits'

export type Picked = { file: File; path: string }
export type DroppedResult = { picked: Picked[]; dropped: number; reasons: string[] }
export type ReadPickedResult = {
  files: SkillFile[]
  notes: string[]
  skippedFiles: number
  skippedReasons: string[]
  truncated: boolean
}

export async function droppedFiles(transfer: DataTransfer): Promise<DroppedResult> {
  const entries = [...transfer.items].map(item => item.webkitGetAsEntry?.()).filter(entry => entry !== null && entry !== undefined)
  const fallback = [...transfer.files].map(file => ({ file, path: file.name }))
  if (!entries.length) return { picked: fallback, dropped: 0, reasons: [] }
  const picked: Picked[] = []
  let dropped = 0
  let hitDepth = false
  let hitFileCap = false
  async function walk(entry: FileSystemEntry, depth: number) {
    if (depth > 20) { dropped++; hitDepth = true; return }
    if (picked.length >= MAX_FILES) { dropped++; hitFileCap = true; return }
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject))
      picked.push({ file, path: entry.fullPath.replace(/^\//, '') })
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
        if (!batch.length) break
        for (const child of batch) await walk(child, depth + 1)
      }
    }
  }
  for (const entry of entries) await walk(entry, 0)
  const reasons: string[] = []
  if (hitDepth) reasons.push('Directory nesting exceeded 20-level limit')
  if (hitFileCap) reasons.push(`Selection exceeded ${MAX_FILES}-file limit`)
  return { picked, dropped, reasons }
}

function isUnsafeZipPath(name: string): boolean {
  const normalized = name.replace(/\\/g, '/')
  return normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized) || normalized.split('/').includes('..')
}

export function extractZipStreaming(
  archiveBytes: Uint8Array,
  existingFiles: number,
  existingBytes: number,
): { entries: { name: string; content: Uint8Array }[]; skipped: number; reasons: string[] } {
  const entries: { name: string; content: Uint8Array }[] = []
  let skipped = 0
  const reasons = new Set<string>()
  let totalBytes = existingBytes
  let admittedFiles = existingFiles

  const unzip = new Unzip(stream => {
    const name = stream.name
    if (name.endsWith('/')) return
    if (isUnsafeZipPath(name)) {
      skipped++
      reasons.add('ZIP entry contained unsafe path traversal')
      return
    }
    if (admittedFiles >= MAX_FILES) {
      skipped++
      reasons.add(`ZIP exceeded ${MAX_FILES}-file limit`)
      return
    }
    const chunks: Uint8Array[] = []
    let entryBytes = 0
    let aborted = false

    stream.ondata = (err, chunk, final) => {
      if (aborted) return
      if (err) {
        aborted = true
        skipped++
        reasons.add('Malformed ZIP entry')
        return
      }
      if (chunk && chunk.length > 0) {
        entryBytes += chunk.length
        if (entryBytes > MAX_FILE_BYTES || totalBytes + entryBytes > MAX_TOTAL_BYTES) {
          aborted = true
          skipped++
          reasons.add(entryBytes > MAX_FILE_BYTES ? 'ZIP entry exceeded 256 KB inflated limit' : 'ZIP exceeded 4 MB total inflated limit')
          return
        }
        chunks.push(chunk)
      }
      if (final) {
        const merged = new Uint8Array(entryBytes)
        let offset = 0
        for (const part of chunks) { merged.set(part, offset); offset += part.length }
        totalBytes += entryBytes
        admittedFiles++
        entries.push({ name, content: merged })
      }
    }
    stream.start()
  })
  unzip.register(UnzipInflate)
  unzip.push(archiveBytes, true)
  return { entries, skipped, reasons: [...reasons] }
}

export async function readPicked(
  picked: Picked[],
  extraSkipped = 0,
  extraReasons: string[] = [],
): Promise<ReadPickedResult> {
  const files: SkillFile[] = []
  let bytes = 0
  let skipped = extraSkipped
  const reasons = new Set<string>(extraReasons)
  const decoder = new TextDecoder()

  function add(path: string, content: Uint8Array) {
    if (benignMediaPath(path)) {
      files.push({ path, text: '', binary: false })
      return
    }
    const text = decoder.decode(content)
    const binary = text.includes('\0') || dangerousBinaryPath(path)
    files.push({ path, text: binary ? '' : text, binary })
    bytes += content.length
  }

  for (const { file, path } of picked) {
    if (files.length >= MAX_FILES) {
      skipped++
      reasons.add(`Selection exceeded ${MAX_FILES}-file limit`)
      continue
    }
    if (/\.zip$/i.test(path)) {
      if (file.size > MAX_TOTAL_BYTES) {
        skipped++
        reasons.add('ZIP archive exceeded 4 MB limit')
        continue
      }
      let extracted: ReturnType<typeof extractZipStreaming>
      try {
        extracted = extractZipStreaming(new Uint8Array(await file.arrayBuffer()), files.length, bytes)
      } catch {
        throw new Error(`Could not read ${file.name}. Try dropping the extracted files.`)
      }
      skipped += extracted.skipped
      for (const reason of extracted.reasons) reasons.add(reason)
      for (const entry of extracted.entries) add(entry.name, entry.content)
    } else if (benignMediaPath(path)) {
      files.push({ path, text: '', binary: false })
    } else if (file.size <= MAX_FILE_BYTES && bytes + file.size <= MAX_TOTAL_BYTES) {
      add(path, new Uint8Array(await file.arrayBuffer()))
    } else {
      if (dangerousBinaryPath(path)) {
        files.push({ path, text: '', binary: true })
      }
      skipped++
      reasons.add(file.size > MAX_FILE_BYTES ? 'File exceeded 256 KB limit' : 'Selection exceeded 4 MB total limit')
    }
  }
  if (!files.length) throw new Error('No files fit within the scan limits. Try a smaller selection.')
  const skippedReasons = [...reasons]
  return {
    files,
    notes: skipped ? [`${skipped} files exceeded the scan limits or were skipped.`] : [],
    skippedFiles: skipped,
    skippedReasons,
    truncated: skipped > 0,
  }
}
