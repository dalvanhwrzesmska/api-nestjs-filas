import { Pool } from 'pg';
import Redis from 'ioredis';
import { Order, OrderQueue, OrderStore } from './orders.service';

/** PostgreSQL: fonte da verdade. UNIQUE em idempotency_key fecha a corrida. */
export class PgOrderStore implements OrderStore {
  constructor(private readonly pool: Pool) {}

  async findByIdempotencyKey(key: string): Promise<Order | null> {
    const { rows } = await this.pool.query(
      'SELECT * FROM orders WHERE idempotency_key = $1', [key]);
    return rows[0] ? this.map(rows[0]) : null;
  }

  async save(order: Order): Promise<void> {
    await this.pool.query(
      `INSERT INTO orders (id, customer_id, total_cents, status, idempotency_key, created_at)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (idempotency_key) DO NOTHING`,
      [order.id, order.customerId, order.totalCents, order.status, order.idempotencyKey, order.createdAt]);
  }

  async updateStatus(id: string, status: Order['status']): Promise<void> {
    await this.pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, status]);
  }

  private map(r: any): Order {
    return { id: r.id, customerId: r.customer_id, totalCents: r.total_cents,
      status: r.status, idempotencyKey: r.idempotency_key, createdAt: r.created_at };
  }
}

/** Fila em Redis (lista). Em produção, RabbitMQ segue o mesmo contrato. */
export class RedisOrderQueue implements OrderQueue {
  constructor(private readonly redis: Redis) {}
  async enqueue(orderId: string): Promise<void> {
    await this.redis.rpush('orders:queue', orderId);
  }
}

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY,
  customer_id TEXT NOT NULL,
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  status TEXT NOT NULL DEFAULT 'queued',
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;
