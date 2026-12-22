export function enumValues(e: object): string {
  return Object.values(e)
    .filter((value) => typeof value === 'string')
    .map((value) => `'${value}'`)
    .join(', ');
}

export function enumCheck(column: string, e: object): string {
  return `"${column}" IN (${enumValues(e)})`;
}
