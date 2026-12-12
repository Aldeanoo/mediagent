"use client";

import * as React from "react";
import { Check, Plus, Sparkles } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ChipOption } from "./options";

export interface ChipSelectProps {
  /** Visible question; it also names the group for assistive technology. */
  legend: string;
  hint?: string;
  options: readonly ChipOption[];
  /** Selected values: option values and the ones the owner typed. */
  value: readonly string[];
  onChange: (next: string[]) => void;
  mode?: "single" | "multi";
  /** Most picks in multi mode. */
  max?: number;
  /** Label of the button that opens the free-text field; omit to hide it. */
  otherLabel?: string;
  error?: string | null;
  required?: boolean;
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Chips the owner confirms or changes. Each chip is a toggle button, so Tab, Space and
 * Enter work; the AI-suggested ones carry a mark and keep their source in the tooltip.
 */
export function ChipSelect({
  legend,
  hint,
  options,
  value,
  onChange,
  mode = "multi",
  max,
  otherLabel,
  error,
  required,
}: ChipSelectProps) {
  const baseId = React.useId();
  const legendId = `${baseId}-legend`;
  const errorId = `${baseId}-error`;
  const hintId = `${baseId}-hint`;
  const [otherOpen, setOtherOpen] = React.useState(false);
  const [otherText, setOtherText] = React.useState("");

  const custom = value.filter((item) => !options.some((option) => sameText(option.value, item)));
  const atLimit = mode === "multi" && max !== undefined && value.length >= max;

  const toggle = (item: string) => {
    const selected = value.some((current) => sameText(current, item));
    if (mode === "single") {
      onChange(selected ? [] : [item]);
      return;
    }
    if (selected) onChange(value.filter((current) => !sameText(current, item)));
    else if (!atLimit) onChange([...value, item]);
  };

  const addOther = () => {
    const text = otherText.trim();
    if (!text) return;
    if (mode === "single") onChange([text]);
    else if (!value.some((current) => sameText(current, text)) && !atLimit) onChange([...value, text]);
    setOtherText("");
    setOtherOpen(false);
  };

  const chips: Array<{ id: string; label: string; value: string; ai: boolean }> = [
    ...options.map((option) => ({ id: option.id, label: option.label, value: option.value, ai: option.source === "ai" })),
    ...custom.map((item, index) => ({ id: `custom-${index}`, label: item, value: item, ai: false })),
  ];

  return (
    <div
      role="group"
      aria-labelledby={legendId}
      aria-describedby={[hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined}
      aria-invalid={error ? true : undefined}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-col gap-0.5">
        <span id={legendId} className="text-sm font-medium text-foreground">
          {legend}
          {required ? " *" : ""}
        </span>
        {hint ? (
          <span id={hintId} className="text-xs text-muted-foreground">
            {hint}
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {chips.map((chip) => {
          const selected = value.some((current) => sameText(current, chip.value));
          const blocked = !selected && atLimit;
          return (
            <button
              key={chip.id}
              type="button"
              aria-pressed={selected}
              disabled={blocked}
              title={chip.ai ? "Sugerido por la IA a partir de tu negocio" : undefined}
              onClick={() => toggle(chip.value)}
              className={cn(
                "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-sm outline-none transition-colors",
                "focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50",
                selected
                  ? "border-primary bg-primary/10 font-medium text-foreground"
                  : "border-border bg-background text-muted-foreground hover:border-border-strong hover:text-foreground",
              )}
            >
              {selected ? <Check className="size-3.5 text-primary" aria-hidden="true" /> : null}
              {chip.ai && !selected ? <Sparkles className="size-3.5 text-primary" aria-hidden="true" /> : null}
              <span>{chip.label}</span>
              {chip.ai ? <span className="sr-only"> (sugerido por la IA)</span> : null}
            </button>
          );
        })}
        {otherLabel && !otherOpen ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => setOtherOpen(true)}
            disabled={atLimit && mode === "multi"}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            {otherLabel}
          </Button>
        ) : null}
      </div>
      {otherOpen ? (
        <div className="flex items-center gap-2">
          <Input
            autoFocus
            aria-label={`${otherLabel ?? "Otro"}: ${legend}`}
            value={otherText}
            maxLength={120}
            onChange={(event) => setOtherText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addOther();
              }
              if (event.key === "Escape") setOtherOpen(false);
            }}
          />
          <Button type="button" size="sm" onClick={addOther} disabled={!otherText.trim()}>
            Añadir
          </Button>
        </div>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
