import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { OrdersService, CreateOrderInput } from './orders.service';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @HttpCode(202)
  async create(
    @Body() body: CreateOrderInput,
    @Headers('idempotency-key') idempotencyKey: string,
  ) {
    const { order, replayed } = await this.orders.create(body, idempotencyKey);
    return { id: order.id, status: order.status, totalCents: order.totalCents, replayed };
  }
}
