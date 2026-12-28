import { Request, Response, NextFunction, RequestHandler } from "express";
import multer from "multer";
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  AudioFileData,
  AudioImportTrack,
  getAudioMimeType,
  importAudioFilesForUser,
  isGenre,
  isLanguage,
  scanAudioFilesForUser,
  summarizeAudioImport,
} from "./music-import";

const CHUNK_SIZE = 2 * 1024 * 1024;
const MAX_CHUNK_SIZE = 4 * 1024 * 1024;
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const MAX_FILES = 20;
const MAX_CHUNKS = Math.ceil(MAX_FILE_SIZE / CHUNK_SIZE);
const UPLOAD_TTL_MS = 30 * 60 * 1000;
const UPLOAD_DIRECTORY = path.join(os.tmpdir(), "theend-audio-import");
const uploadIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const audioExtensions = new Set([
  ".mp3",
  ".wav",
  ".m4a",
  ".aac",
  ".flac",
  ".ogg",
  ".opus",
  ".wma",
  ".aiff",
  ".aif",
]);

interface StagedUpload {
  userId: number;
  uploadId: string;
  filename: string;
  mimeType: string;
  totalChunks: number;
  nextChunk: number;
  bytesReceived: number;
  chunkHashes: string[];
  filePath: string;
  expiry?: NodeJS.Timeout;
}

interface ChunkedImportTrack {
  uploadId: string;
  genre: AudioImportTrack["genre"];
  language: AudioImportTrack["language"];
}

const stagedUploads = new Map<string, StagedUpload>();
const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CHUNK_SIZE, files: 1, fields: 4, fieldSize: 512 },
});

function uploadKey(userId: number, uploadId: string): string {
  return `${userId}:${uploadId}`;
}

function removeStagedUpload(upload: StagedUpload): void {
  const key = uploadKey(upload.userId, upload.uploadId);
  if (stagedUploads.get(key) !== upload) return;

  stagedUploads.delete(key);
  if (upload.expiry) clearTimeout(upload.expiry);
  void fs.promises.unlink(upload.filePath).catch((error: unknown) => {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return;
    }
    console.error("Failed to remove staged audio upload:", error);
  });
}

function refreshExpiry(upload: StagedUpload): void {
  if (upload.expiry) clearTimeout(upload.expiry);
  upload.expiry = setTimeout(() => removeStagedUpload(upload), UPLOAD_TTL_MS);
  upload.expiry.unref();
}

function runWithChunkUpload(
  handler: (req: Request, res: Response) => Promise<void>
): RequestHandler {
  return (req, res, next: NextFunction) => {
    chunkUpload.single("chunk")(req, res, (error?: unknown) => {
      if (error) {
        const message = error instanceof Error ? error.message : "Upload failed";
        res.status(400).json({ error: message });
        return;
      }
      handler(req, res).catch(next);
    });
  };
}

function getUserId(req: Request, res: Response): number | null {
  if (!req.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  return req.userId;
}

export const receiveAudioChunk = runWithChunkUpload(async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;

  const file = req.file;
  const { uploadId, filename, index: indexValue, totalChunks: totalValue } =
    req.body as Record<string, string>;
  const index = Number(indexValue);
  const totalChunks = Number(totalValue);
  if (
    !file ||
    !uploadIdPattern.test(uploadId ?? "") ||
    typeof filename !== "string" ||
    !filename ||
    !Number.isSafeInteger(index) ||
    !Number.isSafeInteger(totalChunks) ||
    totalChunks < 1 ||
    totalChunks > MAX_CHUNKS ||
    index < 0 ||
    index >= totalChunks
  ) {
    res.status(400).json({ error: "Invalid audio upload chunk." });
    return;
  }

  const safeFilename = path.basename(filename);
  if (!audioExtensions.has(path.extname(safeFilename).toLowerCase())) {
    res.status(400).json({ error: "Unsupported audio format." });
    return;
  }
  if (
    file.buffer.length === 0 ||
    file.buffer.length > CHUNK_SIZE ||
    (index < totalChunks - 1 && file.buffer.length !== CHUNK_SIZE)
  ) {
    res.status(400).json({ error: "Audio upload chunk has an invalid size." });
    return;
  }

  const key = uploadKey(userId, uploadId);
  let upload = stagedUploads.get(key);
  const chunkHash = crypto
    .createHash("sha256")
    .update(file.buffer)
    .digest("hex");

  if (!upload) {
    if (index !== 0) {
      res.status(409).json({ error: "The first audio chunk is missing." });
      return;
    }

    const userDirectory = path.join(UPLOAD_DIRECTORY, String(userId));
    const filePath = path.join(userDirectory, `${uploadId}.upload`);
    try {
      await fs.promises.mkdir(userDirectory, { recursive: true });
      await fs.promises.writeFile(filePath, file.buffer, { flag: "wx" });
    } catch (error) {
      console.error("Failed to store audio upload chunk:", error);
      res.status(500).json({ error: "Unable to store audio upload chunk." });
      return;
    }

    upload = {
      userId,
      uploadId,
      filename: safeFilename,
      mimeType: getAudioMimeType(safeFilename),
      totalChunks,
      nextChunk: 1,
      bytesReceived: file.buffer.length,
      chunkHashes: [chunkHash],
      filePath,
    };
    stagedUploads.set(key, upload);
    refreshExpiry(upload);
    res.json({ received: index });
    return;
  }

  if (
    upload.filename !== safeFilename ||
    upload.totalChunks !== totalChunks
  ) {
    res.status(409).json({ error: "Audio upload details changed between chunks." });
    return;
  }
  if (index < upload.nextChunk) {
    if (upload.chunkHashes[index] === chunkHash) {
      refreshExpiry(upload);
      res.json({ received: index, duplicate: true });
    } else {
      res.status(409).json({ error: "Audio upload chunk does not match." });
    }
    return;
  }
  if (index !== upload.nextChunk) {
    res.status(409).json({ error: `Expected audio chunk ${upload.nextChunk}.` });
    return;
  }
  if (upload.bytesReceived + file.buffer.length > MAX_FILE_SIZE) {
    removeStagedUpload(upload);
    res.status(413).json({ error: "Audio file exceeds the 50 MB limit." });
    return;
  }

  try {
    await fs.promises.appendFile(upload.filePath, file.buffer);
  } catch (error) {
    console.error("Failed to store audio upload chunk:", error);
    removeStagedUpload(upload);
    res.status(500).json({ error: "Unable to store audio upload chunk." });
    return;
  }

  upload.bytesReceived += file.buffer.length;
  upload.chunkHashes.push(chunkHash);
  upload.nextChunk++;
  refreshExpiry(upload);
  res.json({ received: index });
});

function parseUploadIds(value: unknown): string[] | null {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > MAX_FILES ||
    !value.every(
      (id): id is string =>
        typeof id === "string" && uploadIdPattern.test(id)
    ) ||
    new Set(value).size !== value.length
  ) {
    return null;
  }
  return value;
}

export const cancelChunkedAudioUploads: RequestHandler = (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;

  const body: unknown = req.body;
  const uploadIds =
    typeof body === "object" && body !== null && "uploadIds" in body
      ? parseUploadIds(body.uploadIds)
      : null;
  if (!uploadIds) {
    res.status(400).json({ error: "Choose valid audio uploads to cancel." });
    return;
  }

  const uploads = uploadIds
    .map((uploadId) => stagedUploads.get(uploadKey(userId, uploadId)))
    .filter((upload): upload is StagedUpload => upload !== undefined);
  uploads.forEach(removeStagedUpload);
  res.json({ cancelled: uploads.length });
};

function getReadyUploads(
  userId: number,
  uploadIds: string[]
): StagedUpload[] | null {
  const uploads = uploadIds.map((uploadId) =>
    stagedUploads.get(uploadKey(userId, uploadId))
  );
  const readyUploads = uploads.filter(
    (upload): upload is StagedUpload =>
      upload !== undefined &&
      upload.nextChunk === upload.totalChunks &&
      upload.bytesReceived > 0
  );
  return readyUploads.length === uploads.length ? readyUploads : null;
}

async function readAudioFiles(
  uploads: StagedUpload[]
): Promise<AudioFileData[]> {
  return Promise.all(
    uploads.map(async (upload) => ({
      filename: upload.filename,
      mimeType: upload.mimeType,
      buffer: await fs.promises.readFile(upload.filePath),
    }))
  );
}

export const scanChunkedAudioFiles: RequestHandler = async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;

  const body: unknown = req.body;
  const uploadIds =
    typeof body === "object" && body !== null && "uploadIds" in body
      ? parseUploadIds(body.uploadIds)
      : null;
  if (!uploadIds) {
    res.status(400).json({ error: "Choose valid audio files to scan." });
    return;
  }

  const uploads = getReadyUploads(userId, uploadIds);
  if (!uploads) {
    res.status(400).json({ error: "An audio upload is incomplete or expired." });
    return;
  }

  try {
    const files = await readAudioFiles(uploads);
    const results = await scanAudioFilesForUser(userId, files);
    uploads.forEach(refreshExpiry);
    res.json({
      files: results.map((result, index) => ({
        ...result,
        uploadId: uploadIds[index],
      })),
    });
  } catch (error) {
    console.error("Failed to scan chunked audio upload:", error);
    res.status(500).json({ error: "Unable to scan audio files." });
  }
};

function parseImportTracks(value: unknown): ChunkedImportTrack[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_FILES) {
    return null;
  }

  const tracks: ChunkedImportTrack[] = [];
  for (const item of value) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("uploadId" in item) ||
      typeof item.uploadId !== "string" ||
      !uploadIdPattern.test(item.uploadId) ||
      !("genre" in item) ||
      !isGenre(item.genre) ||
      !("language" in item) ||
      !isLanguage(item.language)
    ) {
      return null;
    }
    tracks.push({
      uploadId: item.uploadId,
      genre: item.genre,
      language: item.language,
    });
  }

  return new Set(tracks.map((track) => track.uploadId)).size === tracks.length
    ? tracks
    : null;
}

export const importChunkedAudioFiles: RequestHandler = async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;

  const body: unknown = req.body;
  const tracks =
    typeof body === "object" && body !== null && "tracks" in body
      ? parseImportTracks(body.tracks)
      : null;
  if (!tracks) {
    res.status(400).json({ error: "Choose a valid genre and language for every track." });
    return;
  }

  const uploads = getReadyUploads(
    userId,
    tracks.map((track) => track.uploadId)
  );
  if (!uploads) {
    res.status(400).json({ error: "An audio upload is incomplete or expired." });
    return;
  }

  try {
    const files = await readAudioFiles(uploads);
    const importTracks: AudioImportTrack[] = files.map((file, index) => ({
      ...file,
      genre: tracks[index].genre,
      language: tracks[index].language,
    }));
    const results = await importAudioFilesForUser(userId, importTracks);

    results.forEach((result, index) => {
      if (result.status === "failed") refreshExpiry(uploads[index]);
      else removeStagedUpload(uploads[index]);
    });
    res.json(summarizeAudioImport(results));
  } catch (error) {
    console.error("Failed to import chunked audio files:", error);
    res.status(500).json({ error: "Unable to import audio files." });
  }
};
