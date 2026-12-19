import pc from "picocolors";
import type { Explanation, Flag, LinkReport, SafeTxResult, ScanReport, Severity, Verdict } from "@morblet/core";

const SEV: Record<Severity, (s: string) => string> = { danger: pc.red, warning: pc.yellow, info: pc.cyan };
const SEV_LABEL: Record<Severity, string> = { danger: "DANGER ", warning: "REVIEW ", info: "INFO   " };

export function verdictLine(v: Verdict, clearText: string): string {
  if (v === "danger") return pc.bold(pc.red("Danger: don't install, run or sign this."));
  if (v === "review") return pc.bold(pc.yellow("Review: check the items below before you continue."));
  return pc.bold(pc.green(clearText));
}

export function printFlags(flags: Flag[]): void {
  for (const f of flags) {
    console.log(`  ${SEV[f.severity](SEV_LABEL[f.severity])} ${pc.bold(f.title)}`);
    console.log(`          ${pc.dim(f.detail)}`);
  }
}

export function printScan(r: ScanReport, label: string): void {
  console.log(`\n${pc.bold("Morblet scan")} ${pc.dim(label)}`);
  console.log(pc.dim(`${r.filesScanned} files, ${(r.bytesScanned / 1024).toFixed(0)} KB, ${r.checks.length} checks`));
  console.log();
  if (!r.findings.length) {
    console.log(verdictLine("clear", "No issues found by these checks."));
  } else {
    let lastFile = "";
    for (const f of r.findings) {
      if (f.file !== lastFile) {
        console.log(pc.underline(f.file));
        lastFile = f.file;
      }
      const loc = f.line ? `:${f.line}` : "";
      console.log(`  ${SEV[f.severity](SEV_LABEL[f.severity])} ${pc.bold(f.title)} ${pc.dim(`${f.file}${loc}`)}`);
      console.log(`          ${pc.dim(f.detail)}`);
      if (f.excerpt && f.line) console.log(`          ${pc.gray("> " + f.excerpt)}`);
    }
    console.log();
    console.log(`${pc.red(`${r.counts.danger} danger`)}  ${pc.yellow(`${r.counts.warning} review`)}  ${pc.cyan(`${r.counts.info} info`)}`);
    console.log(verdictLine(r.verdict, "No issues found by these checks."));
  }
  if (r.truncated) console.log(pc.yellow("Some files or findings were left out because of size limits."));
}

export function printExplanation(e: Explanation): void {
  console.log(`\n${pc.bold(e.title)}`);
  console.log(e.summary);
  for (const p of e.points) console.log(pc.dim(`  - ${p}`));
  if (e.hash) console.log(pc.dim(`  hash ${e.hash}`));
  if (e.flags.length) {
    console.log();
    printFlags(e.flags);
  }
  console.log();
  console.log(verdictLine(e.verdict, "Nothing unusual found."));
}

export function printSafe(r: SafeTxResult): void {
  console.log(`\n${pc.bold("Safe transaction")}`);
  console.log(`  Domain hash   ${r.domainHash}`);
  console.log(`  Message hash  ${r.messageHash}`);
  console.log(`  ${pc.bold("Safe tx hash")}  ${pc.bold(r.safeTxHash)}`);
  console.log(pc.dim("  Your hardware wallet should show these same hashes."));
  console.log(`\n${r.call.summary}`);
  for (const n of r.call.nested) console.log(pc.dim(`  - ${n.summary}`));
  if (r.flags.length) {
    console.log();
    printFlags(r.flags);
  }
  console.log();
  console.log(verdictLine(r.verdict, "Nothing unusual found."));
}

export function printLink(r: LinkReport): void {
  console.log(`\n${pc.bold(r.host ?? r.input)}`);
  if (r.official) console.log(pc.green(`Official ${r.official} domain.`));
  if (r.flags.length) printFlags(r.flags);
  console.log();
  console.log(verdictLine(r.verdict, "Nothing suspicious found in this link."));
}
