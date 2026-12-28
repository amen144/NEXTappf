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
exports.importChunkedAudioFiles = exports.scanChunkedAudioFiles = exports.cancelChunkedAudioUploads = exports.receiveAudioChunk = void 0;
const multer_1 = __importDefault(require("multer"));
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const music_import_1 = require("./music-import");
const CHUNK_SIZE = 2 * 1024 * 1024;
const MAX_CHUNK_SIZE = 4 * 1024 * 1024;
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const MAX_FILES = 20;
const MAX_CHUNKS = Math.ceil(MAX_FILE_SIZE / CHUNK_SIZE);
const UPLOAD_TTL_MS = 30 * 60 * 1000;
const UPLOAD_DIRECTORY = path.join(os.tmpdir(), "theend-audio-import");
const uploadIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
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
const stagedUploads = new Map();
const chunkUpload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: { fileSize: MAX_CHUNK_SIZE, files: 1, fields: 4, fieldSize: 512 },
});
function uploadKey(userId, uploadId) {
    return `${userId}:${uploadId}`;
}
function removeStagedUpload(upload) {
    const key = uploadKey(upload.userId, upload.uploadId);
    if (stagedUploads.get(key) !== upload)
        return;
    stagedUploads.delete(key);
    if (upload.expiry)
        clearTimeout(upload.expiry);
    void fs.promises.unlink(upload.filePath).catch((error) => {
        if (error instanceof Error &&
            "code" in error &&
            error.code === "ENOENT") {
            return;
        }
        console.error("Failed to remove staged audio upload:", error);
    });
}
function refreshExpiry(upload) {
    if (upload.expiry)
        clearTimeout(upload.expiry);
    upload.expiry = setTimeout(() => removeStagedUpload(upload), UPLOAD_TTL_MS);
    upload.expiry.unref();
}
function runWithChunkUpload(handler) {
    return (req, res, next) => {
        chunkUpload.single("chunk")(req, res, (error) => {
            if (error) {
                const message = error instanceof Error ? error.message : "Upload failed";
                res.status(400).json({ error: message });
                return;
            }
            handler(req, res).catch(next);
        });
    };
}
function getUserId(req, res) {
    if (!req.userId) {
        res.status(401).json({ error: "Unauthorized" });
        return null;
    }
    return req.userId;
}
exports.receiveAudioChunk = runWithChunkUpload(async (req, res) => {
    const userId = getUserId(req, res);
    if (!userId)
        return;
    const file = req.file;
    const { uploadId, filename, index: indexValue, totalChunks: totalValue } = req.body;
    const index = Number(indexValue);
    const totalChunks = Number(totalValue);
    if (!file ||
        !uploadIdPattern.test(uploadId ?? "") ||
        typeof filename !== "string" ||
        !filename ||
        !Number.isSafeInteger(index) ||
        !Number.isSafeInteger(totalChunks) ||
        totalChunks < 1 ||
        totalChunks > MAX_CHUNKS ||
        index < 0 ||
        index >= totalChunks) {
        res.status(400).json({ error: "Invalid audio upload chunk." });
        return;
    }
    const safeFilename = path.basename(filename);
    if (!audioExtensions.has(path.extname(safeFilename).toLowerCase())) {
        res.status(400).json({ error: "Unsupported audio format." });
        return;
    }
    if (file.buffer.length === 0 ||
        file.buffer.length > CHUNK_SIZE ||
        (index < totalChunks - 1 && file.buffer.length !== CHUNK_SIZE)) {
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
        }
        catch (error) {
            console.error("Failed to store audio upload chunk:", error);
            res.status(500).json({ error: "Unable to store audio upload chunk." });
            return;
        }
        upload = {
            userId,
            uploadId,
            filename: safeFilename,
            mimeType: (0, music_import_1.getAudioMimeType)(safeFilename),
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
    if (upload.filename !== safeFilename ||
        upload.totalChunks !== totalChunks) {
        res.status(409).json({ error: "Audio upload details changed between chunks." });
        return;
    }
    if (index < upload.nextChunk) {
        if (upload.chunkHashes[index] === chunkHash) {
            refreshExpiry(upload);
            res.json({ received: index, duplicate: true });
        }
        else {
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
    }
    catch (error) {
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
function parseUploadIds(value) {
    if (!Array.isArray(value) ||
        value.length === 0 ||
        value.length > MAX_FILES ||
        !value.every((id) => typeof id === "string" && uploadIdPattern.test(id)) ||
        new Set(value).size !== value.length) {
        return null;
    }
    return value;
}
const cancelChunkedAudioUploads = (req, res) => {
    const userId = getUserId(req, res);
    if (!userId)
        return;
    const body = req.body;
    const uploadIds = typeof body === "object" && body !== null && "uploadIds" in body
        ? parseUploadIds(body.uploadIds)
        : null;
    if (!uploadIds) {
        res.status(400).json({ error: "Choose valid audio uploads to cancel." });
        return;
    }
    const uploads = uploadIds
        .map((uploadId) => stagedUploads.get(uploadKey(userId, uploadId)))
        .filter((upload) => upload !== undefined);
    uploads.forEach(removeStagedUpload);
    res.json({ cancelled: uploads.length });
};
exports.cancelChunkedAudioUploads = cancelChunkedAudioUploads;
function getReadyUploads(userId, uploadIds) {
    const uploads = uploadIds.map((uploadId) => stagedUploads.get(uploadKey(userId, uploadId)));
    const readyUploads = uploads.filter((upload) => upload !== undefined &&
        upload.nextChunk === upload.totalChunks &&
        upload.bytesReceived > 0);
    return readyUploads.length === uploads.length ? readyUploads : null;
}
async function readAudioFiles(uploads) {
    return Promise.all(uploads.map(async (upload) => ({
        filename: upload.filename,
        mimeType: upload.mimeType,
        buffer: await fs.promises.readFile(upload.filePath),
    })));
}
const scanChunkedAudioFiles = async (req, res) => {
    const userId = getUserId(req, res);
    if (!userId)
        return;
    const body = req.body;
    const uploadIds = typeof body === "object" && body !== null && "uploadIds" in body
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
        const results = await (0, music_import_1.scanAudioFilesForUser)(userId, files);
        uploads.forEach(refreshExpiry);
        res.json({
            files: results.map((result, index) => ({
                ...result,
                uploadId: uploadIds[index],
            })),
        });
    }
    catch (error) {
        console.error("Failed to scan chunked audio upload:", error);
        res.status(500).json({ error: "Unable to scan audio files." });
    }
};
exports.scanChunkedAudioFiles = scanChunkedAudioFiles;
function parseImportTracks(value) {
    if (!Array.isArray(value) || value.length === 0 || value.length > MAX_FILES) {
        return null;
    }
    const tracks = [];
    for (const item of value) {
        if (typeof item !== "object" ||
            item === null ||
            !("uploadId" in item) ||
            typeof item.uploadId !== "string" ||
            !uploadIdPattern.test(item.uploadId) ||
            !("genre" in item) ||
            !(0, music_import_1.isGenre)(item.genre) ||
            !("language" in item) ||
            !(0, music_import_1.isLanguage)(item.language)) {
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
const importChunkedAudioFiles = async (req, res) => {
    const userId = getUserId(req, res);
    if (!userId)
        return;
    const body = req.body;
    const tracks = typeof body === "object" && body !== null && "tracks" in body
        ? parseImportTracks(body.tracks)
        : null;
    if (!tracks) {
        res.status(400).json({ error: "Choose a valid genre and language for every track." });
        return;
    }
    const uploads = getReadyUploads(userId, tracks.map((track) => track.uploadId));
    if (!uploads) {
        res.status(400).json({ error: "An audio upload is incomplete or expired." });
        return;
    }
    try {
        const files = await readAudioFiles(uploads);
        const importTracks = files.map((file, index) => ({
            ...file,
            genre: tracks[index].genre,
            language: tracks[index].language,
        }));
        const results = await (0, music_import_1.importAudioFilesForUser)(userId, importTracks);
        results.forEach((result, index) => {
            if (result.status === "failed")
                refreshExpiry(uploads[index]);
            else
                removeStagedUpload(uploads[index]);
        });
        res.json((0, music_import_1.summarizeAudioImport)(results));
    }
    catch (error) {
        console.error("Failed to import chunked audio files:", error);
        res.status(500).json({ error: "Unable to import audio files." });
    }
};
exports.importChunkedAudioFiles = importChunkedAudioFiles;
