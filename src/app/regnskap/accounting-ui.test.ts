import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BANK_BADGE_STATUS,
  ENTRY_BADGE_STATUS,
  OPEN_CLOSED_BADGE_STATUS,
} from "./_ui";

const root = join(process.cwd(), "src/app");

function source(path: string): string {
  return readFileSync(join(root, path), "utf8");
}

const ACCOUNTING_PAGES = [
  "regnskap/page.tsx",
  "regnskap/bilag/page.tsx",
  "regnskap/bilag/ny/page.tsx",
  "regnskap/kontoplan/page.tsx",
  "regnskap/mva/page.tsx",
  "regnskap/bank/page.tsx",
  "regnskap/revisjon/page.tsx",
];

describe("regnskapsflater bruker delt designsystem", () => {
  it.each(ACCOUNTING_PAGES)("%s bruker PageHeader, Card og delte kontroller", (path) => {
    const code = source(path);
    expect(code).toContain("PageHeader");
    expect(code).toContain("Card");
    expect(code).not.toContain("const INPUT =");
  });

  it("har statusmapping for bilag, bank og regnskapsår", () => {
    expect(ENTRY_BADGE_STATUS.POSTED).toBe("PAID");
    expect(BANK_BADGE_STATUS.UNMATCHED).toBe("WAITING");
    expect(OPEN_CLOSED_BADGE_STATUS.CLOSED).toBe("COMPLETED");
  });
});

describe("varetellingsflater bruker delte komponenter", () => {
  it.each(["lager/varetelling/page.tsx", "lager/varetelling/[id]/page.tsx"])(
    "%s bruker PageShell, PageHeader, Card og StatusBadge",
    (path) => {
      const code = source(path);
      expect(code).toContain("PageShell");
      expect(code).toContain("PageHeader");
      expect(code).toContain("Card");
      expect(code).toContain("StatusBadge");
    },
  );
});
