"use client";
import { useEffect, useRef, useState } from "react";
import { Search, SearchX, X } from "lucide-react";
import { useToast } from "@/components/providers";
import { Button, cx, EmptyState, IconButton } from "@/components/ui";
import { orderNo } from "@/lib/client/format";
import type { OrderView } from "@/lib/client/types";
import { parseQueueSearch } from "@/lib/domain/queue-search";
import { OrderQueueCard } from "./order-card";

/** The queue listener loads the oldest orders up to this many. */
export const QUEUE_LIMIT = 100;

/**
 * Announces orders that arrive while the screen is open. It watches the whole queue, so a search
 * never hides an arrival. Pass null while the queue is loading or not on screen.
 */
export function useArrivalToast(orders: OrderView[] | null) {
  const toast = useToast();
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (orders && known.current) {
      for (const o of orders) if (!known.current.has(o.orderId)) toast.show(`New order ${orderNo(o.orderNumber)} from ${o.createdByName}`, "success");
    }
    known.current = orders && new Set(orders.map((o) => o.orderId));
  }, [orders, toast]);
}

/**
 * Orders waiting for the owner, oldest first, with a search once there is more than one. The search
 * filters the list the listener already loaded. It lives in this component on purpose: leaving the
 * screen or emptying the queue drops it, so an old search cannot hide a new customer.
 */
export function PendingQueue({ orders }: { orders: OrderView[] }) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const search = parseQueueSearch(text);
  const shown = search ? orders.filter(search.matches) : orders;
  const capped = orders.length >= QUEUE_LIMIT;
  const noun = orders.length === 1 ? "order" : "orders";

  return (
    <div className="flex flex-col gap-3">
      {(orders.length > 1 || text !== "") && (
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            input.current?.blur(); // puts the phone keyboard away so the result is in view
          }}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
            <input
              ref={input}
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Helper or order no."
              aria-label="Search pending orders by helper name or order number"
              enterKeyHint="search"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={60}
              className={cx(
                "h-[52px] w-full rounded-md border bg-surface pl-12 pr-12 text-body shadow-xs placeholder:text-muted [&::-webkit-search-cancel-button]:hidden",
                search ? "border-sky-500" : "border-control hover:border-control-strong",
              )}
            />
            {text !== "" && (
              <span className="absolute right-1 top-1">
                <IconButton
                  type="button" // or the keyboard's Search key would press it
                  plain
                  label="Clear search"
                  onMouseDown={(e) => e.preventDefault()} // keeps an open keyboard open; on pointerdown Safari would drop the tap
                  onClick={(e) => {
                    setText("");
                    if (e.detail === 0) input.current?.focus(); // keyboard users keep their place
                  }}
                >
                  <X className="size-5" aria-hidden />
                </IconButton>
              </span>
            )}
          </div>
          <p aria-live={search ? "polite" : "off"} className={cx("mt-2 text-body-sm", search ? "font-semibold text-ink" : "text-muted")}>
            {search ? `Showing ${shown.length} of ${capped ? "the oldest " : ""}${orders.length} pending ${noun}` : capped ? `Oldest ${orders.length} pending orders` : `${orders.length} pending ${noun}, oldest first`}
          </p>
        </form>
      )}

      {shown.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {shown.map((o) => (
            <OrderQueueCard key={o.orderId} order={o} />
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<SearchX className="size-6" aria-hidden />}
          title={search?.orderNumber != null ? `Order ${orderNo(search.orderNumber)} is not pending` : `No pending order from “${text.trim()}”`}
          body={`${search?.orderNumber != null ? "Type the whole number." : "Check the spelling."} Returned, billed and draft orders are not searched here.`}
        />
      )}
      {search && (
        <Button variant="outline" size="md" block onClick={() => setText("")}>
          Show all {orders.length} pending {noun}
        </Button>
      )}
    </div>
  );
}
