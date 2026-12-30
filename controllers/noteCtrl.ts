import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient

import  { Request, Response } from "express";
import * as dotenv from "dotenv";

dotenv.config();

// Get all notes (optionally filtered by userID)
export const getNotes = async (req: Request, res: Response):Promise<any>=> {

  try {
    const { userID } = req.params;

    if (!userID) {
      return res.status(400).json({ message: "Missing userID in request params" });
    }

    const notes = await prisma.post.findMany({
      where: {
        OR: [
          { userID: Number(userID) },                // User's own notes
          { sharedWith: { has: Number(userID) } },  // Notes shared with the user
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
    notes.sort(
      (left, right) =>
        (positions.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
          (positions.get(right.id) ?? Number.MAX_SAFE_INTEGER) ||
        left.id - right.id
    );

    return res.status(200).json(notes);

  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const reorderNotes = async (req: Request, res: Response) => {
  const userId = req.userId;
  const noteIds = req.body?.noteIds;

  if (
    !Number.isSafeInteger(userId) ||
    !userId ||
    !Array.isArray(noteIds) ||
    noteIds.some(
      (noteId: unknown) => !Number.isSafeInteger(noteId) || Number(noteId) <= 0
    ) ||
    new Set(noteIds).size !== noteIds.length
  ) {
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

    if (
      noteIds.length !== accessibleIds.size ||
      noteIds.some((noteId: number) => !accessibleIds.has(noteId))
    ) {
      return res.status(400).json({ error: "Note order must include all your notes" });
    }

    await prisma.$transaction(
      noteIds.map((noteId: number, position: number) =>
        prisma.noteOrder.upsert({
          where: { userId_noteId: { userId, noteId } },
          update: { position },
          create: { userId, noteId, position },
        })
      )
    );

    return res.status(200).json({ message: "Note order saved" });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Failed to save note order" });
  }
};

// Add a new note for a specific user
export const addNote = async (req: Request, res: Response) => {

  const { title, content ,userID} = req.body;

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
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// Update a note
export const updateNote = async (req: Request, res: Response) => {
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
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// Delete a note
export const deleteNote = async (req: Request, res: Response) => {
  const id = Number(req.params.id);

  try {
    await prisma.post.delete({ where: { id } });
    return res.status(200).json({ message: "Note deleted successfully" });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Internal server error" });
  }
};
export const getNoteById = async (req:Request, res:Response) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ message: "Missing id" });
  try {
    const note = await prisma.post.findUnique({ where: { id: Number(id) } });
    if (!note) return res.status(404).json({ message: "Note not found" });
    return res.json(note);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
}