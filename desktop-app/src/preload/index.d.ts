import type { GloApi } from "./index";

declare global {
  interface Window {
    api: GloApi;
  }
}

export {};
