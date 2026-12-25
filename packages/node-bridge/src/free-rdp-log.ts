export type FreeRdpLogLevel =
  | 'FATAL'
  | 'ERROR'
  | 'WARN'
  | 'INFO'
  | 'DEBUG'
  | 'TRACE';

/** Bounded native-redacted FreeRDP text log supplied through worker stderr. */
export interface FreeRdpLogEntry {
  readonly level: FreeRdpLogLevel;
  readonly text: string;
}

/** Trusted host session projection; never forwarded to browser/public events. */
export interface SessionFreeRdpLogEntry extends FreeRdpLogEntry {
  readonly sessionId: string;
}
