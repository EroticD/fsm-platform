-- Egendefinerte oppdragsstatuser.
--
-- Endringen er ren og additiv: en ny tabell og en nullbar kolonne på
-- WorkOrder. Eksisterende rader beholder statusen sin og får
-- customStatusId = NULL, som betyr «vis den innebygde statusen».
--
-- `label` er unik. Sammenligningen i databasen er case-sensitiv; tjenestelaget
-- avviser også duplikater som bare skiller seg i store/små bokstaver, og
-- trimmer input før skriving.

CREATE TABLE "WorkOrderCustomStatus" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "category" "WorkOrderStatusCategory" NOT NULL DEFAULT 'OPEN',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkOrderCustomStatus_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkOrderCustomStatus_label_key" ON "WorkOrderCustomStatus"("label");

CREATE INDEX "WorkOrderCustomStatus_isActive_sortOrder_idx" ON "WorkOrderCustomStatus"("isActive", "sortOrder");

ALTER TABLE "WorkOrder" ADD COLUMN "customStatusId" TEXT;

CREATE INDEX "WorkOrder_customStatusId_idx" ON "WorkOrder"("customStatusId");

ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_customStatusId_fkey" FOREIGN KEY ("customStatusId") REFERENCES "WorkOrderCustomStatus"("id") ON DELETE SET NULL ON UPDATE CASCADE;
