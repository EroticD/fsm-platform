-- CreateTable
CREATE TABLE "VisitTimePause" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitTimePause_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitWorkSegment" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3),
    "endReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitWorkSegment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VisitTimePause_visitId_phase_startedAt_idx" ON "VisitTimePause"("visitId", "phase", "startedAt");

-- CreateIndex
CREATE INDEX "VisitWorkSegment_visitId_startedAt_idx" ON "VisitWorkSegment"("visitId", "startedAt");

-- AddForeignKey
ALTER TABLE "VisitTimePause" ADD CONSTRAINT "VisitTimePause_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitWorkSegment" ADD CONSTRAINT "VisitWorkSegment_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
