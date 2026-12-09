// Shape of one entry in the per-sub LLM call log (server writes, moderator debug panel reads).

export type LlmVenueOutcome =
  | 'kept'                          // became a pin
  | 'drop-bbox'                     // coords outside the venue's own city bbox
  | 'drop-unknown-city'             // city is not one of the configured cities
  | 'drop-invalid'                  // empty name or non-numeric coords
  | 'drop-over-limit';              // past MAX_VENUES_PER_POST

export type LlmVenueLog = {
  name: string;
  city: string;
  lat: number;
  lng: number;
  outcome: LlmVenueOutcome;
};

export type LlmLogOutcome = LlmLogEntry['outcome'];

export type LlmLogEntry = {
  ts: number;                       // epoch ms
  city: string;                     // every configured city, joined with " + "
  model?: string;
  candidateId: string;              // post or comment id (t3_/t1_)
  candidateKind: 'post' | 'comment';
  title: string;                    // truncated
  body: string;                     // truncated
  permalink: string;
  outcome:
    | 'hit'                          // at least one venue kept
    | 'miss-not-found'               // model returned no venues
    | 'drop-bbox'                    // venues returned, every one dropped (see venues)
    | 'parse-error'                  // non-JSON response
    | 'http-error'                   // non-2xx from OpenAI
    | 'fetch-error'                  // network failure
    | 'no-api-key';
  venues?: LlmVenueLog[];            // every venue the model returned, with its outcome
  tokens?: { input: number; output: number; reasoning: number };
  llmRaw?: unknown;                  // raw model text, only when it could not be parsed
  errorMessage?: string;
};

export type LlmLogResponse = {
  total: number;
  counts: Record<string, number>;
  entries: LlmLogEntry[];
};
