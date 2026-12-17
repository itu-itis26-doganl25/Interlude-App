export interface Tokens {
  access: string;
  refresh: string;
}

/** Where the session tokens are kept. The app uses the device's secure store. */
export interface TokenStore {
  read(): Promise<Tokens | null>;
  write(tokens: Tokens): Promise<void>;
  clear(): Promise<void>;
}
