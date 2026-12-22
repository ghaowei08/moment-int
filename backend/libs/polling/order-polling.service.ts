import { HttpException, Logger } from "@nestjs/common";

// A process-local stand-in for a marketplace order feed.
export class OrderPollingService {
  private readonly logger: Logger;
  private readonly pending: unknown[] = [];
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(channel: string) {
    this.logger = new Logger(channel + " order polling");
  }

  enqueue(fixture: unknown): void {
    this.pending.push(fixture);
  }

  start(receive: (fixture: unknown) => Promise<unknown>): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.pending.length === 0 || this.running) return;
      this.running = this.poll(receive).finally(() => { this.running = undefined; });
    }, 200);
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  private async poll(receive: (fixture: unknown) => Promise<unknown>): Promise<void> {
    for (const fixture of this.pending.splice(0, 25)) {
      try {
        await receive(fixture);
      } catch (error) {
        if (error instanceof HttpException && error.getStatus() < 500) {
          this.logger.warn("Mock order rejected by the order intake");
        } else {
          this.pending.push(fixture);
          this.logger.warn("Mock order intake failed and will be retried");
        }
      }
    }
  }
}
