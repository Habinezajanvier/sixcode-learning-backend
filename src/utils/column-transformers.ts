import type { ValueTransformer } from 'typeorm';

export const decimalTransformer: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value: string | null): number | null =>
    value === null ? null : Number(value),
};
