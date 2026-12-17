-- Redigerbar feltpolicy for feltnivå-RBAC (RBAC-01).
--
-- Én singleton-rad med id = "default". Matrisen lagres som JSONB og
-- normaliseres av tjenestelaget før skriving og etter lesing. Ingen
-- eksisterende rader eller tabeller endres.

CREATE TABLE "FieldPolicySetting" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "matrix" JSONB NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FieldPolicySetting_pkey" PRIMARY KEY ("id")
);
