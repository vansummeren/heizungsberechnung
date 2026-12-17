import postgres from 'postgres';

export type Sql = postgres.Sql;

export function createSql(url: string): Sql {
  return postgres(url, {
    max: 10,
    idle_timeout: 30,
    // numeric columns come back as strings by default; the API layer converts them.
    transform: { undefined: null },
    onnotice: () => {},
  });
}
