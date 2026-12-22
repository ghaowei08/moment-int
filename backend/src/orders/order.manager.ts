import type { OnModuleDestroy } from "@nestjs/common";
import type { Channel } from "@prisma/client";
import type { OrderPollingService } from "../../libs/polling/order-polling.service";
import type { OrdersSource, OrdersStandardOrder } from "../interface/orders.interface";

export abstract class OrderManager implements OnModuleDestroy {
  abstract readonly channel: Channel;
  readonly polling?: OrderPollingService;

  abstract readOrder(body: unknown, source: OrdersSource): OrdersStandardOrder | undefined;

  async onModuleDestroy(): Promise<void> {
    await this.polling?.stop();
  }
}
