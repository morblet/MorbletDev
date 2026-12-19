import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { addressGroups, destinationTail, destinationsMatch, isDestination, tailConfirmed } from "../lib/exitGate";

const DEST = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("Panic Button destination retype gate", () => {
  it("accepts the last 4 characters in any case", () => {
    expect(destinationTail(DEST)).toBe("d168");
    expect(tailConfirmed(DEST, "d168")).toBe(true);
    expect(tailConfirmed(DEST, "D168")).toBe(true);
    expect(tailConfirmed(DEST, " d168 ")).toBe(true);
  });

  it("refuses a wrong, short or long tail", () => {
    expect(tailConfirmed(DEST, "")).toBe(false);
    expect(tailConfirmed(DEST, "168")).toBe(false);
    expect(tailConfirmed(DEST, "1d168")).toBe(false);
    expect(tailConfirmed(DEST, "d169")).toBe(false);
    // The first 4 characters are not enough.
    expect(tailConfirmed(DEST, "5fc5")).toBe(false);
  });

  it("refuses any tail for an invalid destination", () => {
    expect(tailConfirmed("0x1234", "1234")).toBe(false);
    expect(tailConfirmed("not an address d168", "d168")).toBe(false);
  });

  it("needs both entries to be the same valid address", () => {
    expect(isDestination(DEST.toLowerCase())).toBe(true);
    expect(destinationsMatch(DEST, DEST.toLowerCase())).toBe(true);
    expect(destinationsMatch(DEST, DEST.slice(0, -1) + "9")).toBe(false);
    expect(destinationsMatch("0x12", "0x12")).toBe(false);
  });

  it("shows the full address in groups of four", () => {
    const g = addressGroups(DEST);
    expect(g).toHaveLength(10);
    expect(g.join("")).toBe(DEST.slice(2));
    expect(g.at(-1)).toBe("d168");
  });
});

describe("Panic Button never takes the destination from the URL", () => {
  const tool = read("../components/tools/ExitTool.tsx");
  const page = read("../app/exit/page.tsx");

  it("does not read query strings, hashes, route params or storage", () => {
    for (const src of [tool, page]) {
      expect(src).not.toMatch(/useSearchParams|searchParams|URLSearchParams|useParams|location\.(search|hash|href)|window\.location|localStorage|sessionStorage|document\.referrer/);
    }
  });

  it("starts with empty destination fields that only the inputs change", () => {
    expect(tool).toMatch(/const \[dest, setDest\] = useState\(""\);/);
    expect(tool).toMatch(/const \[destAgain, setDestAgain\] = useState\(""\);/);
    const setters = tool.match(/setDest(Again)?\(/g) ?? [];
    expect(setters).toHaveLength(2);
    expect(tool).toMatch(/onChange=\{\(e\) => setDest\(e\.target\.value\)\}/);
    expect(tool).toMatch(/onChange=\{\(e\) => setDestAgain\(e\.target\.value\)\}/);
  });

  it("checks the retyped tail before the first transaction", () => {
    expect(tool).toMatch(/if \(confirmed !== dest\.trim\(\)\.toLowerCase\(\)\) return;/);
    expect(tool).toMatch(/if \(!tailConfirmed\(dest, tail\)\) return;/);
  });
});
