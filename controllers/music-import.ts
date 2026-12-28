import { Request, Response, NextFunction, RequestHandler } from "express";
import { PrismaClient } from "@prisma/client";
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library";
import { parseBuffer } from "music-metadata";
import multer from "multer";
import * as crypto from "crypto";
import * as path from "path";

const prisma = new PrismaClient();
const MAX_FILES = 20;
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const genres = [
  "Pop",
  "Rock",
  "Hip-Hop / Rap",
  "R&B / Soul",
  "EDM","Techno",
  "Electronic",
  "Jazz",
  "Classical",
  "Country",
  "Reggae",
  "Latin",
  "Metal",
  "Folk",
  "Other",
] as const;
const languages = [
  "English",
  "Spanish",
  "French",
  "Arabic",
  "Portuguese",
  "Japanese",
  "Korean",
  "Russian",
  "German",
  "Italian",
  "Other",
  "Instrumental",
] as const;

const mimeTypes: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".wma": "audio/x-ms-wma",
  ".aiff": "audio/aiff",
  ".aif": "audio/aiff",
};

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (!mimeTypes[extension]) {
      callback(new Error(`Unsupported audio format: ${extension || "unknown"}`));
      return;
    }
    callback(null, true);
  },
});

type UploadedAudio = Express.Multer.File;

export interface AudioFileData {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export interface AudioImportTrack extends AudioFileData {
  genre: (typeof genres)[number];
  language: (typeof languages)[number];
}

export interface AudioImportResult {
  filename: string;
  status: "imported" | "linked" | "duplicate" | "failed";
  error?: string;
}

export interface AudioScanResult {
  filename: string;
  hash: string;
  exists: boolean;
  alreadyInPlaylist: boolean;
  title: string | null;
  artist: string | null;
}

export function isGenre(value: unknown): value is (typeof genres)[number] {
  return (
    typeof value === "string" &&
    genres.some((genre) => genre === value)
  );
}

function isGenreList(value: unknown): value is (typeof genres)[number][] {
  return Array.isArray(value) && value.every(isGenre);
}

export function isLanguage(value: unknown): value is (typeof languages)[number] {
  return (
    typeof value === "string" &&
    languages.some((language) => language === value)
  );
}

function isLanguageList(value: unknown): value is (typeof languages)[number][] {
  return Array.isArray(value) && value.every(isLanguage);
}

function getUploadedFiles(req: Request): UploadedAudio[] {
  return Array.isArray(req.files) ? (req.files as UploadedAudio[]) : [];
}

function getHash(file: AudioFileData): string {
  return crypto.createHash("sha256").update(file.buffer).digest("hex");
}

function getFilename(file: UploadedAudio): string {
  return path.basename(file.originalname);
}

export function getAudioMimeType(filename: string): string {
  return mimeTypes[path.extname(filename).toLowerCase()];
}

function toAudioFileData(file: UploadedAudio): AudioFileData {
  const filename = getFilename(file);
  return {
    filename,
    mimeType: getAudioMimeType(filename),
    buffer: file.buffer,
  };
}

export async function scanAudioFilesForUser(
  userId: number,
  files: AudioFileData[]
): Promise<AudioScanResult[]> {
  const hashes = files.map(getHash);
  const existing = await prisma.audio.findMany({
    where: { hash: { in: hashes } },
    select: {
      hash: true,
      playlistEntries: {
        where: { userId },
        select: { userId: true },
      },
    },
  });
  const existingByHash = new Map(existing.map((audio) => [audio.hash, audio]));
  const seenHashes = new Set<string>();

  return Promise.all(
    files.map(async (file, index) => {
      const hash = hashes[index];
      const matchingAudio = existingByHash.get(hash);
      const alreadyInPlaylist =
        Boolean(matchingAudio?.playlistEntries[0]) || seenHashes.has(hash);
      seenHashes.add(hash);

      let title: string | null = null;
      let artist: string | null = null;
      try {
        const metadata = await parseBuffer(file.buffer, file.mimeType);
        title = metadata.common.title ?? null;
        artist = metadata.common.artist ?? null;
      } catch {
        // Tags are optional; the filename remains available for identification.
      }

      return {
        filename: file.filename,
        hash,
        exists: Boolean(matchingAudio),
        alreadyInPlaylist,
        title,
        artist,
      };
    })
  );
}

export async function importAudioFilesForUser(
  userId: number,
  tracks: AudioImportTrack[]
): Promise<AudioImportResult[]> {
  const seenHashes = new Set<string>();
  const results: AudioImportResult[] = [];

  for (const track of tracks) {
    const { filename, mimeType, buffer, genre, language } = track;
    const hash = getHash(track);

    if (seenHashes.has(hash)) {
      results.push({ filename, status: "duplicate" });
      continue;
    }
    seenHashes.add(hash);

    try {
      const duplicate = await prisma.audio.findUnique({
        where: { hash },
        select: {
          id: true,
          playlistEntries: {
            where: { userId },
            select: { userId: true },
          },
        },
      });
      if (duplicate) {
        if (duplicate.playlistEntries.length) {
          results.push({ filename, status: "duplicate" });
          continue;
        }

        await prisma.audioUser.create({
          data: { userId, audioId: duplicate.id },
        });
        results.push({ filename, status: "linked" });
        continue;
      }

      let coverImage: Buffer | undefined;
      let coverMime: string | undefined;
      try {
        const metadata = await parseBuffer(buffer, mimeType, {
          skipCovers: false,
        });
        const picture = metadata.common.picture?.[0];
        if (picture) {
          coverImage = Buffer.from(picture.data);
          coverMime = picture.format;
        }
      } catch {
        // Audio can be imported even when its optional metadata is unreadable.
      }

      await prisma.audio.create({
        data: {
          filename,
          mimeType,
          data: buffer,
          hash,
          genre,
          language,
          coverImage,
          coverMime,
          playlistEntries: { create: { userId } },
        },
      });
      results.push({ filename, status: "imported" });
    } catch (error) {
      if (
        error instanceof PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const existingAudio = await prisma.audio.findUnique({
          where: { hash },
          select: {
            id: true,
            playlistEntries: {
              where: { userId },
              select: { userId: true },
            },
          },
        });
        if (!existingAudio) {
          throw error;
        }

        const link = await prisma.audioUser.createMany({
          data: { userId, audioId: existingAudio.id },
          skipDuplicates: true,
        });
        results.push({
          filename,
          status: link.count > 0 ? "linked" : "duplicate",
        });
        continue;
      }

      const message = error instanceof Error ? error.message : String(error);
      console.error(`Failed to import ${filename}:`, error);
      results.push({ filename, status: "failed", error: message });
    }
  }

  return results;
}

export function summarizeAudioImport(results: AudioImportResult[]) {
  return {
    imported: results.filter((result) => result.status === "imported").length,
    linked: results.filter((result) => result.status === "linked").length,
    duplicates: results.filter((result) => result.status === "duplicate").length,
    failed: results.filter((result) => result.status === "failed").length,
    results,
  };
}

function runWithAudioUploads(
  handler: (req: Request, res: Response) => Promise<void>
): RequestHandler {
  return (req, res, next: NextFunction) => {
    audioUpload.array("files", MAX_FILES)(req, res, (error?: unknown) => {
      if (error) {
        const message = error instanceof Error ? error.message : "Upload failed";
        res.status(400).json({ error: message });
        return;
      }

      handler(req, res).catch(next);
    });
  };
}

export const scanAudioFiles = runWithAudioUploads(async (req, res) => {
  if (!req.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const files = getUploadedFiles(req);
  if (files.length === 0) {
    res.status(400).json({ error: "Select at least one audio file to scan." });
    return;
  }

  const results = await scanAudioFilesForUser(
    req.userId,
    files.map(toAudioFileData)
  );
  res.json({ files: results });
});

export const importAudioFiles = runWithAudioUploads(async (req, res) => {
  if (!req.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const files = getUploadedFiles(req);
  if (files.length === 0) {
    res.status(400).json({ error: "Select at least one audio file to import." });
    return;
  }

  let selectedGenres: unknown;
  let selectedLanguages: unknown;
  try {
    selectedGenres = JSON.parse(req.body.genres);
    selectedLanguages = JSON.parse(req.body.languages);
  } catch {
    res.status(400).json({ error: "The genre or language selections are invalid." });
    return;
  }

  if (
    !isGenreList(selectedGenres) ||
    selectedGenres.length !== files.length ||
    !isLanguageList(selectedLanguages) ||
    selectedLanguages.length !== files.length
  ) {
    res.status(400).json({
      error: "Choose a valid genre and language for every listed track.",
    });
    return;
  }

  const tracks: AudioImportTrack[] = files.map((file, index) => ({
    ...toAudioFileData(file),
    genre: selectedGenres[index],
    language: selectedLanguages[index],
  }));
  const results = await importAudioFilesForUser(req.userId, tracks);
  res.json(summarizeAudioImport(results));
});
