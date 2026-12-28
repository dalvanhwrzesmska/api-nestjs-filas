import { OrdersService, Order, OrderQueue, OrderStore } from '../src/orders/orders.service';

class MemoryStore implements OrderStore {
  orders = new Map<string, Order>();
  async findByIdempotencyKey(key: string) {
    return [...this.orders.values()].find((o) => o.idempotencyKey === key) ?? null;
  }
  async save(order: Order) { this.orders.set(order.id, order); }
  async updateStatus(id: string, status: Order['status']) {
    const o = this.orders.get(id); if (o) o.status = status;
  }
}
class MemoryQueue implements OrderQueue {
  jobs: string[] = [];
  async enqueue(orderId: string) { this.jobs.push(orderId); }
}

const input = { customerId: 'c1', items: [{ sku: 'A', quantity: 2, unitPriceCents: 1500 }] };

describe('OrdersService', () => {
  it('cria pedido, calcula total em centavos e enfileira', async () => {
    const queue = new MemoryQueue();
    const svc = new OrdersService(new MemoryStore(), queue, () => 'id-1');
    const { order, replayed } = await svc.create(input, 'key-1');
    expect(replayed).toBe(false);
    expect(order.totalCents).toBe(3000);
    expect(order.status).toBe('queued');
    expect(queue.jobs).toEqual(['id-1']);
  });

  it('mesma Idempotency-Key devolve o pedido original sem duplicar', async () => {
    const store = new MemoryStore(); const queue = new MemoryQueue();
    let n = 0;
    const svc = new OrdersService(store, queue, () => `id-${++n}`);
    const first = await svc.create(input, 'key-1');
    const second = await svc.create(input, 'key-1');
    expect(second.replayed).toBe(true);
    expect(second.order.id).toBe(first.order.id);
    expect(store.orders.size).toBe(1);
    expect(queue.jobs).toHaveLength(1);
  });

  it('rejeita pedido sem itens e sem chave', async () => {
    const svc = new OrdersService(new MemoryStore(), new MemoryQueue());
    await expect(svc.create({ customerId: 'c', items: [] }, 'k')).rejects.toThrow();
    await expect(svc.create(input, '')).rejects.toThrow();
  });

  it('process marca done; falha marca failed e propaga p/ retry da fila', async () => {
    const store = new MemoryStore();
    const svc = new OrdersService(store, new MemoryQueue(), () => 'id-1');
    await svc.create(input, 'key-1');
    await svc.process('id-1', async () => {});
    expect(store.orders.get('id-1')?.status).toBe('done');
    await expect(svc.process('id-1', async () => { throw new Error('x'); })).rejects.toThrow();
    expect(store.orders.get('id-1')?.status).toBe('failed');
  });
});
