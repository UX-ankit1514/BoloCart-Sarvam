// Order lifecycle (PRD FR-ORDER-02) and the permission matrix (PRD §08).
// Every service consults these helpers; the UI uses them only for hints.
import type { Actor, OrderStatus } from "./types";

export const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  DRAFT: ["PENDING_REVIEW", "CANCELLED"],
  PENDING_REVIEW: ["RETURNED_FOR_CORRECTION", "FINALIZED", "CANCELLED"],
  RETURNED_FOR_CORRECTION: ["PENDING_REVIEW", "CANCELLED"],
  FINALIZED: ["VOIDED"],
  CANCELLED: [],
  VOIDED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export interface OrderRef {
  status: OrderStatus;
  createdBy: string;
}

const isCreator = (order: OrderRef, actor: Actor) => order.createdBy === actor.uid;

/** Line edits: creator on DRAFT/RETURNED; owner on any PENDING_REVIEW. */
export function canEditLines(order: OrderRef, actor: Actor): boolean {
  if (isCreator(order, actor) && (order.status === "DRAFT" || order.status === "RETURNED_FOR_CORRECTION")) return true;
  return actor.role === "OWNER" && order.status === "PENDING_REVIEW";
}

/** Owner-only review actions (approve/reject overrides, set rates). */
export function canReview(order: OrderRef, actor: Actor): boolean {
  return actor.role === "OWNER" && order.status === "PENDING_REVIEW";
}

export function canSubmit(order: OrderRef, actor: Actor): boolean {
  return isCreator(order, actor) && (order.status === "DRAFT" || order.status === "RETURNED_FOR_CORRECTION");
}

export function canReturn(order: OrderRef, actor: Actor): boolean {
  return actor.role === "OWNER" && order.status === "PENDING_REVIEW" && order.createdBy !== actor.uid;
}

export function canFinalize(order: OrderRef, actor: Actor): boolean {
  return actor.role === "OWNER" && order.status === "PENDING_REVIEW";
}

export function canCancel(order: OrderRef, actor: Actor): boolean {
  if (order.status === "DRAFT") return isCreator(order, actor);
  if (order.status === "PENDING_REVIEW" || order.status === "RETURNED_FOR_CORRECTION") return actor.role === "OWNER";
  return false;
}

export function canView(order: OrderRef, actor: Actor): boolean {
  return actor.role === "OWNER" || isCreator(order, actor);
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  DRAFT: "Draft",
  PENDING_REVIEW: "Pending review",
  RETURNED_FOR_CORRECTION: "Returned",
  FINALIZED: "Finalized",
  CANCELLED: "Cancelled",
  VOIDED: "Voided",
};
