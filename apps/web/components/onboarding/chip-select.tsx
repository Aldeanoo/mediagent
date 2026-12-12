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
  /** Move focus to the first chip when `error` appears, so keyboard users land on what to fix. */
  focusOnError?: boolean;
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
  focusOnError = true,
}: ChipSelectProps) {
  const baseId = React.useId();
  const legendId = `${baseId}-legend`;
  const errorId = `${baseId}-error`;
  const hintId = `${baseId}-hint`;
  const limitId = `${baseId}-limit`;
  const groupRef = React.useRef<HTMLDivElement | null>(null);
  const otherButtonRef = React.useRef<HTMLButtonElement | null>(null);
  /** Where focus goes once the free-text field closes: the chip just added, or the "Otro" button. */
  const returnFocus = React.useRef<{ chipValue: string } | "other" | null>(null);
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
    returnFocus.current = { chipValue: text };
    if (mode === "single") onChange([text]);
    else if (!value.some((current) => sameText(current, text)) && !atLimit) onChange([...value, text]);
    setOtherText("");
    setOtherOpen(false);
  };

  // The field unmounts when it closes, which would drop focus to the page: put it back.
  React.useEffect(() => {
    const target = returnFocus.current;
    if (otherOpen || !target) return;
    returnFocus.current = null;
    const buttons = Array.from(groupRef.current?.querySelectorAll<HTMLButtonElement>("button[data-chip-value]") ?? []);
    const chip = target === "other" ? undefined : buttons.find((button) => sameText(button.dataset.chipValue ?? "", target.chipValue));
    (chip ?? otherButtonRef.current ?? buttons[0])?.focus();
  }, [otherOpen, value]);

  React.useEffect(() => {
    if (!error || !focusOnError) return;
    groupRef.current?.querySelector<HTMLButtonElement>("button[data-chip-value]")?.focus();
  }, [error, focusOnError]);

  const chips: Array<{ id: string; label: string; value: string; ai: boolean }> = [
    ...options.map((option) => ({ id: option.id, label: option.label, value: option.value, ai: option.source === "ai" })),
    ...custom.map((item, index) => ({ id: `custom-${index}`, label: item, value: item, ai: false })),
  ];

  return (
    <div
      ref={groupRef}
      role="group"
      aria-labelledby={legendId}
      aria-describedby={[hint ? hintId : null, atLimit ? limitId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined}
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
              data-chip-value={chip.value}
              aria-pressed={selected}
              // Not `disabled`: a disabled chip leaves the tab order and nobody hears why it does nothing.
              aria-disabled={blocked ? true : undefined}
              aria-describedby={blocked ? limitId : undefined}
              title={chip.ai ? "Sugerido por la IA a partir de tu negocio" : undefined}
              onClick={() => {
                if (!blocked) toggle(chip.value);
              }}
              className={cn(
                "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-sm outline-none transition-colors",
                "focus-visible:ring-[3px] focus-visible:ring-ring/30 aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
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
            ref={otherButtonRef}
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            aria-disabled={atLimit ? true : undefined}
            aria-describedby={atLimit ? limitId : undefined}
            onClick={() => {
              if (!atLimit) setOtherOpen(true);
            }}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            {otherLabel}
          </Button>
        ) : null}
      </div>
      {atLimit ? (
        <p id={limitId} className="text-xs text-muted-foreground">
          Máximo {max}: quita una ficha para elegir otra.
        </p>
      ) : null}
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
              if (event.key === "Escape") {
                returnFocus.current = "other";
                setOtherOpen(false);
              }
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
