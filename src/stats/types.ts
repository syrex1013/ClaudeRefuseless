export interface ProxyStats {
  requests: number;
  upstreamRequests: number;
  classifications: number;
  classifierErrors: number;
  rewrites: number;
  rewriteErrors: number;
  refusalCount: number;
  refusalRetries: number;
  fallbackAttempts: number;
  fallbackSuccesses: number;
  cacheHits: number;
  cacheMisses: number;
  averageRisk: number;
  recoveredRefusals: number;
  successfulCompletions: number;
  rewrittenRequests: number;
}
export interface ProxyEvent {
  timestamp: string;
  id: string;
  model: string;
  risk: number | null;
  rewrite: boolean;
  refusal: boolean;
  retry: number;
  fallback: boolean;
  latency: number;
  status: number;
  completed: boolean;
  prompt?: string;
}
