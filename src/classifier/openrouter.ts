import { KiloClassifier } from "./kilo.ts";
import type { Config } from "../config.ts";
import type { Fetch } from "../retry/backoff.ts";
export class OpenRouterClassifier extends KiloClassifier {
  constructor(config: Config, fetcher: Fetch = fetch) {
    super(config, fetcher, "openrouter");
  }
}
