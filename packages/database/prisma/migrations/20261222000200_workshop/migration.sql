-- AlterTable
ALTER TABLE "IdeaBatch" ADD COLUMN     "baseVersion" INTEGER,
ADD COLUMN     "input" JSONB,
ADD COLUMN     "result" JSONB,
ADD COLUMN     "topicId" UUID;

-- CreateTable
CREATE TABLE "ArticleVersion" (
    "topicId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "topicRevision" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "action" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "approved" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArticleVersion_pkey" PRIMARY KEY ("topicId","version")
);

-- CreateIndex
CREATE INDEX "IdeaBatch_topicId_createdAt_idx" ON "IdeaBatch"("topicId", "createdAt");

-- AddForeignKey
ALTER TABLE "IdeaBatch" ADD CONSTRAINT "IdeaBatch_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "StudioTopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArticleVersion" ADD CONSTRAINT "ArticleVersion_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "StudioTopic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
