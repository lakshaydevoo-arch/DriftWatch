import type { ReactNode } from "react";
import { ApiContext } from "./apiContext.ts";
import type { ApiClient } from "./client.ts";

/** Makes `client` available to `useApi()` below it. */
export function ApiProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  return <ApiContext value={client}>{children}</ApiContext>;
}
