import { describe, expect, it } from 'vitest';
import {
  STATUS_TOKENS,
  buildMapLibreStatusColorExpression,
  createContractSchema,
  formatAreaSqm,
  formatIdr,
} from './index.js';

const baseContract = {
  contractNumber: 'CTR/GKP/2026/001',
  tenantId: '11111111-1111-4111-8111-111111111111',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  totalValueIdr: 120_000_000,
  utilitiesIncluded: false,
  status: 'DRAFT' as const,
  assets: [
    {
      assetId: '22222222-2222-4222-8222-222222222222',
      agreedPriceIdr: 120_000_000,
    },
  ],
};

describe('createContractSchema payment scheme rules', () => {
  it('accepts valid LUNAS contract (installmentCount=1, dpPercentage=0)', () => {
    const res = createContractSchema.safeParse({
      ...baseContract,
      scheme: 'LUNAS',
      installmentCount: 1,
      dpPercentage: 0,
    });
    expect(res.success).toBe(true);
  });

  it('rejects LUNAS contract with installmentCount != 1 or dpPercentage > 0', () => {
    expect(
      createContractSchema.safeParse({
        ...baseContract,
        scheme: 'LUNAS',
        installmentCount: 2,
        dpPercentage: 0,
      }).success,
    ).toBe(false);

    expect(
      createContractSchema.safeParse({
        ...baseContract,
        scheme: 'LUNAS',
        installmentCount: 1,
        dpPercentage: 10,
      }).success,
    ).toBe(false);
  });

  it('accepts valid TERMIN contract (installmentCount 2..24, dpPercentage=0)', () => {
    const res = createContractSchema.safeParse({
      ...baseContract,
      scheme: 'TERMIN',
      installmentCount: 4,
      dpPercentage: 0,
    });
    expect(res.success).toBe(true);
  });

  it('rejects TERMIN contract with installmentCount=1 or dpPercentage > 0', () => {
    expect(
      createContractSchema.safeParse({
        ...baseContract,
        scheme: 'TERMIN',
        installmentCount: 1,
        dpPercentage: 0,
      }).success,
    ).toBe(false);

    expect(
      createContractSchema.safeParse({
        ...baseContract,
        scheme: 'TERMIN',
        installmentCount: 4,
        dpPercentage: 20,
      }).success,
    ).toBe(false);
  });

  it('accepts valid DP contract (installmentCount 1..24, 0 < dpPercentage < 100)', () => {
    const res = createContractSchema.safeParse({
      ...baseContract,
      scheme: 'DP',
      installmentCount: 6,
      dpPercentage: 30,
    });
    expect(res.success).toBe(true);
  });

  it('rejects DP contract with dpPercentage <= 0 or >= 100', () => {
    expect(
      createContractSchema.safeParse({
        ...baseContract,
        scheme: 'DP',
        installmentCount: 6,
        dpPercentage: 0,
      }).success,
    ).toBe(false);

    expect(
      createContractSchema.safeParse({
        ...baseContract,
        scheme: 'DP',
        installmentCount: 6,
        dpPercentage: 100,
      }).success,
    ).toBe(false);
  });

  it('rejects contract when endDate < startDate', () => {
    const res = createContractSchema.safeParse({
      ...baseContract,
      startDate: '2026-12-31',
      endDate: '2026-01-01',
      scheme: 'LUNAS',
      installmentCount: 1,
      dpPercentage: 0,
    });
    expect(res.success).toBe(false);
  });
});

describe('formatters & STATUS_TOKENS', () => {
  it('formats IDR and m² accurately', () => {
    expect(formatIdr(45_000_000)).toBe('Rp 45.000.000');
    expect(formatAreaSqm(124.5)).toBe('124.5 m²');
  });

  it('keeps exact hex tokens from DESIGN_SYSTEM.md', () => {
    expect(STATUS_TOKENS.AVAILABLE.badge.bg).toBe('#ECFDF5');
    expect(STATUS_TOKENS.AVAILABLE.map.fill).toBe('#10B981');
    expect(STATUS_TOKENS.EXPIRING_SOON.map.stroke).toBe('#D97706');
    expect(buildMapLibreStatusColorExpression('fill')).toContain('#3B82F6');
  });
});
