/**
 * The `ApiClient` every page uses, provided by `ApiProvider`. The app gives
 * it the default client (same-origin `/api/v1`); tests give one built on a
 * fake `fetch`.
 */

import { createContext, useContext } from "react";
import type { ApiClient } from "./client.ts";

export const ApiContext = createContext<ApiClient | null>(null);

/** The client from the nearest `ApiProvider`. */
export function useApi(): ApiClient {
  const client = useContext(ApiContext);
  if (!client) {
    throw new Error("useApi() needs an <ApiProvider> above it");
  }
  return client;
}
