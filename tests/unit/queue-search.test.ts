// The owner's queue search. A wrong match here can put a bill on the wrong customer.
import { describe, expect, it } from "vitest";
import { parseQueueSearch } from "@/lib/domain/queue-search";

const QUEUE = [
  { orderNumber: 41, createdByName: "Rahul" },
  { orderNumber: 141, createdByName: "Amit" },
  { orderNumber: 410, createdByName: "RAHUL Verma" },
  { orderNumber: 4, createdByName: "Sumit" },
  { orderNumber: 42, createdByName: "राहुल" },
  { orderNumber: 43, createdByName: "José" },
  { orderNumber: 44, createdByName: "ரமேஷ்" },
];
const find = (text: string) => {
  const search = parseQueueSearch(text);
  return search && QUEUE.filter(search.matches).map((o) => o.orderNumber);
};

describe("order number", () => {
  it.each(["41", "0041", "#0041", "#41", " # 41 ", "00041", "४१", "#००४१"])("%s is order #0041 and nothing else", (text) => {
    expect(find(text)).toEqual([41]);
    expect(parseQueueSearch(text)?.orderNumber).toBe(41);
  });

  it("keeps look-alike numbers apart", () => {
    expect(find("141")).toEqual([141]);
    expect(find("410")).toEqual([410]);
    expect(find("4")).toEqual([4]);
  });

  it("does not offer a near number when the order is not waiting", () => {
    expect(find("14")).toEqual([]);
    expect(find("1")).toEqual([]);
    expect(find("0")).toEqual([]);
    expect(find("4141414141414141414141")).toEqual([]);
  });
});

describe("helper name", () => {
  it("matches any part, in any case, and keeps the arrival order", () => {
    expect(find("mit")).toEqual([141, 4]);
    expect(find("AMIT")).toEqual([141]);
    expect(find("  rahul   ver ")).toEqual([410]);
    expect(find("jose")).toEqual([43]);
  });

  it("finds the same name across Hindi and English letters", () => {
    expect(find("rahul")).toEqual([41, 410, 42]);
    expect(find("राहुल")).toEqual([41, 410, 42]);
    expect(find("अमित")).toEqual([141]);
  });

  it("works for names in other scripts and does not match everything", () => {
    expect(find("ரமே")).toEqual([44]);
    expect(find("রাহুল")).toEqual([]);
    expect(find("🙂")).toEqual([]);
    expect(find("Suresh")).toEqual([]);
  });

  it("a name with a number in it is a name, not an order", () => {
    expect(parseQueueSearch("Rahul 41")?.orderNumber).toBeNull();
    expect(find("Rahul 41")).toEqual([]);
  });
});

it("does not filter until there is something to look for", () => {
  for (const text of ["", "   ", "#", " # "]) expect(parseQueueSearch(text)).toBeNull();
});
