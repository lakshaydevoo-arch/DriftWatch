/** A model's optional column name, or "not set". */
export function OptionalColumn({ name }: { name: string | null }) {
  return name === null ? <span className="muted">not set</span> : <code>{name}</code>;
}
