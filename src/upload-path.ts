// file.upload reads from the server's disk, so a prompt-injected agent could otherwise upload ~/.ssh or .env to Discord.
// Local uploads are off unless DISCORD_MCP_UPLOAD_DIR is set, and then only files inside that directory are allowed.
import fs from 'node:fs';
import path from 'node:path';
import { fetchRemoteFile, isRemoteUrl, type RemoteFileOptions } from './remote-file.js';

export const UPLOAD_DIR_ENV = 'DISCORD_MCP_UPLOAD_DIR';

export interface UploadSource {
  data: string | Buffer;
  name: string;
}

/**
 * What to hand to discord.js for uploads, emojis and stickers: http(s) URLs are downloaded here through the
 * address guard in remote-file.ts (never fetched by discord.js), local paths go through resolveUploadPath.
 */
export async function resolveUploadSource(
  input: string,
  uploadDir: string | undefined,
  remoteOptions?: RemoteFileOptions,
): Promise<UploadSource> {
  if (isRemoteUrl(input)) return fetchRemoteFile(input, remoteOptions);
  const local = resolveUploadPath(input, uploadDir);
  return { data: local, name: path.basename(local) };
}

/**
 * Returns the path to hand to discord.js. http(s) URLs pass through unchanged; local paths
 * (relative ones resolve against the upload directory) must resolve, after symlinks, to a file inside it.
 */
export function resolveUploadPath(filePath: string, uploadDir: string | undefined): string {
  if (/^https?:\/\//i.test(filePath)) return filePath;

  if (!uploadDir) {
    throw new Error(`Uploading local files is disabled. Set ${UPLOAD_DIR_ENV} to a directory to allow uploads from it.`);
  }

  const lexicalRoot = path.resolve(uploadDir);
  const root = fs.realpathSync(lexicalRoot);
  // Reject escapes before touching the filesystem: realpathSync on a UNC input (\\host\share)
  // would open an SMB connection on Windows, and its errors would reveal which paths exist.
  const candidate = path.resolve(root, filePath);
  if (!isInside(root, candidate) && !isInside(lexicalRoot, candidate)) {
    throw new Error(`File is outside ${UPLOAD_DIR_ENV}: ${filePath}`);
  }
  let target: string;
  try {
    target = fs.realpathSync(candidate);
  } catch {
    throw new Error(`File not found in ${UPLOAD_DIR_ENV}: ${filePath}`);
  }

  if (!isInside(root, target)) {
    throw new Error(`File is outside ${UPLOAD_DIR_ENV}: ${filePath}`);
  }
  if (!fs.statSync(target).isFile()) {
    throw new Error(`Not a file: ${filePath}`);
  }
  return target;
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}
