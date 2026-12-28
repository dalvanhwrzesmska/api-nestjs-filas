import { Injectable } from '@nestjs/common';

export interface CreateOrderInput {
  customerId: string;
  items: { sku: string; quantity: number; unitPriceCents: number }[];
}

export interface Order {
  id: string;
  customerId: string;
  totalCents: number;
  status: 'queued' | 'processing' | 'done' | 'failed';
  idempotencyKey: string;
  createdAt: Date;
}

export interface OrderStore {
  findByIdempotencyKey(key: string): Promise<Order | null>;
  save(order: Order): Promise<void>;
  updateStatus(id: string, status: Order['status']): Promise<void>;
}

export interface OrderQueue {
  enqueue(orderId: string): Promise<void>;
}

/**
 * Criação de pedidos idempotente + processamento assíncrono.
 *
 * Idempotência: o cliente envia `Idempotency-Key`; se a requisição for
 * repetida (timeout, retry, clique duplo), devolvemos o pedido original
 * em vez de criar outro — essencial em pagamentos.
 *
 * Fila: a API responde rápido com status `queued`; o trabalho pesado
 * (pagamento, e-mail, nota) roda no worker com retry e backoff.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly store: OrderStore,
    private readonly queue: OrderQueue,
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  async create(input: CreateOrderInput, idempotencyKey: string): Promise<{ order: Order; replayed: boolean }> {
    if (!idempotencyKey) throw new Error('Idempotency-Key é obrigatória');
    if (!input.items?.length) throw new Error('pedido sem itens');
    for (const item of input.items) {
      if (item.quantity <= 0 || item.unitPriceCents < 0) throw new Error('item inválido');
    }

    const existing = await this.store.findByIdempotencyKey(idempotencyKey);
    if (existing) return { order: existing, replayed: true };

    const order: Order = {
      id: this.newId(),
      customerId: input.customerId,
      totalCents: input.items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0),
      status: 'queued',
      idempotencyKey,
      createdAt: new Date(),
    };
    await this.store.save(order);
    await this.queue.enqueue(order.id);
    return { order, replayed: false };
  }

  /** Processado pelo worker; seguro para reexecução (at-least-once). */
  async process(orderId: string, handler: (orderId: string) => Promise<void>): Promise<void> {
    await this.store.updateStatus(orderId, 'processing');
    try {
      await handler(orderId);
      await this.store.updateStatus(orderId, 'done');
    } catch (err) {
      await this.store.updateStatus(orderId, 'failed');
      throw err; // fila decide retry com backoff / DLQ
    }
  }
}
