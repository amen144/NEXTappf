"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.importAudioFiles = exports.scanAudioFiles = void 0;
exports.isGenre = isGenre;
exports.isLanguage = isLanguage;
exports.getAudioMimeType = getAudioMimeType;
exports.scanAudioFilesForUser = scanAudioFilesForUser;
exports.importAudioFilesForUser = importAudioFilesForUser;
exports.summarizeAudioImport = summarizeAudioImport;
const client_1 = require("@prisma/client");
const library_1 = require("@prisma/client/runtime/library");
const music_metadata_1 = require("music-metadata");
const multer_1 = __importDefault(require("multer"));
const crypto = __importStar(require("crypto"));
const path = __importStar(require("path"));
const prisma = new client_1.PrismaClient();
const MAX_FILES = 20;
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const genres = [
    "Pop",
    "Rock",
    "Hip-Hop / Rap",
    "R&B / Soul",
    "EDM", "Techno",
    "Electronic",
    "Jazz",
    "Classical",
    "Country",
    "Reggae",
    "Latin",
    "Metal",
    "Folk",
    "Other",
];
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
];
const mimeTypes = {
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
const audioUpload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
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
function isGenre(value) {
    return (typeof value === "string" &&
        genres.some((genre) => genre === value));
}
function isGenreList(value) {
    return Array.isArray(value) && value.every(isGenre);
}
function isLanguage(value) {
    return (typeof value === "string" &&
        languages.some((language) => language === value));
}
function isLanguageList(value) {
    return Array.isArray(value) && value.every(isLanguage);
}
function getUploadedFiles(req) {
    return Array.isArray(req.files) ? req.files : [];
}
function getHash(file) {
    return crypto.createHash("sha256").update(file.buffer).digest("hex");
}
function getFilename(file) {
    return path.basename(file.originalname);
}
function getAudioMimeType(filename) {
    return mimeTypes[path.extname(filename).toLowerCase()];
}
function toAudioFileData(file) {
    const filename = getFilename(file);
    return {
        filename,
        mimeType: getAudioMimeType(filename),
        buffer: file.buffer,
    };
}
async function scanAudioFilesForUser(userId, files) {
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
    const seenHashes = new Set();
    return Promise.all(files.map(async (file, index) => {
        const hash = hashes[index];
        const matchingAudio = existingByHash.get(hash);
        const alreadyInPlaylist = Boolean(matchingAudio?.playlistEntries[0]) || seenHashes.has(hash);
        seenHashes.add(hash);
        let title = null;
        let artist = null;
        try {
            const metadata = await (0, music_metadata_1.parseBuffer)(file.buffer, file.mimeType);
            title = metadata.common.title ?? null;
            artist = metadata.common.artist ?? null;
        }
        catch {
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
    }));
}
async function importAudioFilesForUser(userId, tracks) {
    const seenHashes = new Set();
    const results = [];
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
            let coverImage;
            let coverMime;
            try {
                const metadata = await (0, music_metadata_1.parseBuffer)(buffer, mimeType, {
                    skipCovers: false,
                });
                const picture = metadata.common.picture?.[0];
                if (picture) {
                    coverImage = Buffer.from(picture.data);
                    coverMime = picture.format;
                }
            }
            catch {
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
        }
        catch (error) {
            if (error instanceof library_1.PrismaClientKnownRequestError &&
                error.code === "P2002") {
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
function summarizeAudioImport(results) {
    return {
        imported: results.filter((result) => result.status === "imported").length,
        linked: results.filter((result) => result.status === "linked").length,
        duplicates: results.filter((result) => result.status === "duplicate").length,
        failed: results.filter((result) => result.status === "failed").length,
        results,
    };
}
function runWithAudioUploads(handler) {
    return (req, res, next) => {
        audioUpload.array("files", MAX_FILES)(req, res, (error) => {
            if (error) {
                const message = error instanceof Error ? error.message : "Upload failed";
                res.status(400).json({ error: message });
                return;
            }
            handler(req, res).catch(next);
        });
    };
}
exports.scanAudioFiles = runWithAudioUploads(async (req, res) => {
    if (!req.userId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
    }
    const files = getUploadedFiles(req);
    if (files.length === 0) {
        res.status(400).json({ error: "Select at least one audio file to scan." });
        return;
    }
    const results = await scanAudioFilesForUser(req.userId, files.map(toAudioFileData));
    res.json({ files: results });
});
exports.importAudioFiles = runWithAudioUploads(async (req, res) => {
    if (!req.userId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
    }
    const files = getUploadedFiles(req);
    if (files.length === 0) {
        res.status(400).json({ error: "Select at least one audio file to import." });
        return;
    }
    let selectedGenres;
    let selectedLanguages;
    try {
        selectedGenres = JSON.parse(req.body.genres);
        selectedLanguages = JSON.parse(req.body.languages);
    }
    catch {
        res.status(400).json({ error: "The genre or language selections are invalid." });
        return;
    }
    if (!isGenreList(selectedGenres) ||
        selectedGenres.length !== files.length ||
        !isLanguageList(selectedLanguages) ||
        selectedLanguages.length !== files.length) {
        res.status(400).json({
            error: "Choose a valid genre and language for every listed track.",
        });
        return;
    }
    const tracks = files.map((file, index) => ({
        ...toAudioFileData(file),
        genre: selectedGenres[index],
        language: selectedLanguages[index],
    }));
    const results = await importAudioFilesForUser(req.userId, tracks);
    res.json(summarizeAudioImport(results));
});
