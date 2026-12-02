"use client";

import { useRef, useState } from "react";
import {
  addDaysUtc,
  addMonthsUtc,
  parseDateOnly,
  toDateOnly,
} from "@/lib/dates";
import { CUSTOMER_CONTROL, CUSTOMER_LABEL, CUSTOMER_MUTED } from "./customerStyles";

/**
 * Datofeltene for en serviceavtale. Sluttdatoen holdes i takt med startdato og
 * intervall: flyttes startdatoen, flyttes sluttdatoen like mange dager, og
 * endres intervallet, regnes sluttdatoen på nytt fra startdatoen. En sluttdato
 * brukeren selv har skrevet inn, overstyres aldri ved rendring – bare når
 * startdatoen eller intervallet faktisk endres.
 *
 * Alle datoer er `yyyy-mm-dd` og regnes i UTC, slik at sommertid ikke flytter
 * en dag.
 */

/** Legger til hele måneder og justerer til siste dag i målmåneden ved behov. */
export function addMonthsToDateOnly(value: string, months: number): string {
  const date = parseDateOnly(value);
  if (!date) return "";
  return toDateOnly(addMonthsUtc(date, months));
}

/** Legger til hele dager i UTC. */
export function addDaysToDateOnly(value: string, days: number): string {
  const date = parseDateOnly(value);
  if (!date) return "";
  return toDateOnly(addDaysUtc(date, days));
}

/** Antall hele dager fra `from` til `to`, eller `null` hvis en dato er ugyldig. */
export function daysBetweenDateOnly(from: string, to: string): number | null {
  const start = parseDateOnly(from);
  const end = parseDateOnly(to);
  if (!start || !end) return null;
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}

/**
 * Sluttdato etter at startdatoen er endret.
 *
 * - Tom sluttdato: startdato + intervall.
 * - Ellers: sluttdatoen flyttes like mange dager som startdatoen flyttes, så
 *   avtalen beholder lengden sin.
 */
export function endDateForStartChange({
  startDate,
  previousStartDate,
  endDate,
  intervalMonths,
}: {
  startDate: string;
  previousStartDate: string;
  endDate: string;
  intervalMonths: number;
}): string {
  if (!parseDateOnly(startDate)) return endDate;
  if (!endDate) return addMonthsToDateOnly(startDate, intervalMonths);

  const delta = daysBetweenDateOnly(previousStartDate, startDate);
  if (delta === null || delta === 0) return endDate;
  return addDaysToDateOnly(endDate, delta);
}

/**
 * Sluttdato etter at intervallet er endret.
 *
 * Ny sluttdato regnes fra startdato + valgt intervall, men bare når sluttdatoen
 * er tom eller fortsatt er den beregnede datoen for det forrige intervallet. En
 * egen, manuelt skrevet sluttdato beholdes.
 */
export function endDateForIntervalChange({
  startDate,
  endDate,
  previousIntervalMonths,
  intervalMonths,
}: {
  startDate: string;
  endDate: string;
  previousIntervalMonths: number;
  intervalMonths: number;
}): string {
  if (!parseDateOnly(startDate)) return endDate;
  if (endDate) {
    const calculatedEnd = addMonthsToDateOnly(startDate, previousIntervalMonths);
    if (endDate !== calculatedEnd) return endDate;
  }
  return addMonthsToDateOnly(startDate, intervalMonths);
}

type IntervalOption = { value: number; label: string };

type ContractDateFieldsProps = {
  startId: string;
  endId: string;
  intervalId: string;
  startLabel: string;
  endLabel: string;
  intervalLabel: string;
  hint: string;
  defaultStartDate: string;
  defaultEndDate?: string;
  defaultIntervalMonths: number;
  intervalOptions: IntervalOption[];
  startRequired?: boolean;
  intervalRequired?: boolean;
};

export default function ContractDateFields({
  startId,
  endId,
  intervalId,
  startLabel,
  endLabel,
  intervalLabel,
  hint,
  defaultStartDate,
  defaultEndDate = "",
  defaultIntervalMonths,
  intervalOptions,
  startRequired = false,
  intervalRequired = false,
}: ContractDateFieldsProps) {
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [intervalMonths, setIntervalMonths] = useState(defaultIntervalMonths);
  const previousStartRef = useRef(defaultStartDate);
  const previousIntervalRef = useRef(defaultIntervalMonths);
  const hintId = `${endId}-hint`;

  function handleStartChange(next: string) {
    setEndDate((current) =>
      endDateForStartChange({
        startDate: next,
        previousStartDate: previousStartRef.current,
        endDate: current,
        intervalMonths,
      }),
    );
    if (parseDateOnly(next)) previousStartRef.current = next;
    setStartDate(next);
  }

  function handleIntervalChange(next: number) {
    setEndDate((current) =>
      endDateForIntervalChange({
        startDate,
        endDate: current,
        previousIntervalMonths: previousIntervalRef.current,
        intervalMonths: next,
      }),
    );
    previousIntervalRef.current = next;
    setIntervalMonths(next);
  }

  return (
    <>
      <div>
        <label htmlFor={startId} className={CUSTOMER_LABEL}>
          {startLabel}
          {startRequired ? " *" : ""}
        </label>
        <input
          id={startId}
          type="date"
          name="startDate"
          required={startRequired}
          value={startDate}
          onChange={(event) => handleStartChange(event.target.value)}
          className={CUSTOMER_CONTROL}
        />
      </div>
      <div>
        <label htmlFor={endId} className={CUSTOMER_LABEL}>
          {endLabel}
        </label>
        <input
          id={endId}
          type="date"
          name="endDate"
          value={endDate}
          aria-describedby={hintId}
          onChange={(event) => setEndDate(event.target.value)}
          className={CUSTOMER_CONTROL}
        />
        <p id={hintId} className={`mt-1 text-xs leading-5 ${CUSTOMER_MUTED}`}>
          {hint}
        </p>
      </div>
      <div>
        <label htmlFor={intervalId} className={CUSTOMER_LABEL}>
          {intervalLabel}
          {intervalRequired ? " *" : ""}
        </label>
        <select
          id={intervalId}
          name="intervalMonths"
          required={intervalRequired}
          value={intervalMonths}
          onChange={(event) => handleIntervalChange(Number(event.target.value))}
          className={CUSTOMER_CONTROL}
        >
          {intervalOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
