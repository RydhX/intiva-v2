import type { PaymentScheme } from './enums.js';

export interface InstallmentScheduleInput {
  totalValueIdr: number;
  scheme: PaymentScheme;
  installmentCount: number;
  dpPercentage: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  contractNumber?: string;
}

export interface ScheduledInstallment {
  installmentNo: number;
  label: string;
  description: string;
  isDp: boolean;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  subtotalIdr: number;
  taxIdr: number;
  totalIdr: number;
}

const MS_PER_DAY = 86_400_000;

function parseIsoDateUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

function formatIsoDateUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoDateUtc(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatIsoDateUtc(dt);
}

function diffDaysIso(startIso: string, endIso: string): number {
  const start = parseIsoDateUtc(startIso).getTime();
  const end = parseIsoDateUtc(endIso).getTime();
  return Math.max(0, Math.round((end - start) / MS_PER_DAY));
}

/**
 * Deterministic, exact-IDR installment schedule calculator shared between
 * `apps/api` (activation auto-invoice generation) and `apps/web` (live schedule preview).
 *
 * Guarantees:
 * - `SUM(item.totalIdr) === totalValueIdr` to the exact Rupiah for LUNAS, TERMIN, and DP.
 * - Any integer division remainder is placed on the final installment.
 * - Enforces PostgreSQL `chk_payment_scheme_rules` invariants.
 */
export function computeInstallmentSchedule(
  input: InstallmentScheduleInput,
): ScheduledInstallment[] {
  const totalValueIdr = Math.round(input.totalValueIdr);
  if (!Number.isInteger(totalValueIdr) || totalValueIdr < 0) {
    throw new Error('totalValueIdr must be a non-negative integer');
  }
  if (input.endDate < input.startDate) {
    throw new Error('endDate must be on or after startDate');
  }

  const refLabel = input.contractNumber ? ` (${input.contractNumber})` : '';
  const durationDays = diffDaysIso(input.startDate, input.endDate);

  if (input.scheme === 'LUNAS') {
    if (input.installmentCount !== 1 || input.dpPercentage !== 0) {
      throw new Error('LUNAS requires installmentCount=1 and dpPercentage=0');
    }
    const issueDate = input.startDate;
    const dueDate = addDaysIso(issueDate, 14);
    return [
      {
        installmentNo: 1,
        label: 'Full Payment (Lunas)',
        description: `Pelunasan penuh sewa kontrak${refLabel}`,
        isDp: false,
        issueDate,
        dueDate,
        subtotalIdr: totalValueIdr,
        taxIdr: 0,
        totalIdr: totalValueIdr,
      },
    ];
  }

  if (input.scheme === 'TERMIN') {
    if (input.installmentCount < 2 || input.installmentCount > 24 || input.dpPercentage !== 0) {
      throw new Error('TERMIN requires installmentCount in 2..24 and dpPercentage=0');
    }
    const count = input.installmentCount;
    const baseAmount = Math.floor(totalValueIdr / count);
    const remainder = totalValueIdr - baseAmount * count;

    const schedule: ScheduledInstallment[] = [];
    for (let i = 1; i <= count; i++) {
      const amount = i === count ? baseAmount + remainder : baseAmount;
      const offsetDays = Math.floor((durationDays * (i - 1)) / count);
      const issueDate = addDaysIso(input.startDate, offsetDays);
      const dueDate = addDaysIso(issueDate, 14);
      schedule.push({
        installmentNo: i,
        label: `Termin ${i}/${count}`,
        description: `Pembayaran sewa Termin ${i}/${count}${refLabel}`,
        isDp: false,
        issueDate,
        dueDate,
        subtotalIdr: amount,
        taxIdr: 0,
        totalIdr: amount,
      });
    }
    return schedule;
  }

  // DP scheme: 1 DP invoice + `installmentCount` remaining installments
  if (
    input.installmentCount < 1 ||
    input.installmentCount > 24 ||
    input.dpPercentage <= 0 ||
    input.dpPercentage >= 100
  ) {
    throw new Error('DP requires installmentCount in 1..24 and 0 < dpPercentage < 100');
  }

  const dpAmount = Math.round((totalValueIdr * input.dpPercentage) / 100);
  const remainingAmount = totalValueIdr - dpAmount;
  const count = input.installmentCount;
  const baseInstallment = Math.floor(remainingAmount / count);
  const remainder = remainingAmount - baseInstallment * count;

  const schedule: ScheduledInstallment[] = [];

  // Invoice #1: Down Payment
  const dpIssueDate = input.startDate;
  const dpDueDate = addDaysIso(dpIssueDate, 7);
  schedule.push({
    installmentNo: 1,
    label: `Down Payment (${input.dpPercentage}%)`,
    description: `Uang Muka (DP ${input.dpPercentage}%) kontrak sewa${refLabel}`,
    isDp: true,
    issueDate: dpIssueDate,
    dueDate: dpDueDate,
    subtotalIdr: dpAmount,
    taxIdr: 0,
    totalIdr: dpAmount,
  });

  // Invoices #2..#(count+1): Remaining installments
  for (let k = 1; k <= count; k++) {
    const amount = k === count ? baseInstallment + remainder : baseInstallment;
    const offsetDays = Math.max(
      14 * k,
      Math.floor((durationDays * k) / (count + 1)),
    );
    const boundedOffset = durationDays > 0 ? Math.min(offsetDays, durationDays) : 14 * k;
    const issueDate = addDaysIso(input.startDate, boundedOffset);
    const dueDate = addDaysIso(issueDate, 14);
    schedule.push({
      installmentNo: k + 1,
      label: `Installment ${k}/${count}`,
      description: `Angsuran pelunasan ${k}/${count} setelah DP${refLabel}`,
      isDp: false,
      issueDate,
      dueDate,
      subtotalIdr: amount,
      taxIdr: 0,
      totalIdr: amount,
    });
  }

  return schedule;
}
