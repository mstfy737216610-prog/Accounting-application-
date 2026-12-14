declare module 'sql.js/dist/sql-wasm-inline.js' {
  export interface SqlJsQueryExecResult {
    columns: string[];
    values: Array<Array<number | string | Uint8Array | null>>;
  }

  export interface SqlJsStatement {
    bind(values?: Array<number | string | Uint8Array | null> | Record<string, number | string | Uint8Array | null>): boolean;
    run(values?: Array<number | string | Uint8Array | null> | Record<string, number | string | Uint8Array | null>): void;
    step(): boolean;
    getAsObject(): Record<string, number | string | Uint8Array | null>;
    free(): boolean;
  }

  export interface SqlJsDatabase {
    run(sql: string, params?: Array<number | string | Uint8Array | null>): SqlJsDatabase;
    exec(sql: string): SqlJsQueryExecResult[];
    prepare(sql: string): SqlJsStatement;
    export(): Uint8Array;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | Uint8Array | null) => SqlJsDatabase;
  }

  export default function initSqlJs(config?: Record<string, unknown>): Promise<SqlJsStatic>;
}
