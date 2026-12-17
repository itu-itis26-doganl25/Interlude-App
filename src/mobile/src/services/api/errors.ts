/** Every failed request, whatever went wrong. */
export class ApiError extends Error {
  constructor(
    /** null when no answer arrived (network, timeout, missing configuration). */
    public status: number | null,
    public code: string,
    message: string,
    public fields?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
