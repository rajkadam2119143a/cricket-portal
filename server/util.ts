import type { Player, Tournament } from "../src/lib/domain";
import { conflict } from "./http";

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

export function assertWritableTournament(t: Tournament): void {
  if (t.status === "archived") throw conflict("ARCHIVED", "This tournament is archived and read-only. Restore it first if you need to change it.");
  if (t.status === "deleted") throw conflict("DELETED", "This tournament has been deleted.");
}

/* ---- minimal RFC-4180 CSV ---- */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

/** Spreadsheet-safe cell: also neutralises CSV/formula injection. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

export interface RosterRow {
  row: number;
  fullName: string;
  displayName: string;
  jersey: number | null;
  battingStyle?: string;
  bowlingStyle?: string;
  externalId?: string;
}
const strip = (s: string) => s.replace(/[<>\u0000-\u001F]/g, "").trim();

export function parseRosterCsv(text: string): { rows: RosterRow[]; errors: { row: number; message: string }[] } {
  const all = parseCsv(text);
  const errors: { row: number; message: string }[] = [];
  if (!all.length) return { rows: [], errors: [{ row: 0, message: "The file is empty." }] };
  const head = all[0].map((h) => h.trim().toLowerCase().replace(/[\s_-]+/g, ""));
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iName = col("fullname", "name", "player");
  if (iName < 0) return { rows: [], errors: [{ row: 1, message: "A 'fullName' column is required." }] };
  const iDisp = col("displayname", "short"), iJ = col("jersey", "jerseynumber", "number", "no"), iBat = col("battingstyle", "batting"), iBowl = col("bowlingstyle", "bowling"), iId = col("externalid", "playerid", "id");
  const rows: RosterRow[] = [];
  all.slice(1).forEach((r, k) => {
    const n = k + 2;
    const fullName = strip(r[iName] ?? "");
    if (!fullName) return void errors.push({ row: n, message: "Full name is missing." });
    if (fullName.length > 80) return void errors.push({ row: n, message: `Name "${fullName.slice(0, 20)}..." is longer than 80 characters.` });
    let jersey: number | null = null;
    if (iJ >= 0 && (r[iJ] ?? "").trim() !== "") {
      const j = Number(r[iJ]);
      if (!Number.isInteger(j) || j < 0 || j > 999) return void errors.push({ row: n, message: `Jersey "${r[iJ]}" must be a whole number from 0 to 999.` });
      jersey = j;
    }
    rows.push({ row: n, fullName, displayName: strip(r[iDisp] ?? "").slice(0, 40), jersey, battingStyle: iBat >= 0 ? strip(r[iBat] ?? "").slice(0, 40) || undefined : undefined, bowlingStyle: iBowl >= 0 ? strip(r[iBowl] ?? "").slice(0, 40) || undefined : undefined, externalId: iId >= 0 ? strip(r[iId] ?? "").slice(0, 40) || undefined : undefined });
  });
  const seenJ = new Map<number, number>();
  const ok: RosterRow[] = [];
  for (const r of rows) {
    if (r.jersey !== null && seenJ.has(r.jersey)) errors.push({ row: r.row, message: `Jersey ${r.jersey} is already used on row ${seenJ.get(r.jersey)}.` });
    else {
      if (r.jersey !== null) seenJ.set(r.jersey, r.row);
      ok.push(r);
    }
  }
  return { rows: ok, errors };
}

export const rosterToCsv = (players: Player[]) =>
  toCsv([["fullName", "displayName", "jersey", "battingStyle", "bowlingStyle", "externalId", "rosterStatus"], ...players.map((p) => [p.fullName, p.displayName, p.jersey ?? "", p.battingStyle ?? "", p.bowlingStyle ?? "", p.externalId ?? "", p.rosterStatus])]);
