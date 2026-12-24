import { unzipSync } from 'fflate'
import type { SkillFile } from '@skillguard/core'
import { MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES } from '@skillguard/core/limits'

type Picked = { file: File; path: string }

export async function droppedFiles(transfer: DataTransfer): Promise<Picked[]> {
  const entries = [...transfer.items].map(item => item.webkitGetAsEntry?.()).filter(entry => entry !== null && entry !== undefined)
  const fallback = [...transfer.files].map(file => ({ file, path: file.name }))
  if (!entries.length) return fallback
  const picked: Picked[] = []
  async function walk(entry: FileSystemEntry, depth: number) {
    if (picked.length > MAX_FILES || depth > 20) return
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject))
      picked.push({ file, path: entry.fullPath.replace(/^\//, '') })
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      while (picked.length <= MAX_FILES) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
        if (!batch.length) break
        for (const child of batch) await walk(child, depth + 1)
      }
    }
  }
  for (const entry of entries) await walk(entry, 0)
  return picked
}

export async function readPicked(picked: Picked[]) {
  const files: SkillFile[] = []
  let bytes = 0
  let skipped = 0
  const decoder = new TextDecoder()
  function add(path: string, content: Uint8Array) {
    const text = decoder.decode(content)
    const binary = text.includes('\0') || /\.(?:exe|dll|so|dylib|wasm|bin|class)$/i.test(path)
    files.push({ path, text: binary ? '' : text, binary })
    bytes += content.length
  }
  for (const { file, path } of picked) {
    if (files.length >= MAX_FILES) { skipped++; continue }
    if (/\.zip$/i.test(path)) {
      if (file.size > MAX_TOTAL_BYTES) { skipped++; continue }
      let admitted = 0
      let admittedBytes = 0
      let entries: Record<string, Uint8Array>
      try {
        entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
          filter(entry) {
            if (entry.name.endsWith('/')) return false
            if (entry.originalSize > MAX_FILE_BYTES || admitted + files.length >= MAX_FILES ||
                admittedBytes + bytes + entry.originalSize > MAX_TOTAL_BYTES) {
              skipped++
              return false
            }
            admitted++
            admittedBytes += entry.originalSize
            return true
          },
        })
      } catch {
        throw new Error(`Could not read ${file.name}. Try dropping the extracted files.`)
      }
      for (const [name, content] of Object.entries(entries)) add(name, content)
    } else if (file.size <= MAX_FILE_BYTES && bytes + file.size <= MAX_TOTAL_BYTES) {
      add(path, new Uint8Array(await file.arrayBuffer()))
    } else {
      if (/(?:^|\/)(?:node_modules|\.venv)(?:\/|$)|\.(?:exe|dll|so|dylib|wasm|bin|class)$/i.test(path)) {
        files.push({ path, text: '', binary: true })
      }
      skipped++
    }
  }
  if (!files.length) throw new Error('No files fit within the scan limits. Try a smaller selection.')
  return { files, notes: skipped ? [`${skipped} files exceeded the scan limits or were read as metadata only.`] : [] }
}
