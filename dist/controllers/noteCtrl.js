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
Object.defineProperty(exports, "__esModule", { value: true });
exports.getNoteById = exports.deleteNote = exports.updateNote = exports.addNote = exports.reorderNotes = exports.getNotes = void 0;
const client_1 = require("@prisma/client");
const prisma = new client_1.PrismaClient;
const dotenv = __importStar(require("dotenv"));
dotenv.config();
// Get all notes (optionally filtered by userID)
const getNotes = async (req, res) => {
    try {
        const { userID } = req.params;
        if (!userID) {
            return res.status(400).json({ message: "Missing userID in request params" });
        }
        const notes = await prisma.post.findMany({
            where: {
                OR: [
                    { userID: Number(userID) }, // User's own notes
                    { sharedWith: { has: Number(userID) } }, // Notes shared with the user
                ],
            },
            include: { users: true },
            orderBy: { id: "asc" },
        });
        const noteOrders = await prisma.noteOrder.findMany({
            where: { userId: Number(userID) },
            select: { noteId: true, position: true },
        });
        const positions = new Map(noteOrders.map(({ noteId, position }) => [noteId, position]));
        notes.sort((left, right) => (positions.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
            (positions.get(right.id) ?? Number.MAX_SAFE_INTEGER) ||
            left.id - right.id);
        return res.status(200).json(notes);
    }
    catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Internal server error" });
    }
};
exports.getNotes = getNotes;
const reorderNotes = async (req, res) => {
    const userId = req.userId;
    const noteIds = req.body?.noteIds;
    if (!Number.isSafeInteger(userId) ||
        !userId ||
        !Array.isArray(noteIds) ||
        noteIds.some((noteId) => !Number.isSafeInteger(noteId) || Number(noteId) <= 0) ||
        new Set(noteIds).size !== noteIds.length) {
        return res.status(400).json({ error: "Invalid note order" });
    }
    try {
        const accessibleNotes = await prisma.post.findMany({
            where: {
                OR: [
                    { userID: userId },
                    { sharedWith: { has: userId } },
                ],
            },
            select: { id: true },
        });
        const accessibleIds = new Set(accessibleNotes.map(({ id }) => id));
        if (noteIds.length !== accessibleIds.size ||
            noteIds.some((noteId) => !accessibleIds.has(noteId))) {
            return res.status(400).json({ error: "Note order must include all your notes" });
        }
        await prisma.$transaction(noteIds.map((noteId, position) => prisma.noteOrder.upsert({
            where: { userId_noteId: { userId, noteId } },
            update: { position },
            create: { userId, noteId, position },
        })));
        return res.status(200).json({ message: "Note order saved" });
    }
    catch (error) {
        console.error(error);
        return res.status(500).json({ error: "Failed to save note order" });
    }
};
exports.reorderNotes = reorderNotes;
// Add a new note for a specific user
const addNote = async (req, res) => {
    const { title, content, userID } = req.body;
    if (!title || !content || !userID) {
        return res.status(400).json({ message: "Missing required fields" });
    }
    try {
        const note = await prisma.post.create({
            data: {
                title,
                content,
                users: { connect: { id: Number(userID) } }, // Connect to existing user
            },
            include: { users: true },
        });
        return res.status(201).json(note);
    }
    catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Internal server error" });
    }
};
exports.addNote = addNote;
// Update a note
const updateNote = async (req, res) => {
    const id = Number(req.params.id);
    const { title, content } = req.body;
    if (!title || !content) {
        return res.status(400).json({ message: "Missing required fields" });
    }
    try {
        const note = await prisma.post.update({
            where: { id },
            data: { title, content },
            include: { users: true },
        });
        return res.status(200).json(note);
    }
    catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Internal server error" });
    }
};
exports.updateNote = updateNote;
// Delete a note
const deleteNote = async (req, res) => {
    const id = Number(req.params.id);
    try {
        await prisma.post.delete({ where: { id } });
        return res.status(200).json({ message: "Note deleted successfully" });
    }
    catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Internal server error" });
    }
};
exports.deleteNote = deleteNote;
const getNoteById = async (req, res) => {
    const { id } = req.params;
    if (!id)
        return res.status(400).json({ message: "Missing id" });
    try {
        const note = await prisma.post.findUnique({ where: { id: Number(id) } });
        if (!note)
            return res.status(404).json({ message: "Note not found" });
        return res.json(note);
    }
    catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Server error" });
    }
};
exports.getNoteById = getNoteById;
