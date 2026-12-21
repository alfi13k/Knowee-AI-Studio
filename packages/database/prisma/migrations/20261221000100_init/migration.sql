-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Catalog" (
    "id" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Catalog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudioTopic" (
    "id" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "lastPath" TEXT NOT NULL,
    "tagIds" UUID[],
    "title" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "identity" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudioTopic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" UUID NOT NULL,
    "topicId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StudioTopic_identity_key" ON "StudioTopic"("identity");

-- CreateIndex
CREATE INDEX "StudioTopic_categoryId_archived_updatedAt_idx" ON "StudioTopic"("categoryId", "archived", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AuditEvent_topicId_revision_key" ON "AuditEvent"("topicId", "revision");

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "StudioTopic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

