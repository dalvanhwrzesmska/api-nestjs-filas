import { Module } from '@nestjs/common';
import { Pool } from 'pg';
import Redis from 'ioredis';
import { OrdersController } from './orders/orders.controller';
import { OrdersService } from './orders/orders.service';
import { PgOrderStore, RedisOrderQueue } from './orders/infra';

@Module({
  controllers: [OrdersController],
  providers: [
    {
      provide: OrdersService,
      useFactory: () =>
        new OrdersService(
          new PgOrderStore(new Pool({ connectionString: process.env.DATABASE_URL })),
          new RedisOrderQueue(new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379')),
        ),
    },
  ],
})
export class AppModule {}
