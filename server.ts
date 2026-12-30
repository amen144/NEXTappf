// ...existing code...
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import {
  GetMusicById,
  GetAllMusic,
  GetCoverById,
  RemoveMusicFromPlaylist,
} from "./controllers/play-msc";
import { importAudioFiles, scanAudioFiles } from "./controllers/music-import";
import {
  cancelChunkedAudioUploads,
  importChunkedAudioFiles,
  receiveAudioChunk,
  scanChunkedAudioFiles,
} from "./controllers/music-chunk-import";
import * as path from "path";
import {
  authMiddleware,
  searchUsers,
  sendFriendRequest,
  acceptFriendRequest,
  getFriends,
  removeFriend,
  shareNote,
} from "./controllers/share";

import {
  addNote as addnote,
  getNotes as getnote,
  deleteNote as deletenote,
  updateNote as updatenote,
  getNoteById,
  reorderNotes,
} from "./controllers/noteCtrl";
import { forgotPassword, resetPassword ,vrflogin,vrfsingnup } from "./controllers/authCtrl";

import { login, signup } from "./controllers/userCtrl";

dotenv.config();
const app = express();
const prisma = new PrismaClient();
const JWT_SECRET = process.env.JWT_SECRET;
const FRONTEND_URL = process.env.FRONTEND_URL;

const allowedOrigins = [
  ...(FRONTEND_URL ? [FRONTEND_URL] : []),
  "https://mynotesapp11.vercel.app" ,   
  "https://react-kappa-pink.vercel.app",
  "http://myapp11.ddns.net",
  "http://192.168.1.77",
  "https://myapp11notes.netlify.app",
  "http://localhost",
  "http://127.0.0.1",
];

app.use(
  cors({
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true
  })
);

app.use(express.json());


app.get("/", (req, res) => {
  res.send("✅ API is running successfully!");
});


// POST /signup
app.post("/signup",signup);
// POST /verify-signup
app.post("/verify-signup", vrfsingnup);

// POST /login -> generate login code and return tempToken when 2FA required
app.post("/login",login);
// POST /verify-login -> validate code + tempToken and return final auth token
app.post("/verify-login",vrflogin); 

// Notes and auth routes (controllers)
app.post("/auth/forgot-password", forgotPassword);
app.post("/auth/reset-password", resetPassword);
app.get("/search", authMiddleware, searchUsers);
app.post("/friends/request", authMiddleware, sendFriendRequest);
app.post("/friends/accept", authMiddleware, acceptFriendRequest);
app.get("/friends", authMiddleware, getFriends);
app.delete("/friends/:friendId", authMiddleware, removeFriend);
app.post("/share", authMiddleware, shareNote);

app.post("/notes", addnote);
app.post("/api/notes", addnote);
app.put("/notes/reorder", authMiddleware, reorderNotes);
app.get("/notes/:userID", getnote);
app.delete("/notes/:id", deletenote);
app.put("/notes/:id", updatenote);
app.get("/notes/note/:id", getNoteById);


app.get("/api/audio", authMiddleware, GetAllMusic);
app.post("/api/audio/import/scan", authMiddleware, scanAudioFiles);
app.post("/api/audio/import", authMiddleware, importAudioFiles);
app.post("/api/audio/import/chunk", authMiddleware, receiveAudioChunk);
app.post("/api/audio/import/scan-complete", authMiddleware, scanChunkedAudioFiles);
app.post("/api/audio/import/import-complete", authMiddleware, importChunkedAudioFiles);
app.post("/api/audio/import/cancel", authMiddleware, cancelChunkedAudioUploads);
app.delete("/api/audio/:id", authMiddleware, RemoveMusicFromPlaylist);
app.get("/api/audio/:id/cover",GetCoverById);
app.get("/api/audio/:id",GetMusicById);
app.get("/music-import", (_req, res) => {
  res.sendFile(path.resolve(process.cwd(), "public", "music-import.html"));
});
const PORT = Number(process.env.PORT || 5000);
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
