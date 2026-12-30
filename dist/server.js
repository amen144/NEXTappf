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
// ...existing code...
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const dotenv_1 = __importDefault(require("dotenv"));
const client_1 = require("@prisma/client");
const play_msc_1 = require("./controllers/play-msc");
const music_import_1 = require("./controllers/music-import");
const music_chunk_import_1 = require("./controllers/music-chunk-import");
const path = __importStar(require("path"));
const share_1 = require("./controllers/share");
const noteCtrl_1 = require("./controllers/noteCtrl");
const authCtrl_1 = require("./controllers/authCtrl");
const userCtrl_1 = require("./controllers/userCtrl");
dotenv_1.default.config();
const app = (0, express_1.default)();
const prisma = new client_1.PrismaClient();
const JWT_SECRET = process.env.JWT_SECRET;
const FRONTEND_URL = process.env.FRONTEND_URL;
const allowedOrigins = [
    ...(FRONTEND_URL ? [FRONTEND_URL] : []),
    "https://mynotesapp11.vercel.app",
    "https://react-kappa-pink.vercel.app",
    "http://myapp11.ddns.net",
    "http://192.168.1.77",
    "https://myapp11notes.netlify.app",
    "http://localhost",
    "http://127.0.0.1",
];
app.use((0, cors_1.default)({
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true
}));
app.use(express_1.default.json());
app.get("/", (req, res) => {
    res.send("✅ API is running successfully!");
});
// POST /signup
app.post("/signup", userCtrl_1.signup);
// POST /verify-signup
app.post("/verify-signup", authCtrl_1.vrfsingnup);
// POST /login -> generate login code and return tempToken when 2FA required
app.post("/login", userCtrl_1.login);
// POST /verify-login -> validate code + tempToken and return final auth token
app.post("/verify-login", authCtrl_1.vrflogin);
// Notes and auth routes (controllers)
app.post("/auth/forgot-password", authCtrl_1.forgotPassword);
app.post("/auth/reset-password", authCtrl_1.resetPassword);
app.get("/search", share_1.authMiddleware, share_1.searchUsers);
app.post("/friends/request", share_1.authMiddleware, share_1.sendFriendRequest);
app.post("/friends/accept", share_1.authMiddleware, share_1.acceptFriendRequest);
app.get("/friends", share_1.authMiddleware, share_1.getFriends);
app.delete("/friends/:friendId", share_1.authMiddleware, share_1.removeFriend);
app.post("/share", share_1.authMiddleware, share_1.shareNote);
app.post("/notes", noteCtrl_1.addNote);
app.post("/api/notes", noteCtrl_1.addNote);
app.put("/notes/reorder", share_1.authMiddleware, noteCtrl_1.reorderNotes);
app.get("/notes/:userID", noteCtrl_1.getNotes);
app.delete("/notes/:id", noteCtrl_1.deleteNote);
app.put("/notes/:id", noteCtrl_1.updateNote);
app.get("/notes/note/:id", noteCtrl_1.getNoteById);
app.get("/api/audio", share_1.authMiddleware, play_msc_1.GetAllMusic);
app.post("/api/audio/import/scan", share_1.authMiddleware, music_import_1.scanAudioFiles);
app.post("/api/audio/import", share_1.authMiddleware, music_import_1.importAudioFiles);
app.post("/api/audio/import/chunk", share_1.authMiddleware, music_chunk_import_1.receiveAudioChunk);
app.post("/api/audio/import/scan-complete", share_1.authMiddleware, music_chunk_import_1.scanChunkedAudioFiles);
app.post("/api/audio/import/import-complete", share_1.authMiddleware, music_chunk_import_1.importChunkedAudioFiles);
app.post("/api/audio/import/cancel", share_1.authMiddleware, music_chunk_import_1.cancelChunkedAudioUploads);
app.delete("/api/audio/:id", share_1.authMiddleware, play_msc_1.RemoveMusicFromPlaylist);
app.get("/api/audio/:id/cover", play_msc_1.GetCoverById);
app.get("/api/audio/:id", play_msc_1.GetMusicById);
app.get("/music-import", (_req, res) => {
    res.sendFile(path.resolve(process.cwd(), "public", "music-import.html"));
});
const PORT = Number(process.env.PORT || 5000);
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
