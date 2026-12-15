import type { MatchDoc, Tournament } from "../src/lib/domain";
import type { CommitteeMember } from "../src/lib/engine/committee";
import type { SessionUser } from "./auth";
import { ApiError, forbidden } from "./http";

export const isAdmin = (u: SessionUser | null) => !!u && u.role === "admin";

/** Organizer rights: administrators, the tournament owner and named co-organizers. */
export function canManageTournament(u: SessionUser | null, t: Tournament): boolean {
  if (!u) return false;
  if (u.role === "admin") return true;
  return u.role === "organizer" && (t.organizerId === u.id || t.coOrganizerIds.includes(u.id));
}
export const isScorekeeperOf = (u: SessionUser | null, m: MatchDoc) => !!u && !!m.scorekeeperId && m.scorekeeperId === u.id;
export function committeeMember(u: SessionUser | null, t: Tournament): CommitteeMember | null {
  if (!u) return null;
  return t.committee.members.find((x) => x.userId === u.id) ?? null;
}

export function requireUser(u: SessionUser | null): SessionUser {
  if (!u) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in to continue.");
  return u;
}
export function requireManage(u: SessionUser | null, t: Tournament): SessionUser {
  const user = requireUser(u);
  if (!canManageTournament(user, t)) throw forbidden("Only the tournament organizer can do that.");
  return user;
}
export function requireRole(u: SessionUser | null, ...roles: SessionUser["role"][]): SessionUser {
  const user = requireUser(u);
  if (!roles.includes(user.role)) throw forbidden();
  return user;
}
