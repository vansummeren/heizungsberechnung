import postgres from 'postgres';

export type Sql = postgres.Sql;
/** A connection or a transaction: what query helpers need. */
export type Tx = postgres.TransactionSql | postgres.Sql;

export function createSql(url: string): Sql {
  return postgres(url, {
    max: 10,
    idle_timeout: 30,
    // snake_case columns ⇄ camelCase keys; undefined values are sent as NULL
    transform: { ...postgres.camel, undefined: null },
    types: {
      // numeric(…) columns hold small decimals (temperatures, slopes, settings):
      // return them as numbers instead of strings.
      numeric: {
        to: 1700,
        from: [1700],
        serialize: (v: number) => String(v),
        parse: (v: string) => Number(v),
      },
    },
    onnotice: () => {},
  });
}
