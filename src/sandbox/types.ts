export interface ProviderNames {
  name: string;
  fns: string[];
}

export interface SandboxRequest {
  id: string;
  code: string;
  providers: ProviderNames[];
}

export interface HostCall {
  id: string;
  provider: string;
  fn: string;
  args: unknown[];
}

export interface HostReply {
  result?: unknown;
  error?: string;
}
