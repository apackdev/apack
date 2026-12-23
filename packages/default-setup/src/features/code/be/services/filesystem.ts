import * as fs from 'fs/promises';
import * as path from 'path';
import { spawn, execFile } from 'child_process';
import { rgPath } from '@vscode/ripgrep';
import type {
  FileInfo,
  DirectoryContent,
  FileContent,
  CodeSystemError,
  SearchMatch,
  SearchOptions,
  SearchResult,
  QuickOpenResult,
} from '../types.ts';
import { createLogger } from '@apackdev/sdk/logger';
import { fileText, writeText } from '../utils/file-text.ts';
import { decodeNdjson } from '../utils/ndjson.ts';
import { withRepository } from '#features/sourceControl/be/repositories.ts';
import { agentChildEnvironment } from './shell-environment.ts';
import { resolveGitPath } from '../utils/resolve-cli.ts';
import { isNameTaken } from '../utils/taken-name.ts';

const logger = createLogger('filesystem');

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'm4v']);

/** The images a window draws. One of another kind is read as any file is, and found to be binary */
const IMAGE_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  webp: 'image/webp',
  bmp: 'image/bmp',
};

/** A value of ripgrep's JSON: its text, or where that is not UTF-8 its bytes */
interface RipgrepValue {
  text?: string;
  bytes?: string;
}

/** A line that matched, and where in its bytes */
interface RipgrepMatch {
  path: RipgrepValue;
  lines: RipgrepValue;
  line_number: number;
  submatches: Array<{ start: number; end: number }>;
}

/** What `rg --json` writes a line of: a line that matched, among what it says of files and of itself */
type RipgrepMessage = { type: 'match'; data: RipgrepMatch } | { type: 'begin' | 'context' | 'end' | 'summary' };

const ripgrepBytes = (value: RipgrepValue): Buffer =>
  value.text === undefined ? Buffer.from(value.bytes ?? '', 'base64') : Buffer.from(value.text);

/** A value's text, with what cannot be read of its bytes replaced */
const ripgrepText = (value: RipgrepValue): string => value.text ?? ripgrepBytes(value).toString();

/** The most places one search finds: past it a list no longer helps anyone, and ripgrep is stopped */
export const MAX_SEARCH_MATCHES = 10_000;

/** How much of a line is kept, and how much of that may stand before the first match: a list shows a line as one row */
const MAX_LINE_TEXT = 500;
const LINE_TEXT_BEFORE_MATCH = 100;

/** A line ripgrep found, its offsets into the line's bytes made offsets into its text */
function searchMatch({ lines, line_number, submatches }: RipgrepMatch): SearchMatch {
  const bytes = ripgrepBytes(lines);
  let byte = 0;
  let character = 0;
  /** The offset in the text of a place in the bytes no earlier than the one last asked about */
  const textOffset = (at: number): number => {
    character += bytes.toString('utf8', byte, at).length;
    byte = at;
    return character;
  };
  const places = submatches.map(({ start, end }) => ({ start: textOffset(start), end: textOffset(end) }));

  const text = ripgrepText(lines).trimEnd();
  const first = places[0]?.start ?? 0;
  const from = text.length > MAX_LINE_TEXT ? Math.max(0, first - LINE_TEXT_BEFORE_MATCH) : 0;
  const lineText = text.slice(from, from + MAX_LINE_TEXT);
  return {
    line: line_number,
    column: first + 1,
    lineText,
    ranges: places
      .map(({ start, end }) => ({ start: start - from, end: Math.min(end - from, lineText.length) }))
      .filter(({ start }) => start <= lineText.length),
  };
}

export class FileSystemRepository {
  private projectRoot: string;

  constructor(projectRoot: string) {
    this.projectRoot = projectRoot;
  }
  private validatePath(filePath: string): string {
    const normalizedPath = path.normalize(filePath);
    const absolutePath = path.isAbsolute(normalizedPath) ? normalizedPath : path.join(this.projectRoot, normalizedPath);

    // const relativePath = path.relative(PROJECT_ROOT, absolutePath)

    // if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    //   throw this.createError('INVALID_PATH', 'Access denied: Path is outside project directory', filePath)
    // }

    // Allow access to any path on the system
    return absolutePath;
  }

  private createError(code: CodeSystemError['code'], message: string, filePath?: string): Error {
    const error = new Error(message) as Error & { code: string; path?: string };
    error.code = code;
    if (filePath) error.path = filePath;
    return error;
  }

  async listDirectory(dirPath: string): Promise<DirectoryContent> {
    try {
      const validPath = this.validatePath(dirPath);
      const entries = await fs.readdir(validPath, { withFileTypes: true });

      const files: FileInfo[] = await Promise.all(
        entries.map(async (entry) => {
          const fullPath = path.join(validPath, entry.name);

          if (entry.isDirectory()) {
            return {
              name: entry.name,
              path: fullPath,
              type: 'directory' as const,
            };
          } else {
            // A link that leads nowhere has only itself to be read, and an entry that went since has nothing: one
            // entry that cannot be read is no reason to list none
            const stats = await fs
              .stat(fullPath)
              .catch(() => fs.lstat(fullPath))
              .catch(() => undefined);
            return {
              name: entry.name,
              path: fullPath,
              type: 'file' as const,
              size: stats?.size,
              modifiedAt: stats?.mtime,
              extension: path.extname(entry.name).slice(1),
            };
          }
        }),
      );

      files.sort((a, b) => {
        if (a.type !== b.type) {
          return a.type === 'directory' ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });

      return {
        path: validPath,
        files,
      };
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT') {
        throw this.createError('NOT_FOUND', 'Directory not found', dirPath);
      }
      if (code === 'EACCES') {
        throw this.createError('PERMISSION_DENIED', 'Permission denied', dirPath);
      }
      if (code === 'INVALID_PATH') {
        throw error;
      }
      throw this.createError('IO_ERROR', message, dirPath);
    }
  }

  async readFile(filePath: string): Promise<FileContent> {
    try {
      const validPath = this.validatePath(filePath);
      const stats = await fs.stat(validPath);

      if (stats.isDirectory()) {
        throw this.createError('IO_ERROR', 'Cannot read directory as file', filePath);
      }

      const ext = path.extname(validPath).slice(1).toLowerCase();

      if (VIDEO_EXTENSIONS.has(ext)) {
        return {
          path: validPath,
          content: '',
          encoding: 'utf-8',
          size: stats.size,
          isVideo: true,
        };
      }

      if (stats.size > MAX_FILE_SIZE) {
        throw this.createError('FILE_TOO_LARGE', `File size exceeds ${MAX_FILE_SIZE} bytes`, filePath);
      }

      const mimeType = IMAGE_MIME_TYPES[ext];

      if (mimeType) {
        const buffer = await fs.readFile(validPath);
        const base64 = buffer.toString('base64');
        return {
          path: validPath,
          content: `data:${mimeType};base64,${base64}`,
          encoding: 'base64',
          size: stats.size,
        };
      }

      const bytes = await fs.readFile(validPath);
      const read = { path: validPath, encoding: 'utf-8', size: stats.size };
      if (bytes.includes(0)) return { ...read, content: '', isBinary: true };
      const { text, isOtherEncoding } = fileText(bytes);
      return { ...read, content: text, ...(isOtherEncoding && { isOtherEncoding }) };
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT') {
        throw this.createError('NOT_FOUND', 'File not found', filePath);
      }
      if (code === 'EACCES') {
        throw this.createError('PERMISSION_DENIED', 'Permission denied', filePath);
      }
      if (code === 'EISDIR') {
        throw this.createError('IO_ERROR', 'Path is a directory, not a file', filePath);
      }
      if (code === 'FILE_TOO_LARGE' || code === 'INVALID_PATH' || code === 'IO_ERROR') {
        throw error;
      }
      throw this.createError('IO_ERROR', message, filePath);
    }
  }

  async writeFile(filePath: string, content: string): Promise<void> {
    try {
      const validPath = this.validatePath(filePath);
      await fs.mkdir(path.dirname(validPath), { recursive: true });
      await writeText(validPath, content);
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'EACCES') {
        throw this.createError('PERMISSION_DENIED', 'Permission denied', filePath);
      }
      if (code === 'INVALID_PATH') {
        throw error;
      }
      throw this.createError('IO_ERROR', message, filePath);
    }
  }

  async createDirectory(dirPath: string): Promise<void> {
    try {
      const validPath = this.validatePath(dirPath);
      await fs.mkdir(validPath, { recursive: true });
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'EACCES') {
        throw this.createError('PERMISSION_DENIED', 'Permission denied', dirPath);
      }
      if (code === 'INVALID_PATH') {
        throw error;
      }
      throw this.createError('IO_ERROR', message, dirPath);
    }
  }

  async deleteFile(filePath: string): Promise<void> {
    try {
      const validPath = this.validatePath(filePath);
      const stats = await fs.stat(validPath);

      if (stats.isDirectory()) {
        await fs.rm(validPath, { recursive: true, force: true });
      } else {
        await fs.unlink(validPath);
      }
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT') {
        throw this.createError('NOT_FOUND', 'File not found', filePath);
      }
      if (code === 'EACCES') {
        throw this.createError('PERMISSION_DENIED', 'Permission denied', filePath);
      }
      if (code === 'INVALID_PATH') {
        throw error;
      }
      throw this.createError('IO_ERROR', message, filePath);
    }
  }

  /** Refuses when something else already has the name `source` is about to take, which `fs.rename` would write over */
  private async refuseTaken(source: string, target: string): Promise<void> {
    if (await isNameTaken(source, target)) throw this.createError('IO_ERROR', `${target} already exists`, target);
  }

  async renameFile(oldPath: string, newPath: string): Promise<void> {
    try {
      const validOldPath = this.validatePath(oldPath);
      const validNewPath = this.validatePath(newPath);
      await this.refuseTaken(validOldPath, validNewPath);
      await fs.rename(validOldPath, validNewPath);
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT') {
        throw this.createError('NOT_FOUND', 'File not found', oldPath);
      }
      if (code === 'EACCES') {
        throw this.createError('PERMISSION_DENIED', 'Permission denied', oldPath);
      }
      if (code === 'INVALID_PATH' || code === 'IO_ERROR') {
        throw error;
      }
      throw this.createError('IO_ERROR', message, oldPath);
    }
  }

  /** Refuses to move a folder into itself or a folder in it, which leaves it nowhere to be */
  private refuseIntoItself(source: string, target: string): void {
    if (!(path.normalize(target) + path.sep).startsWith(path.normalize(source) + path.sep)) return;
    throw this.createError('IO_ERROR', 'Cannot move a directory into itself or its descendants', source);
  }

  /**
   * Refuses a move of several files into one folder when any would land on a name that is taken, another of them
   * included, or in itself: asked before the first is moved, so a move that is refused has moved nothing.
   */
  async refuseTakenMoves(sourcePaths: readonly string[], targetDir: string): Promise<void> {
    const landing = new Set<string>();
    for (const sourcePath of sourcePaths) {
      const source = this.validatePath(sourcePath);
      const target = path.join(this.validatePath(targetDir), path.basename(source));
      if (landing.has(target)) throw this.createError('IO_ERROR', `More than one of these would be ${target}`, target);
      landing.add(target);
      this.refuseIntoItself(source, target);
      await this.refuseTaken(source, target);
    }
  }

  async moveFile(sourcePath: string, targetDir: string): Promise<string> {
    try {
      const validSource = this.validatePath(sourcePath);
      const validTarget = this.validatePath(targetDir);
      const fileName = path.basename(validSource);
      const destPath = path.join(validTarget, fileName);

      this.refuseIntoItself(validSource, destPath);

      await fs.mkdir(validTarget, { recursive: true });
      await this.refuseTaken(validSource, destPath);
      await fs.rename(validSource, destPath);
      return destPath;
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT') {
        throw this.createError('NOT_FOUND', 'File not found', sourcePath);
      }
      if (code === 'EACCES') {
        throw this.createError('PERMISSION_DENIED', 'Permission denied', sourcePath);
      }
      if (code === 'INVALID_PATH' || code === 'IO_ERROR') {
        throw error;
      }
      throw this.createError('IO_ERROR', message, sourcePath);
    }
  }

  async copyFileInto(sourcePath: string, targetDir: string): Promise<string> {
    try {
      const validTarget = this.validatePath(targetDir);
      const fileName = path.basename(sourcePath);
      let destPath = path.join(validTarget, fileName);

      // Handle name conflicts by appending (1), (2), etc.
      const ext = path.extname(fileName);
      const baseName = path.basename(fileName, ext);
      let counter = 1;
      while (true) {
        try {
          await fs.access(destPath);
          destPath = path.join(validTarget, `${baseName} (${counter})${ext}`);
          counter++;
        } catch {
          break; // File doesn't exist, safe to use
        }
      }

      await fs.copyFile(sourcePath, destPath);
      return destPath;
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT') {
        throw this.createError('NOT_FOUND', 'File not found', sourcePath);
      }
      if (code === 'EACCES') {
        throw this.createError('PERMISSION_DENIED', 'Permission denied', sourcePath);
      }
      if (code === 'INVALID_PATH') {
        throw error;
      }
      throw this.createError('IO_ERROR', message, sourcePath);
    }
  }

  async getFileInfo(filePath: string): Promise<FileInfo> {
    try {
      const validPath = this.validatePath(filePath);
      const stats = await fs.stat(validPath);
      const name = path.basename(validPath);

      return {
        name,
        path: validPath,
        type: stats.isDirectory() ? 'directory' : 'file',
        size: stats.size,
        modifiedAt: stats.mtime,
        extension: stats.isFile() ? path.extname(name).slice(1) : undefined,
      };
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT') {
        throw this.createError('NOT_FOUND', 'File not found', filePath);
      }
      if (code === 'EACCES') {
        throw this.createError('PERMISSION_DENIED', 'Permission denied', filePath);
      }
      if (code === 'INVALID_PATH') {
        throw error;
      }
      throw this.createError('IO_ERROR', message, filePath);
    }
  }

  /** Every file with a match, up to `MAX_SEARCH_MATCHES` matches in all: `complete` says whether that was all of them */
  async searchFiles(
    options: SearchOptions,
    onProgress?: (filesSearched: number, totalFiles: number, currentFile?: string) => void,
    onResult?: (result: SearchResult) => void,
    /** Ends the search when it aborts: ripgrep is stopped, and the search rejects with the signal's reason */
    signal?: AbortSignal,
  ): Promise<{ results: SearchResult[]; complete: boolean }> {
    try {
      const validPath = this.validatePath(options.path);
      const results: SearchResult[] = [];

      // Build ripgrep command arguments
      const args: string[] = [];

      // Add search pattern, named as one (`-e`) so text that begins with a dash is not read as an option
      if (!options.useRegex) args.push('-F');
      args.push('-e', options.query);

      // Add options
      if (!options.caseSensitive) args.push('-i');
      if (options.wholeWord) args.push('-w');

      // Add line numbers and column info
      args.push('--line-number', '--column', '--with-filename');

      // JSON output for easier parsing
      args.push('--json');

      // A file it may not read is passed over in silence, so what it does say of an error is about the search itself
      args.push('--no-messages');

      // Include/exclude patterns - support comma-separated values
      if (options.includePattern) {
        const patterns = options.includePattern
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);
        for (const pattern of patterns) {
          const glob = pattern.includes('/') && !pattern.includes('*') ? `${pattern}/**` : pattern;
          args.push('-g', glob);
        }
      }
      if (options.excludePattern) {
        const patterns = options.excludePattern
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);
        for (const pattern of patterns) {
          const glob = pattern.includes('/') && !pattern.includes('*') ? `${pattern}/**` : pattern;
          args.push('-g', `!${glob}`);
        }
      }

      // Search path
      args.push(validPath);

      return new Promise((resolve, reject) => {
        const rg = spawn(rgPath, args, { signal });

        let currentResult: SearchResult | null = null;
        let filesSearched = 0;
        let matchCount = 0;
        let complete = true;
        let errorOutput = '';

        // One JSON value a line, read as lines: a read ends wherever the pipe did, in the middle of a line and
        // of a character as often as not, so what is parsed is what the decoder has put back together
        const read = (async () => {
          for await (const line of decodeNdjson(rg.stdout)) {
            // Every line ripgrep writes is JSON: one that is not was too long to be read, and ended the reading
            if (!line.ok) {
              complete = false;
              break;
            }
            const message = line.value as RipgrepMessage;
            if (message.type !== 'match') continue;
            if (matchCount >= MAX_SEARCH_MATCHES) {
              complete = false;
              break;
            }

            const filePath = ripgrepText(message.data.path);

            if (!currentResult || currentResult.path !== filePath) {
              if (currentResult) {
                results.push(currentResult);
                onResult?.(currentResult);
              }

              currentResult = {
                path: filePath,
                matches: [],
              };

              filesSearched++;
              onProgress?.(filesSearched, -1, filePath);
            }

            currentResult.matches.push(searchMatch(message.data));
            matchCount += message.data.submatches.length;
          }
          if (!complete) rg.kill();
        })();
        // What it failed with is answered when ripgrep has gone, which is later, and never where the search was stopped
        read.catch(() => {});

        rg.stderr.on('data', (data) => {
          errorOutput += data.toString();
        });

        rg.on('close', async (code) => {
          // The process is gone, and what it wrote may still be on its way through the decoder
          // Stopped by its caller: whatever it had found is not an answer to anything still asked
          if (signal?.aborted) {
            reject(signal.reason);
            return;
          }
          try {
            await read;
          } catch (error) {
            reject(this.createError('SEARCH_ERROR', `Search output could not be read: ${(error as Error).message}`));
            return;
          }
          if (currentResult) {
            results.push(currentResult);
            onResult?.(currentResult);
          }

          // 0 is matches found, 1 none, and 2 an error, which was only a file it could not read when it says nothing of it
          if (!complete || code === 0 || code === 1 || (code === 2 && !errorOutput)) {
            resolve({ results, complete });
          } else {
            // Check if ripgrep is not installed
            if (errorOutput.includes('command not found') || errorOutput.includes('not recognized')) {
              reject(this.createError('SEARCH_ERROR', 'ripgrep (rg) is not installed. Please install it to use search functionality.'));
            } else {
              reject(this.createError('SEARCH_ERROR', `Search failed: ${errorOutput}`));
            }
          }
        });

        rg.on('error', (err) => {
          // The abort itself, which the exit that follows it answers
          if (signal?.aborted) return;
          if (err.message.includes('ENOENT')) {
            reject(this.createError('SEARCH_ERROR', 'ripgrep (rg) is not installed. Please install it to use search functionality.'));
          } else {
            reject(this.createError('SEARCH_ERROR', `Failed to start search: ${err.message}`));
          }
        });
      });
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'SEARCH_ERROR' || signal?.aborted) {
        throw error;
      }
      throw this.createError('SEARCH_ERROR', message);
    }
  }

  // Get all files for quick open, respecting .gitignore
  async getAllFiles(rootPath: string): Promise<QuickOpenResult[]> {
    const validPath = this.validatePath(rootPath);

    // Try git ls-files first (respects all gitignore rules)
    try {
      const files = await this.getFilesViaGit(validPath);
      if (files.length > 0) return files;
    } catch {
      // Not a git repo, git not available, or a repository that is not trusted — fall back
    }

    return this.getFilesViaWalk(validPath);
  }

  /**
   * The files git lists under a folder, what it ignores left out. Rejects in a repository that would have git run a
   * program of its own choosing and that the user has not trusted, as the commit panel refuses it. Its hooks are not
   * asked about, since listing files runs none.
   */
  private async getFilesViaGit(rootPath: string): Promise<QuickOpenResult[]> {
    const { trusted, asks } = await withRepository(rootPath, (repository) => repository.readTrust());
    if (!trusted && asks.some((ask) => ask.kind !== 'hook')) throw new Error(`${rootPath} is in a repository that is not trusted`);

    return new Promise((resolve, reject) => {
      execFile(
        resolveGitPath(),
        // Ended with NUL rather than a line, which is what keeps git from quoting a name that is not ASCII
        ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
        { cwd: rootPath, maxBuffer: 10 * 1024 * 1024, env: { ...agentChildEnvironment(process.env), GIT_OPTIONAL_LOCKS: '0' } },
        (error, stdout) => {
          if (error) return reject(error);

          const results: QuickOpenResult[] = stdout
            .split('\0')
            .filter(Boolean)
            .map((relativePath) => ({
              path: path.join(rootPath, relativePath),
              relativePath,
              name: path.basename(relativePath),
              type: 'file' as const,
              extension: path.extname(relativePath).slice(1),
            }));

          resolve(results);
        },
      );
    });
  }

  private async getFilesViaWalk(
    rootPath: string,
    excludePatterns: string[] = [
      'node_modules',
      '.git',
      '.next',
      'dist',
      'build',
      'coverage',
      '.turbo',
      '.cache',
      '.vscode',
      '.idea',
      '*.log',
      '*.lock',
    ],
  ): Promise<QuickOpenResult[]> {
    const results: QuickOpenResult[] = [];

    const shouldExclude = (filePath: string): boolean => {
      const relativePath = path.relative(rootPath, filePath);
      return excludePatterns.some((pattern) => {
        if (pattern.includes('*')) {
          const regex = new RegExp(pattern.replace(/\*/g, '.*'));
          return regex.test(relativePath);
        }
        return relativePath.split(path.sep).some((part) => part === pattern);
      });
    };

    const walk = async (dir: string) => {
      if (shouldExclude(dir)) return;

      try {
        const entries = await fs.readdir(dir, { withFileTypes: true });

        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          if (shouldExclude(fullPath)) continue;

          if (entry.isDirectory()) {
            await walk(fullPath);
          } else {
            const relativePath = path.relative(rootPath, fullPath);
            results.push({
              path: fullPath,
              relativePath,
              name: entry.name,
              type: 'file',
              extension: path.extname(entry.name).slice(1),
            });
          }
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EACCES') {
          logger.error(`Error reading directory ${dir}`, { error });
        }
      }
    };

    await walk(rootPath);
    return results;
  }
}
