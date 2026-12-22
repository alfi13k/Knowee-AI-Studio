ALTER TABLE "StudioTopic" ADD COLUMN "locales" TEXT[] DEFAULT ARRAY[]::TEXT[],
 ADD COLUMN "shipment" TEXT NOT NULL DEFAULT 'OPEN', ADD COLUMN "exportId" UUID, ADD COLUMN "packageHash" TEXT, ADD COLUMN "cmsId" UUID, ADD COLUMN "acceptedAt" TIMESTAMP(3);
CREATE TABLE "LocalText" (
 "topicId" UUID NOT NULL REFERENCES "StudioTopic"("id"), "item" UUID NOT NULL,
 "locale" TEXT NOT NULL, "source" TEXT NOT NULL, "revision" INTEGER NOT NULL,
 "approved" BOOLEAN NOT NULL, "origin" TEXT NOT NULL, "fields" JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("topicId","item","locale","revision")
);
