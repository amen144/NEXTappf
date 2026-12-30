CREATE TABLE "public"."NoteOrder" (
    "userId" INTEGER NOT NULL,
    "noteId" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "NoteOrder_pkey" PRIMARY KEY ("userId", "noteId")
);

CREATE INDEX "NoteOrder_userId_position_idx" ON "public"."NoteOrder"("userId", "position");

ALTER TABLE "public"."NoteOrder"
ADD CONSTRAINT "NoteOrder_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."NoteOrder"
ADD CONSTRAINT "NoteOrder_noteId_fkey"
FOREIGN KEY ("noteId") REFERENCES "public"."post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
