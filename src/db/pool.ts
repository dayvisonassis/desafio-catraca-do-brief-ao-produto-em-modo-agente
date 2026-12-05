import pg from 'pg';

export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;

/** Executor comum a `Pool` e `PoolClient`: repositórios aceitam os dois. */
export type Queryable = Pick<pg.Pool, 'query'>;

export function createPool(connectionString: string): Pool {
  const pool = new pg.Pool({ connectionString, max: 20 });
  // Um cliente ocioso que perde a conexão não pode derrubar o processo.
  pool.on('error', (error) => {
    console.error('Erro em conexão ociosa do Postgres:', error.message);
  });
  return pool;
}

/** Executa `fn` numa transação; desfaz tudo se `fn` lançar. */
export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
