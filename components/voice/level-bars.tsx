"use client";
import { useEffect, useRef } from "react";
import { cx } from "@/components/ui";

/** Subscribe with a listener, unsubscribe with null. Levels bypass React, so the meter re-renders nothing. */
export type LevelSource = (listener: ((level: number) => void) | null) => void;

/** Bars follow the real microphone level and stay flat without it. */
export function LevelBars({ onLevel, className }: { onLevel: LevelSource; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bars = Array.from(box.current?.children ?? []) as HTMLElement[];
    const recent = bars.map(() => 0);
    onLevel((level) => {
      recent.push(level);
      recent.shift();
      bars.forEach((b, i) => (b.style.transform = `scaleY(${Math.max(0.08, recent[i])})`));
    });
    return () => onLevel(null);
  }, [onLevel]);
  return (
    <div ref={box} aria-hidden className={cx("flex h-10 items-center justify-center gap-[3px]", className)}>
      {Array.from({ length: 28 }, (_, i) => (
        <span key={i} className="level-bar h-full w-1 shrink-0 rounded-full bg-ember" />
      ))}
    </div>
  );
}
