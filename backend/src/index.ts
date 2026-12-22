import "reflect-metadata";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { setupSwagger } from "./openapi/swagger";

async function bootstrap(): Promise<void> {
  if (existsSync(".env")) loadEnvFile(".env");
  const app = await NestFactory.create(AppModule, { abortOnError: false });
  try {
    app.enableShutdownHooks();
    setupSwagger(app);
    await app.listen(process.env.PORT ?? 3000, "127.0.0.1");
  } catch (error) {
    await app.close();
    throw error;
  }
}

void bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
