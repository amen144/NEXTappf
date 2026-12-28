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
exports.shareNote = exports.removeFriend = exports.getFriends = exports.acceptFriendRequest = exports.sendFriendRequest = exports.searchUsers = exports.authMiddleware = void 0;
const client_1 = require("@prisma/client");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const dotenv = __importStar(require("dotenv"));
dotenv.config();
const prisma = new client_1.PrismaClient();
const JWT_SECRET = process.env.JWT_SECRET || "change_this_secret";
// Export middleware
const authMiddleware = (req, res, next) => {
    const token = req.headers.authorization?.replace("Bearer ", "");
    if (!token)
        return res.status(401).json({ error: "Unauthorized" });
    try {
        const payload = jsonwebtoken_1.default.verify(token, JWT_SECRET);
        req.userId = Number(payload.userId);
        next();
    }
    catch {
        return res.status(401).json({ error: "Invalid token" });
    }
};
exports.authMiddleware = authMiddleware;
// Export handler functions (no app.get/post/delete)
const searchUsers = async (req, res) => {
    const { q } = req.query;
    const currentUserId = req.userId;
    if (!q || typeof q !== "string") {
        return res.status(400).json({ error: "Search query required" });
    }
    try {
        const users = await prisma.users.findMany({
            where: {
                AND: [
                    { id: { not: currentUserId } },
                    {
                        OR: [
                            { name: { contains: q, mode: "insensitive" } },
                            { email: { contains: q, mode: "insensitive" } },
                        ],
                    },
                ],
            },
            select: { id: true, name: true, email: true },
            take: 10,
        });
        res.json(users);
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Search failed" });
    }
};
exports.searchUsers = searchUsers;
const sendFriendRequest = async (req, res) => {
    const { recipientId } = req.body;
    const currentUserId = req.userId;
    if (!recipientId)
        return res.status(400).json({ error: "Missing recipientId" });
    if (currentUserId === recipientId)
        return res.status(400).json({ error: "Cannot add yourself" });
    try {
        const recipient = await prisma.users.findUnique({ where: { id: recipientId } });
        if (!recipient)
            return res.status(404).json({ error: "User not found" });
        const currentUser = await prisma.users.findUnique({ where: { id: currentUserId } });
        const friendIds = currentUser?.friendIds || [];
        if (friendIds.includes(recipientId)) {
            return res.status(400).json({ error: "Already friends" });
        }
        await prisma.users.update({
            where: { id: currentUserId },
            data: { friendIds: { push: recipientId } },
        });
        await prisma.users.update({
            where: { id: recipientId },
            data: { friendIds: { push: currentUserId } },
        });
        res.json({ message: "Friend request accepted" });
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to send request" });
    }
};
exports.sendFriendRequest = sendFriendRequest;
const acceptFriendRequest = async (req, res) => {
    const { friendId } = req.body;
    const currentUserId = req.userId;
    if (!friendId)
        return res.status(400).json({ error: "Missing friendId" });
    try {
        const currentUser = await prisma.users.findUnique({ where: { id: currentUserId } });
        const friendIds = currentUser?.friendIds || [];
        if (!friendIds.includes(friendId)) {
            await prisma.users.update({
                where: { id: currentUserId },
                data: { friendIds: { push: friendId } },
            });
            await prisma.users.update({
                where: { id: friendId },
                data: { friendIds: { push: currentUserId } },
            });
        }
        res.json({ message: "Friend added" });
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to accept request" });
    }
};
exports.acceptFriendRequest = acceptFriendRequest;
const getFriends = async (req, res) => {
    const currentUserId = req.userId;
    try {
        const user = await prisma.users.findUnique({
            where: { id: currentUserId },
            select: { friendIds: true },
        });
        const friends = await prisma.users.findMany({
            where: { id: { in: user?.friendIds || [] } },
            select: { id: true, name: true, email: true },
        });
        res.json(friends);
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to fetch friends" });
    }
};
exports.getFriends = getFriends;
const removeFriend = async (req, res) => {
    const friendId = Number(req.params.friendId);
    const currentUserId = req.userId;
    try {
        const current = await prisma.users.findUnique({ where: { id: currentUserId } });
        const friend = await prisma.users.findUnique({ where: { id: friendId } });
        if (!friend)
            return res.status(404).json({ error: "Friend not found" });
        const currentFriendIds = current?.friendIds || [];
        const friendFriendIds = friend?.friendIds || [];
        await prisma.users.update({
            where: { id: currentUserId },
            data: { friendIds: currentFriendIds.filter((id) => id !== friendId) },
        });
        await prisma.users.update({
            where: { id: friendId },
            data: { friendIds: friendFriendIds.filter((id) => id !== currentUserId) },
        });
        res.json({ message: "Friend removed" });
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to remove friend" });
    }
};
exports.removeFriend = removeFriend;
const shareNote = async (req, res) => {
    const { noteId, userId } = req.body;
    if (!noteId || !userId)
        return res.status(400).json({ error: "Missing noteId or userId" });
    try {
        res.json({ message: "Note shared successfully" });
        await prisma.post.update({
            where: { id: noteId },
            data: {
                sharedWith: { push: userId },
            },
        });
    }
    catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to share note" });
    }
};
exports.shareNote = shareNote;
