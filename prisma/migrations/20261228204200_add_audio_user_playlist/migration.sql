CREATE TABLE "public"."AudioUser" (
    "userId" INTEGER NOT NULL,
    "audioId" INTEGER NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AudioUser_pkey" PRIMARY KEY ("userId", "audioId")
);

CREATE INDEX "AudioUser_audioId_idx" ON "public"."AudioUser"("audioId");

ALTER TABLE "public"."AudioUser"
ADD CONSTRAINT "AudioUser_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "public"."users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."AudioUser"
ADD CONSTRAINT "AudioUser_audioId_fkey"
FOREIGN KEY ("audioId") REFERENCES "public"."Audio"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
