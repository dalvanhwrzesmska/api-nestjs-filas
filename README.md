# API NestJS com filas e idempotência

API de pedidos em NestJS/TypeScript que demonstra três padrões que uso em produção em sistemas de pagamento e alta disponibilidade: **idempotência**, **processamento assíncrono com fila** e **dinheiro em centavos** (nunca float).

## O problema

Cliente clica duas vezes, a rede cai no meio do POST, o gateway repete o webhook — e o pedido (ou a cobrança) duplica. Ao mesmo tempo, processar pagamento + e-mail + nota dentro da requisição HTTP deixa a API lenta e frágil: se cair no meio, ninguém sabe o que foi feito.

## A solução

- **Idempotência**: cliente envia `Idempotency-Key`; repetição devolve o pedido original (`replayed: true`) sem criar outro nem enfileirar de novo. No banco, `UNIQUE(idempotency_key)` + `ON CONFLICT DO NOTHING` fecha a corrida entre requisições simultâneas.
- **Fila**: API grava, enfileira e responde `202 Accepted` com status `queued`. Worker processa com status `processing → done/failed`; falha propaga para a fila decidir retry com backoff/DLQ (entrega at-least-once, handler reexecutável).
- **Centavos inteiros**: total calculado em `totalCents`, sem erro de arredondamento.
- **Contratos testáveis**: `OrderStore` e `OrderQueue` são interfaces — testes unitários rodam em memória, sem banco nem Redis.

## Arquitetura

```
src/orders/orders.controller.ts  POST /orders (202, Idempotency-Key)
src/orders/orders.service.ts     regra: idempotência, total, fila, processamento
src/orders/infra.ts              PostgreSQL (pg) + fila Redis (ioredis) + schema
src/app.module.ts                wiring por variáveis de ambiente
tests/orders.service.spec.ts     testes unitários (Jest)
docker-compose.yml               Postgres + Redis + API
```

Em produção troco a fila Redis por RabbitMQ mantendo o mesmo contrato `OrderQueue`.

## Como rodar

```bash
npm install
npm test                    # testes unitários, sem infra
docker compose up --build   # API em http://localhost:3000

curl -X POST localhost:3000/orders \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: pedido-123' \
  -d '{"customerId":"c1","items":[{"sku":"A","quantity":2,"unitPriceCents":1500}]}'
# repetir o mesmo curl -> mesmo id, "replayed": true
```

Crie a tabela com o `SCHEMA_SQL` de `src/orders/infra.ts` (ou rode via migration no seu ambiente).

## Autor

Dalvan Hoffmann Wrzesmska — Desenvolvedor Full-Stack Sênior · [LinkedIn](https://linkedin.com/in/dalvanhw) · [freelacode.com.br](https://freelacode.com.br)

Licença MIT.
