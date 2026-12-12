-- Kontext Rebuild — core data model (Phase 1)
-- Adds source traceability + embeddings to Decision/Failure, a causal link
-- (Failure.triggeredByDecisionId), and three new tables: KnowledgeEdge
-- (persisted, embedding-derived graph edges), RawEvent (auto-ingestion inbox),
-- and IngestionSource (external source -> Context mapping).

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isSystem" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Decision" ADD COLUMN     "embeddedAt" TIMESTAMP(3),
ADD COLUMN     "embedding" DOUBLE PRECISION[],
ADD COLUMN     "embeddingModel" TEXT,
ADD COLUMN     "sourceEventId" TEXT,
ADD COLUMN     "sourceUrl" TEXT;

-- AlterTable
ALTER TABLE "Failure" ADD COLUMN     "embeddedAt" TIMESTAMP(3),
ADD COLUMN     "embedding" DOUBLE PRECISION[],
ADD COLUMN     "embeddingModel" TEXT,
ADD COLUMN     "sourceEventId" TEXT,
ADD COLUMN     "sourceUrl" TEXT,
ADD COLUMN     "triggeredByDecisionId" TEXT;

-- CreateTable
CREATE TABLE "KnowledgeEdge" (
    "id" TEXT NOT NULL,
    "contextId" TEXT NOT NULL,
    "fromNodeId" TEXT NOT NULL,
    "fromType" TEXT NOT NULL,
    "toNodeId" TEXT NOT NULL,
    "toType" TEXT NOT NULL,
    "relationshipType" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeEdge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RawEvent" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "rawContent" TEXT NOT NULL,
    "contextId" TEXT NOT NULL,
    "processed" BOOLEAN NOT NULL DEFAULT false,
    "processedAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RawEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestionSource" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalKey" TEXT NOT NULL,
    "contextId" TEXT NOT NULL,
    "config" JSONB,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IngestionSource_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KnowledgeEdge_toNodeId_idx" ON "KnowledgeEdge"("toNodeId");

-- CreateIndex
CREATE INDEX "KnowledgeEdge_contextId_idx" ON "KnowledgeEdge"("contextId");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeEdge_fromNodeId_toNodeId_relationshipType_key" ON "KnowledgeEdge"("fromNodeId", "toNodeId", "relationshipType");

-- CreateIndex
CREATE INDEX "RawEvent_processed_idx" ON "RawEvent"("processed");

-- CreateIndex
CREATE UNIQUE INDEX "RawEvent_source_sourceRef_key" ON "RawEvent"("source", "sourceRef");

-- CreateIndex
CREATE UNIQUE INDEX "IngestionSource_source_externalKey_key" ON "IngestionSource"("source", "externalKey");

-- AddForeignKey
ALTER TABLE "Decision" ADD CONSTRAINT "Decision_sourceEventId_fkey" FOREIGN KEY ("sourceEventId") REFERENCES "RawEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Failure" ADD CONSTRAINT "Failure_sourceEventId_fkey" FOREIGN KEY ("sourceEventId") REFERENCES "RawEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Failure" ADD CONSTRAINT "Failure_triggeredByDecisionId_fkey" FOREIGN KEY ("triggeredByDecisionId") REFERENCES "Decision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeEdge" ADD CONSTRAINT "KnowledgeEdge_contextId_fkey" FOREIGN KEY ("contextId") REFERENCES "Context"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawEvent" ADD CONSTRAINT "RawEvent_contextId_fkey" FOREIGN KEY ("contextId") REFERENCES "Context"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionSource" ADD CONSTRAINT "IngestionSource_contextId_fkey" FOREIGN KEY ("contextId") REFERENCES "Context"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Drift fix: the baseline migration created "Failure_contextId_fkey" with
-- ON DELETE RESTRICT, but schema.prisma has always declared onDelete: Cascade
-- (the retired server/fix-cascade.{js,sql} scripts patched prod by hand). Realign
-- the FK here so a fresh DB matches the schema and those one-off scripts are obsolete.
ALTER TABLE "Failure" DROP CONSTRAINT "Failure_contextId_fkey";
ALTER TABLE "Failure" ADD CONSTRAINT "Failure_contextId_fkey" FOREIGN KEY ("contextId") REFERENCES "Context"("id") ON DELETE CASCADE ON UPDATE CASCADE;
