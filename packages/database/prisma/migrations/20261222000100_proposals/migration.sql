-- CreateTable
CREATE TABLE "IdeaBatch" (
    "id" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "brief" TEXT NOT NULL,
    "requested" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reservedMicros" INTEGER NOT NULL,
    "usedMicros" INTEGER,
    "usage" JSONB,

    CONSTRAINT "IdeaBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Proposal" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "semantic" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "topicId" UUID,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Proposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DuplicateDecision" (
    "id" UUID NOT NULL,
    "proposalId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "compared" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DuplicateDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IdeaBatch_state_createdAt_idx" ON "IdeaBatch"("state", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Proposal_topicId_key" ON "Proposal"("topicId");

-- CreateIndex
CREATE INDEX "Proposal_batchId_idx" ON "Proposal"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "DuplicateDecision_proposalId_revision_key" ON "DuplicateDecision"("proposalId", "revision");

-- AddForeignKey
ALTER TABLE "Proposal" ADD CONSTRAINT "Proposal_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "IdeaBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuplicateDecision" ADD CONSTRAINT "DuplicateDecision_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "Proposal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
