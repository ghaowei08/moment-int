import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";

export const checkoutBearer = "checkout-token";
export const buyerBearer = "buyer-token";
export const adminBearer = "admin-token";
export const refreshBearer = "refresh-token";

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle("Moment eSIM API")
    .setDescription("Website checkout, mock marketplace orders and refunds, and listing price overrides.")
    .setVersion("0.1.0")
    .addBearerAuth({
      type: "http", scheme: "bearer", description: "Enter WEBSITE_CHECKOUT_TOKEN from the server's .env.",
    }, checkoutBearer)
    .addBearerAuth({
      type: "http", scheme: "bearer", description: "Enter the buyerToken supplied when this website order was created.",
    }, buyerBearer)
    .addBearerAuth({
      type: "http", scheme: "bearer", description: "Call POST /auth/login, then paste the returned token here. It applies to all admin endpoints.",
    }, adminBearer)
    .addBearerAuth({
      type: "http", scheme: "bearer", description: "Enter the current admin refresh token for refresh or logout.",
    }, refreshBearer)
    .build();

  SwaggerModule.setup("docs", app, () => SwaggerModule.createDocument(app, config));
}
