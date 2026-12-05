/**
 * Recorded backend responses (see `scripts/record-fixtures.py`), for tests.
 * Each file is `{ status, body }` exactly as the backend answered.
 */

const files = import.meta.glob<{ status: number; body: unknown }>("./__fixtures__/*.json", {
  eager: true,
  import: "default",
});

export function fixture(name: string): { status: number; body: unknown } {
  const found = files[`./__fixtures__/${name}.json`];
  if (!found) {
    throw new Error(`no fixture named '${name}'`);
  }
  return found;
}

export function fixtureNames(): string[] {
  return Object.keys(files).map((path) => path.replace("./__fixtures__/", "").replace(".json", ""));
}
