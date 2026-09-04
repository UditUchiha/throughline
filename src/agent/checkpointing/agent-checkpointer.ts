import type { Provider } from '@nestjs/common';
import type Database from 'better-sqlite3';
import { SqliteSaver } from '@langchain/langgraph-checkpoint-sqlite';
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import { SQLITE_CONNECTION } from '../../database/database.constants';

export const AGENT_CHECKPOINTER = Symbol('AgentCheckpointer');

/**
 * The LangGraph checkpointer backing short-term memory.
 *
 * Not behind a repository port: it is LangGraph infrastructure and
 * `BaseCheckpointSaver` already is the interface. Pruning has a port,
 * `CheckpointRepository`.
 *
 * Shares the existing connection; `fromConnString()` would open a second writer
 * on the same WAL and risk `SQLITE_BUSY`. The saver creates its tables lazily on
 * first write, so they are absent from `migrations.ts`.
 */
export const agentCheckpointerProvider: Provider = {
  provide: AGENT_CHECKPOINTER,
  useFactory: (db: Database.Database): BaseCheckpointSaver => new SqliteSaver(db),
  inject: [SQLITE_CONNECTION],
};
