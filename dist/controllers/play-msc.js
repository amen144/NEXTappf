"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetCoverById = exports.RemoveMusicFromPlaylist = exports.GetAllMusic = exports.GetMusicById = void 0;
const client_1 = require("@prisma/client");
const prisma = new client_1.PrismaClient();
const FRONTEND_URL = process.env.FRONTEND_URL || "http:/myapp11.ddns.net";
const GetMusicById = async (req, res) => {
    const audioId = parseInt(req.params.id, 10);
    if (isNaN(audioId)) {
        res.status(400).json({ error: "Invalid id" });
        return;
    }
    try {
        const song = await prisma.audio.findUnique({ where: { id: audioId } });
        if (!song) {
            res.status(404).json({ error: "Not found" });
            return;
        }
        const fileBuffer = Buffer.from(song.data);
        const fileSize = fileBuffer.length;
        const range = req.headers.range;
        if (range) {
            const match = range.match(/bytes=(\d+)-(\d*)/);
            const start = match ? parseInt(match[1], 10) : 0;
            const end = match && match[2] ? parseInt(match[2], 10) : fileSize - 1;
            const chunkSize = end - start + 1;
            res.writeHead(206, {
                "Content-Range": `bytes ${start}-${end}/${fileSize}`,
                "Accept-Ranges": "bytes",
                "Content-Length": chunkSize,
                "Content-Type": song.mimeType,
                "Content-Disposition": `inline; filename="${encodeURIComponent(song.filename)}"`,
                "Cache-Control": "public, max-age=31536000, immutable",
            });
            res.end(fileBuffer.subarray(start, end + 1));
            return;
        }
        res.writeHead(200, {
            "Content-Length": fileSize,
            "Content-Type": song.mimeType,
            "Accept-Ranges": "bytes",
            "Content-Disposition": `inline; filename="${encodeURIComponent(song.filename)}"`,
            "Cache-Control": "public, max-age=31536000, immutable",
        });
        res.end(fileBuffer);
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to stream song" });
    }
};
exports.GetMusicById = GetMusicById;
const GetAllMusic = async (req, res) => {
    if (!req.userId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
    }
    try {
        const playlistEntries = await prisma.audioUser.findMany({
            where: { userId: req.userId },
            orderBy: [{ addedAt: "asc" }, { audioId: "asc" }],
            select: {
                addedAt: true,
                audio: {
                    select: {
                        id: true,
                        filename: true,
                        mimeType: true,
                        genre: true,
                        language: true,
                        createdAt: true,
                        coverMime: true,
                    },
                },
            },
        });
        res.json(playlistEntries.map(({ audio, addedAt }) => ({
            ...audio,
            addedAt,
        })));
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to fetch songs" });
    }
};
exports.GetAllMusic = GetAllMusic;
const RemoveMusicFromPlaylist = async (req, res) => {
    if (!req.userId) {
        res.status(401).json({ error: "Unauthorized" });
        return;
    }
    const audioId = Number(req.params.id);
    if (!Number.isSafeInteger(audioId) || audioId <= 0) {
        res.status(400).json({ error: "Invalid id" });
        return;
    }
    try {
        const result = await prisma.audioUser.deleteMany({
            where: { userId: req.userId, audioId },
        });
        if (result.count === 0) {
            res.status(404).json({ error: "Song not found in your playlist" });
            return;
        }
        res.json({ removed: true });
    }
    catch (error) {
        console.error("Failed to remove song from playlist:", error);
        res.status(500).json({ error: "Failed to remove song from playlist" });
    }
};
exports.RemoveMusicFromPlaylist = RemoveMusicFromPlaylist;
const GetCoverById = async (req, res) => {
    const audioId = parseInt(req.params.id, 10);
    if (isNaN(audioId)) {
        res.status(400).json({ error: "Invalid id" });
        return;
    }
    try {
        const song = await prisma.audio.findUnique({
            where: { id: audioId },
            select: { coverImage: true, coverMime: true },
        });
        if (!song || !song.coverImage) {
            res.status(404).json({ error: "No cover image" });
            return;
        }
        res.writeHead(200, {
            "Content-Type": song.coverMime ?? "image/jpeg",
            "Content-Length": song.coverImage.length,
            "Cache-Control": "public, max-age=31536000, immutable",
        });
        res.end(Buffer.from(song.coverImage));
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to fetch cover" });
    }
};
exports.GetCoverById = GetCoverById;
