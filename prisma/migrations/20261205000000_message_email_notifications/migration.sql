-- Email notifications for chat messages that reach none of the recipient's
-- devices.

-- Opt-out switch in Settings › Account. On by default.
ALTER TABLE "User" ADD COLUMN "messageEmails" BOOLEAN NOT NULL DEFAULT true;

-- Set once an email covering the message has gone out.
ALTER TABLE "Message" ADD COLUMN "notifiedAt" TIMESTAMP(3);

-- The sweep looks for unread, un-emailed messages in a createdAt window.
CREATE INDEX "Message_readAt_notifiedAt_createdAt_idx" ON "Message"("readAt", "notifiedAt", "createdAt");
